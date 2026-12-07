<script setup lang="ts">
import { formatDateTime, formatDuration } from '~/utils/adminFormat'
import { formatRelative } from '~/utils/format'

definePageMeta({
  layout: 'dashboard',
  middleware: 'admin'
})

useSeoMeta({
  title: 'Parties · Administration'
})

type Filters = {
  status: 'all' | 'finished' | 'unfinished'
  players: 'all' | '3' | '4' | '5'
  tables: 'all' | 'humans' | 'bots'
  page: number
}

const route = useRoute()
const filters = reactive<Filters>({
  status: (route.query.status as Filters['status']) || 'all',
  players: (route.query.players as Filters['players']) || 'all',
  tables: (route.query.tables as Filters['tables']) || 'all',
  page: Number(route.query.page) || 1
})

watch(() => [filters.status, filters.players, filters.tables], () => {
  filters.page = 1
})
watch(() => ({ ...filters }), (query) => {
  navigateTo({ query: { ...query, page: query.page > 1 ? query.page : undefined } }, { replace: true })
})

const { data, status, error, refresh } = await useFetch('/api/admin/matches', {
  query: computed(() => ({ ...filters }))
})

const statusOptions = [
  { label: 'Toutes', value: 'all' },
  { label: 'Terminées', value: 'finished' },
  { label: 'Inachevées', value: 'unfinished' }
]
const playerOptions = [
  { label: 'Tous formats', value: 'all' },
  { label: 'À 3', value: '3' },
  { label: 'À 4', value: '4' },
  { label: 'À 5', value: '5' }
]
const tableOptions = [
  { label: 'Toutes tables', value: 'all' },
  { label: 'Entre humains', value: 'humans' },
  { label: 'Avec bots', value: 'bots' }
]
</script>

<template>
  <UDashboardPanel id="admin-matches">
    <template #header>
      <AdminHeader title="Parties">
        <template #right>
          <UButton
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            square
            aria-label="Rafraîchir"
            :loading="status === 'pending'"
            @click="refresh()"
          />
        </template>
      </AdminHeader>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-6xl space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <USelect
            v-model="filters.status"
            :items="statusOptions"
            class="w-36"
          />
          <USelect
            v-model="filters.players"
            :items="playerOptions"
            class="w-36"
          />
          <USelect
            v-model="filters.tables"
            :items="tableOptions"
            class="w-40"
          />
          <span
            v-if="data"
            class="ms-auto text-sm text-muted"
          >{{ data.total }} partie{{ data.total > 1 ? 's' : '' }}</span>
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-shield-alert"
          :title="getApiErrorMessage(error, 'Chargement impossible')"
        />

        <template v-else-if="data">
          <p
            v-if="!data.matches.length"
            class="rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted"
          >
            Aucune partie ne correspond à ces filtres.
          </p>

          <ul
            v-else
            class="divide-y divide-default overflow-hidden rounded-lg border border-default"
          >
            <li
              v-for="match in data.matches"
              :key="match.id"
            >
              <NuxtLink
                :to="`/admin/parties/${match.id}`"
                class="block space-y-2 px-4 py-3 hover:bg-elevated/50"
              >
                <div class="flex flex-wrap items-center gap-2 text-sm">
                  <span class="font-mono font-semibold text-highlighted">{{ match.code }}</span>
                  <UBadge
                    v-if="match.live"
                    label="En cours"
                    color="info"
                    variant="subtle"
                    size="sm"
                    icon="i-lucide-radio"
                  />
                  <UBadge
                    v-else
                    :label="match.finishedAt ? 'Terminée' : 'Inachevée'"
                    :color="match.finishedAt ? 'success' : 'warning'"
                    variant="subtle"
                    size="sm"
                  />
                  <UBadge
                    v-if="match.withBots"
                    label="Bots"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    icon="i-lucide-bot"
                  />
                  <span class="text-muted">
                    {{ match.playerCount }} joueurs
                    · {{ match.dealCount }} donne{{ match.dealCount > 1 ? 's' : '' }}
                    · {{ match.endMode === 'deals' ? `en ${match.endValue} donnes` : `en ${match.endValue} pts` }}
                    <template v-if="match.finishedAt"> · {{ formatDuration(match.startedAt, match.finishedAt) }}</template>
                  </span>
                  <span
                    class="ms-auto text-xs text-dimmed"
                    :title="formatDateTime(match.startedAt)"
                  >{{ formatRelative(match.startedAt) }}</span>
                </div>
                <AdminSeats
                  :seats="match.seats"
                  :scores="match.finalScores"
                />
                <p class="text-xs text-dimmed">
                  Hôte : {{ match.hostName ?? '—' }}
                  <template v-if="match.deckTitle">
                    · Deck : {{ match.deckTitle }}
                  </template>
                </p>
              </NuxtLink>
            </li>
          </ul>

          <div
            v-if="data.total > data.pageSize"
            class="flex justify-center"
          >
            <UPagination
              v-model:page="filters.page"
              :total="data.total"
              :items-per-page="data.pageSize"
            />
          </div>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
