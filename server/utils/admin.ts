import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { db, users } from './db'
import { isAdminEmail } from '../../shared/utils/admin'

/**
 * Gate of every /api/admin route. The session must belong to the admin email,
 * the account must still exist and be active, and (outside development) the
 * session must come from a Google sign-in: sign-up by password does not prove
 * that the person owns the address, Google does.
 */
export async function requireAdmin(event: H3Event) {
  const session = await requireUserSession(event)
  const deny = () => createError({ status: 403, message: 'Accès réservé à l’administrateur' })

  if (!isAdminEmail(session.user.email)) {
    throw deny()
  }
  if (!import.meta.dev && session.loginMethod !== 'google') {
    throw createError({ status: 403, message: 'Connectez-vous avec Google pour accéder à l’administration' })
  }

  const [account] = await db
    .select({ id: users.id, email: users.email, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1)
  if (!account || !account.isActive || !isAdminEmail(account.email)) {
    throw deny()
  }
  return session
}
