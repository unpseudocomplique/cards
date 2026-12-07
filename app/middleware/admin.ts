import { isAdminEmail } from '~~/shared/utils/admin'

/** Only the admin account reaches /admin; the API checks it again on every call. */
export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, user, fetch } = useUserSession()

  if (!loggedIn.value) {
    await fetch()
  }

  if (!loggedIn.value) {
    return navigateTo({ path: '/auth/login', query: { redirect: to.fullPath } })
  }

  if (!isAdminEmail(user.value?.email)) {
    return navigateTo('/dashboard')
  }
})
