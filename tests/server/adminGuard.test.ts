import { beforeEach, describe, expect, it, vi } from 'vitest'

type Account = { id: string, email: string, isActive: boolean }

let session: { user: { id: string, email: string }, loginMethod?: 'google' | 'password' }
let account: Account | undefined

vi.mock('~~/server/utils/db', () => ({
  users: {},
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (account ? [account] : [])
        })
      })
    })
  }
}))

vi.stubGlobal('requireUserSession', async () => session)
vi.stubGlobal('createError', (opts: { status: number, message: string }) => Object.assign(new Error(opts.message), { status: opts.status }))

const { requireAdmin } = await import('~~/server/utils/admin')
const { isAdminEmail } = await import('~~/shared/utils/admin')

const ADMIN = 'mathnewph@gmail.com'

describe('admin access', () => {
  beforeEach(() => {
    session = { user: { id: 'u1', email: ADMIN }, loginMethod: 'google' }
    account = { id: 'u1', email: ADMIN, isActive: true }
  })

  it('recognises only the admin address, whatever its case', () => {
    expect(isAdminEmail(' MathNewPh@gmail.com ')).toBe(true)
    expect(isAdminEmail('someone@gmail.com')).toBe(false)
    expect(isAdminEmail(null)).toBe(false)
  })

  it('lets the admin in after a Google sign-in', async () => {
    await expect(requireAdmin({} as never)).resolves.toBe(session)
  })

  it('refuses any other account', async () => {
    session.user.email = 'someone@gmail.com'
    account!.email = 'someone@gmail.com'
    await expect(requireAdmin({} as never)).rejects.toMatchObject({ status: 403 })
  })

  it('refuses a password session outside development', async () => {
    session.loginMethod = 'password'
    await expect(requireAdmin({} as never)).rejects.toThrow(/Google/)
    session.loginMethod = undefined
    await expect(requireAdmin({} as never)).rejects.toThrow(/Google/)
  })

  it('refuses a session whose account is gone, disabled or renamed', async () => {
    account = undefined
    await expect(requireAdmin({} as never)).rejects.toMatchObject({ status: 403 })
    account = { id: 'u1', email: ADMIN, isActive: false }
    await expect(requireAdmin({} as never)).rejects.toMatchObject({ status: 403 })
    account = { id: 'u1', email: 'other@gmail.com', isActive: true }
    await expect(requireAdmin({} as never)).rejects.toMatchObject({ status: 403 })
  })
})
