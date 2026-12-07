import { asc, desc, ilike, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, decks, tarotDealPlayers, tarotMatchPlayers, users } from '~~/server/utils/db'
import { requireAdmin } from '~~/server/utils/admin'

const querySchema = z.object({
  q: z.string().trim().max(100).default(''),
  sort: z.enum(['createdAt', 'lastLoginAt', 'deals', 'decks', 'username']).default('createdAt'),
  page: z.coerce.number().int().min(1).default(1)
})

const PAGE_SIZE = 50

/** Every account, with what it made and played. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({ status: 400, message: 'Filtres invalides' })
  }
  const { q, sort, page } = parsed.data

  const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  const where = q ? or(ilike(users.email, pattern), ilike(users.username, pattern)) : undefined

  // Drizzle writes columns unqualified inside sql``: name the outer row explicitly
  // or "id" would resolve to the subquery's own table.
  const outerUserId = sql.raw('"users"."id"')
  const deckCount = sql<number>`(select count(*) from ${decks} where ${decks.userId} = ${outerUserId} and ${decks.deletedAt} is null)::int`
  const dealCount = sql<number>`(select count(*) from ${tarotDealPlayers} where ${tarotDealPlayers.userId} = ${outerUserId})::int`
  const takeCount = sql<number>`(select count(*) from ${tarotDealPlayers} where ${tarotDealPlayers.userId} = ${outerUserId} and ${tarotDealPlayers.role} = 'taker')::int`
  const totalDelta = sql<number>`(select coalesce(sum(${tarotDealPlayers.delta}), 0) from ${tarotDealPlayers} where ${tarotDealPlayers.userId} = ${outerUserId})::int`
  const matchCount = sql<number>`(select count(distinct ${tarotDealPlayers.matchId}) from ${tarotDealPlayers} where ${tarotDealPlayers.userId} = ${outerUserId})::int`
  const matchesWon = sql<number>`(select count(*) from ${tarotMatchPlayers} where ${tarotMatchPlayers.userId} = ${outerUserId} and ${tarotMatchPlayers.rank} = 1)::int`
  const lastPlayedAt = sql<Date | null>`(select max(${tarotDealPlayers.playedAt}) from ${tarotDealPlayers} where ${tarotDealPlayers.userId} = ${outerUserId})`.mapWith(tarotDealPlayers.playedAt)

  const orderBy = {
    createdAt: [desc(users.createdAt)],
    lastLoginAt: [sql`${users.lastLoginAt} desc nulls last`],
    deals: [desc(dealCount), desc(users.createdAt)],
    decks: [desc(deckCount), desc(users.createdAt)],
    username: [asc(sql`lower(${users.username})`)]
  }[sort]

  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(users)
    .where(where)

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      username: users.username,
      picture: users.picture,
      provider: users.provider,
      google: sql<boolean>`${users.providerUserId} is not null`,
      hasPassword: sql<boolean>`${users.passwordHash} is not null`,
      isActive: users.isActive,
      createdAt: users.createdAt,
      lastLoginAt: users.lastLoginAt,
      decks: deckCount,
      deals: dealCount,
      takes: takeCount,
      totalDelta,
      matches: matchCount,
      matchesWon,
      lastPlayedAt
    })
    .from(users)
    .where(where)
    .orderBy(...orderBy)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)

  return { total, page, pageSize: PAGE_SIZE, users: rows }
})
