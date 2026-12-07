<script setup lang="ts">
import type { Contract } from '~~/shared/tarot'
import { contractLabels, contracts } from '~/utils/tarotContracts'
import { formatDuration, formatPercent } from '~/utils/adminFormat'
import { formatRelative } from '~/utils/format'

definePageMeta({
  layout: 'dashboard',
  middleware: 'admin'
})

useSeoMeta({
  title: 'Administration'
})

const { data, status, error, refresh } = await useFetch('/api/admin/overview')

const contractRows = computed(() => {
  const rows = data.value?.contracts ?? []
  return contracts
    .map(contract => rows.find(row => row.contract === contract) ?? { contract, count: 0, won: 0 })
    .filter(row => row.count > 0)
})

const contractTotal = computed(() => contractRows.value.reduce((sum, row) => sum + row.count, 0))
</script>

<template>
  <UDashboardPanel id="admin">
    <template #header>
      <AdminHeader title="Administration">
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
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-shield-alert"
        :title="getApiErrorMessage(error, 'Chargement impossible')"
      />

      <div
        v-else-if="data"
        class="mx-auto w-full max-w-6xl space-y-6"
      >
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStat
            icon="i-lucide-users"
            label="Comptes"
            :value="data.users.total"
            :detail="`${data.users.newThisWeek} nouveaux · ${data.users.activeThisWeek} actifs sur 7 j`"
          />
          <AdminStat
            icon="i-lucide-library"
            label="Decks"
            :value="data.decks.total"
            :detail="`${data.decks.ready} terminés · ${data.decks.generating} en cours · ${data.decks.failed} en échec`"
          />
          <AdminStat
            icon="i-lucide-spade"
            label="Parties"
            :value="data.matches.total"
            :detail="`${data.matches.finished} terminées · ${data.matches.thisWeek} sur 7 j`"
          />
          <AdminStat
            icon="i-lucide-layers"
            label="Donnes"
            :value="data.deals.total"
            :detail="`${data.deals.thisWeek} sur 7 j · ${formatPercent(data.deals.won, data.deals.total)} réussies`"
          />
        </div>

        <section class="space-y-3">
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-base font-semibold text-highlighted">
              Tables en mémoire
              <span class="ms-1 text-sm font-normal text-muted">{{ data.live.length }}</span>
            </h2>
            <p class="text-xs text-dimmed">
              Tables ouvertes depuis le dernier démarrage du serveur
            </p>
          </div>
          <p
            v-if="!data.live.length"
            class="rounded-lg border border-dashed border-default p-4 text-sm text-muted"
          >
            Aucune table ouverte pour l’instant.
          </p>
          <div
            v-else
            class="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
          >
            <AdminLiveTable
              v-for="table in data.live"
              :key="table.code"
              :table="table"
            />
          </div>
        </section>

        <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <UCard :ui="{ header: 'flex items-center justify-between gap-2', body: 'p-0 sm:p-0' }">
            <template #header>
              <h2 class="font-semibold text-highlighted">
                Dernières parties
              </h2>
              <UButton
                to="/admin/parties"
                label="Toutes les parties"
                color="neutral"
                variant="link"
                size="xs"
                trailing-icon="i-lucide-arrow-right"
              />
            </template>
            <p
              v-if="!data.recentMatches.length"
              class="p-4 text-sm text-muted"
            >
              Aucune partie enregistrée.
            </p>
            <ul class="divide-y divide-default">
              <li
                v-for="match in data.recentMatches"
                :key="match.id"
              >
                <NuxtLink
                  :to="`/admin/parties/${match.id}`"
                  class="block space-y-1.5 px-4 py-3 hover:bg-elevated/50"
                >
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span class="font-mono font-semibold text-highlighted">{{ match.code }}</span>
                    <UBadge
                      :label="match.finishedAt ? 'Terminée' : 'Inachevée'"
                      :color="match.finishedAt ? 'success' : 'warning'"
                      variant="subtle"
                      size="sm"
                    />
                    <span class="text-muted">
                      {{ match.playerCount }} joueurs · {{ match.dealCount }} donne{{ match.dealCount > 1 ? 's' : '' }}
                      <template v-if="match.finishedAt"> · {{ formatDuration(match.startedAt, match.finishedAt) }}</template>
                    </span>
                    <span class="ms-auto text-xs text-dimmed">{{ formatRelative(match.startedAt) }}</span>
                  </div>
                  <AdminSeats
                    :seats="match.seats"
                    :scores="match.finalScores"
                  />
                </NuxtLink>
              </li>
            </ul>
          </UCard>

          <div class="space-y-6">
            <UCard :ui="{ header: 'flex items-center justify-between gap-2', body: 'p-0 sm:p-0' }">
              <template #header>
                <h2 class="font-semibold text-highlighted">
                  Nouveaux comptes
                </h2>
                <UButton
                  to="/admin/joueurs"
                  label="Tous les joueurs"
                  color="neutral"
                  variant="link"
                  size="xs"
                  trailing-icon="i-lucide-arrow-right"
                />
              </template>
              <ul class="divide-y divide-default">
                <li
                  v-for="person in data.recentUsers"
                  :key="person.id"
                >
                  <NuxtLink
                    :to="`/admin/joueurs/${person.id}`"
                    class="flex items-center gap-3 px-4 py-2.5 hover:bg-elevated/50"
                  >
                    <UAvatar
                      :src="person.picture || undefined"
                      :alt="person.username"
                      size="sm"
                    />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-medium text-highlighted">
                        {{ person.username }}
                      </p>
                      <p class="truncate text-xs text-muted">
                        {{ person.email }}
                      </p>
                    </div>
                    <span class="shrink-0 text-xs text-dimmed">{{ formatRelative(person.createdAt) }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </UCard>

            <UCard>
              <template #header>
                <h2 class="font-semibold text-highlighted">
                  Contrats joués
                </h2>
              </template>
              <p
                v-if="!contractRows.length"
                class="text-sm text-muted"
              >
                Aucune donne enregistrée.
              </p>
              <ul class="space-y-3">
                <li
                  v-for="row in contractRows"
                  :key="row.contract"
                  class="space-y-1"
                >
                  <div class="flex items-baseline justify-between gap-2 text-sm">
                    <span class="font-medium text-highlighted">{{ contractLabels[row.contract as Contract] ?? row.contract }}</span>
                    <span class="text-xs text-muted tabular-nums">
                      {{ row.count }} · {{ formatPercent(row.won, row.count) }} réussies
                    </span>
                  </div>
                  <div class="h-1.5 overflow-hidden rounded-full bg-elevated">
                    <div
                      class="h-full rounded-full bg-primary"
                      :style="{ width: `${(100 * row.count) / contractTotal}%` }"
                    />
                  </div>
                </li>
              </ul>
            </UCard>
          </div>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
