/**
 * The admin area (/admin) is open to this single account. The server checks it
 * on every admin request (server/utils/admin.ts); the client only uses it to
 * show or hide the link.
 */
export const ADMIN_EMAIL = 'mathnewph@gmail.com'

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase() === ADMIN_EMAIL
}
