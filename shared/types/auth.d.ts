declare module '#auth-utils' {
  interface User {
    id: string
    email: string
    username: string
    picture: string | null
    role: 'USER' | 'ADMIN'
    locale: string
  }

  interface UserSession {
    /** How this session was opened ('google' proves the email; see server/utils/admin.ts). */
    loginMethod?: 'google' | 'password'
  }

  interface SecureSessionData {
    providerAccessToken?: string
    providerRefreshToken?: string
  }
}

export {}
