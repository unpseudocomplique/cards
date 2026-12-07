<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { formatDateTime, formatSigned, providerLabel } from '~/utils/adminFormat'
import { formatRelative } from '~/utils/format'

definePageMeta({
  layout: 'dashboard',
  middleware: 'admin'
})

useSeoMeta({
  title: 'Joueurs · Administration'
})

type Sort = 'createdAt' | 'lastLoginAt' | 'deals' | 'decks' | 'username'

const route = useRoute()
const filters = reactive({
  q: String(route.query.q ?? ''),
  sort: (route.query.sort as Sort) || 'createdAt',
  page: Number(route.query.page) || 1
})
const search = refDebounced(toRef(filters, 'q'), 300)

watch(() => [search.value, filters.sort], () => {
  filters.page = 1
})
watch(() => ({ q: search.value, sort: filters.sort, page: filters.page }), (query) => {
  navigateTo({ query: { ...query, page: query.page > 1 ? query.page : undefined, q: query.q || undefined } }, { replace: true })
})

const { data, status, error } = await useFetch('/api/admin/users', {
  query: computed(() => ({ q: search.value, sort: filters.sort, page: filters.page }))
})

type Row = NonNullable<typeof data.value>['users'][number]

const sortOptions = [
  { label: 'Inscription récente', value: 'createdAt' },
  { label: 'Dernière connexion', value: 'lastLoginAt' },
  { label: 'Donnes jouées', value: 'deals' },
  { label: 'Decks créés', value: 'decks' },
  { label: 'Pseudo', value: 'username' }
]

const columns: TableColumn<Row>[] = [
  { accessorKey: 'username', header: 'Joueur' },
  { accessorKey: 'provider', header: 'Connexion' },
  { accessorKey: 'createdAt', header: 'Inscription' },
  { accessorKey: 'lastLoginAt', header: 'Dernière connexion' },
  { accessorKey: 'decks', header: 'Decks' },
  { accessorKey: 'matches', header: 'Parties' },
  { accessorKey: 'deals', header: 'Donnes' },
  { accessorKey: 'totalDelta', header: 'Points' }
]

function open(_event: Event, row: { original: Row }) {
  navigateTo(`/admin/joueurs/${row.original.id}`)
}
</script>

<template>
  <UDashboardPanel id="admin-users">
    <template #header>
      <AdminHeader title="Joueurs" />
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-7xl space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <UInput
            v-model="filters.q"
            icon="i-lucide-search"
            placeholder="Pseudo ou email…"
            class="w-full sm:w-72"
          />
          <USelect
            v-model="filters.sort"
            :items="sortOptions"
            class="w-52"
          />
          <span
            v-if="data"
            class="ms-auto text-sm text-muted"
          >{{ data.total }} compte{{ data.total > 1 ? 's' : '' }}</span>
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-shield-alert"
          :title="getApiErrorMessage(error, 'Chargement impossible')"
        />

        <UTable
          v-else
          :data="data?.users ?? []"
          :columns="columns"
          :loading="status === 'pending'"
          class="rounded-lg border border-default"
          :ui="{ tr: 'cursor-pointer' }"
          @select="open"
        >
          <template #username-cell="{ row }">
            <div class="flex min-w-48 items-center gap-3">
              <UAvatar
                :src="row.original.picture || undefined"
                :alt="row.original.username"
                size="sm"
              />
              <div class="min-w-0">
                <p class="flex items-center gap-1.5 truncate font-medium text-highlighted">
                  {{ row.original.username }}
                  <UBadge
                    v-if="!row.original.isActive"
                    label="Désactivé"
                    color="error"
                    variant="subtle"
                    size="xs"
                  />
                </p>
                <p class="truncate text-xs text-muted">
                  {{ row.original.email }}
                </p>
              </div>
            </div>
          </template>
          <template #provider-cell="{ row }">
            <span class="text-sm text-muted">{{ providerLabel(row.original) }}</span>
          </template>
          <template #createdAt-cell="{ row }">
            <span
              class="text-sm"
              :title="formatDateTime(row.original.createdAt)"
            >{{ formatRelative(row.original.createdAt) }}</span>
          </template>
          <template #lastLoginAt-cell="{ row }">
            <span
              class="text-sm"
              :title="formatDateTime(row.original.lastLoginAt)"
            >{{ row.original.lastLoginAt ? formatRelative(row.original.lastLoginAt) : '—' }}</span>
          </template>
          <template #decks-cell="{ row }">
            <span class="tabular-nums">{{ row.original.decks }}</span>
          </template>
          <template #matches-cell="{ row }">
            <span class="tabular-nums">{{ row.original.matches }}</span>
            <span
              v-if="row.original.matchesWon"
              class="ms-1 text-xs text-muted"
            >({{ row.original.matchesWon }} gagnée{{ row.original.matchesWon > 1 ? 's' : '' }})</span>
          </template>
          <template #deals-cell="{ row }">
            <span class="tabular-nums">{{ row.original.deals }}</span>
            <span
              v-if="row.original.lastPlayedAt"
              class="block text-xs text-dimmed"
            >{{ formatRelative(row.original.lastPlayedAt) }}</span>
          </template>
          <template #totalDelta-cell="{ row }">
            <span
              class="font-mono tabular-nums"
              :class="row.original.totalDelta > 0 ? 'text-success' : row.original.totalDelta < 0 ? 'text-error' : 'text-muted'"
            >{{ formatSigned(row.original.totalDelta) }}</span>
          </template>
        </UTable>

        <div
          v-if="data && data.total > data.pageSize"
          class="flex justify-center"
        >
          <UPagination
            v-model:page="filters.page"
            :total="data.total"
            :items-per-page="data.pageSize"
          />
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
