<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

/** Navbar of every admin page, with the links between its sections. */
defineProps<{
  title: string
}>()

const route = useRoute()

const links = computed<NavigationMenuItem[]>(() => [{
  label: 'Vue d’ensemble',
  icon: 'i-lucide-layout-dashboard',
  to: '/admin',
  active: route.path === '/admin'
}, {
  label: 'Joueurs',
  icon: 'i-lucide-users',
  to: '/admin/joueurs',
  active: route.path.startsWith('/admin/joueurs')
}, {
  label: 'Parties',
  icon: 'i-lucide-spade',
  to: '/admin/parties',
  active: route.path.startsWith('/admin/parties')
}])
</script>

<template>
  <UDashboardNavbar :title="title">
    <template #leading>
      <UDashboardSidebarCollapse />
    </template>
    <template #right>
      <slot name="right" />
    </template>
  </UDashboardNavbar>
  <UDashboardToolbar>
    <UNavigationMenu
      :items="links"
      highlight
      class="-mx-1 flex-1"
    />
  </UDashboardToolbar>
</template>
