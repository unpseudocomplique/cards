<script setup lang="ts">
import type { Contract } from '~~/shared/tarot'
import type { DeckType } from '~/types/deck'
import { contractLabels } from '~/utils/tarotContracts'
import { deckStatusMeta, deckTypeLabels } from '~/utils/deckLabels'
import { formatDateTime, formatPercent, formatSigned, providerLabel } from '~/utils/adminFormat'
import { formatRelative } from '~/utils/format'

definePageMeta({
  layout: 'dashboard',
  middleware: 'admin'
})

const route = useRoute()
const id = computed(() => String(route.params.id))

const { data, error } = await useFetch(() => `/api/admin/users/${id.value}`)

useSeoMeta({
  title: () => `${data.value?.user.username ?? 'Joueur'} · Administration`
})

const bidRows = computed(() => {
  const bids = data.value?.tarot.bids ?? []
  const total = bids.reduce((sum, row) => sum + row.count, 0)
  return bids
    .filter(row => row.bid)
    .sort((a, b) => b.count - a.count)
    .map(row => ({
      label: row.bid === 'passe' ? 'Passe' : contractLabels[row.bid as Contract] ?? row.bid,
      count: row.count,
      share: formatPercent(row.count, total)
    }))
})
</script>

<template>
  <UDashboardPanel id="admin-user">
    <template #header>
      <AdminHeader :title="data?.user.username ?? 'Joueur'">
        <template #right>
          <UButton
            to="/admin/joueurs"
            icon="i-lucide-arrow-left"
            label="Joueurs"
            color="neutral"
            variant="ghost"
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
        <UCard>
          <div class="flex flex-wrap items-start gap-4">
            <UAvatar
              :src="data.user.picture || undefined"
              :alt="data.user.username"
              size="3xl"
            />
            <div class="min-w-0 flex-1 space-y-1">
              <h2 class="flex flex-wrap items-center gap-2 text-xl font-semibold text-highlighted">
                {{ data.user.username }}
                <UBadge
                  :label="data.user.isActive ? 'Actif' : 'Désactivé'"
                  :color="data.user.isActive ? 'success' : 'error'"
                  variant="subtle"
                  size="sm"
                />
                <UBadge
                  v-if="data.live.length"
                  label="À table"
                  color="info"
                  variant="subtle"
                  size="sm"
                  icon="i-lucide-radio"
                />
              </h2>
              <p class="text-sm text-muted">
                {{ data.user.email }}
              </p>
              <p class="text-xs text-dimmed">
                Identifiant : <span class="font-mono">{{ data.user.id }}</span>
              </p>
            </div>
            <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <div>
                <dt class="text-xs text-muted">
                  Connexion
                </dt>
                <dd>{{ providerLabel(data.user) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Inscription
                </dt>
                <dd>{{ formatDateTime(data.user.createdAt) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Dernière connexion
                </dt>
                <dd>{{ formatDateTime(data.user.lastLoginAt) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Email vérifié
                </dt>
                <dd>{{ formatDateTime(data.user.emailVerifiedAt) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Langue
                </dt>
                <dd>{{ data.user.locale }}</dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Mot de passe changé
                </dt>
                <dd>{{ formatDateTime(data.user.passwordUpdatedAt) }}</dd>
              </div>
            </dl>
          </div>
        </UCard>

        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStat
            icon="i-lucide-spade"
            label="Parties"
            :value="data.matches.length"
            :detail="`${data.tarot.matchesFinished} terminées · ${data.tarot.matchesWon} gagnées${data.tarot.averageRank ? ` · place moy. ${data.tarot.averageRank}` : ''}`"
          />
          <AdminStat
            icon="i-lucide-layers"
            label="Donnes"
            :value="data.tarot.deals"
            :detail="data.tarot.lastAt ? `dernière ${formatRelative(data.tarot.lastAt)}` : 'Aucune donne'"
          />
          <AdminStat
            icon="i-lucide-hand"
            label="Prises"
            :value="data.tarot.takes"
            :detail="`${formatPercent(data.tarot.takesWon, data.tarot.takes)} réussies · ${formatPercent(data.tarot.takes, data.tarot.deals)} des donnes`"
          />
          <AdminStat
            icon="i-lucide-trending-up"
            label="Points cumulés"
            :value="formatSigned(data.tarot.totalDelta)"
            :detail="`${formatPercent(data.tarot.won, data.tarot.deals)} des donnes gagnées`"
          />
        </div>

        <section
          v-if="data.live.length"
          class="space-y-3"
        >
          <h2 class="text-base font-semibold text-highlighted">
            À table en ce moment
          </h2>
          <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <AdminLiveTable
              v-for="table in data.live"
              :key="table.code"
              :table="table"
            />
          </div>
        </section>

        <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <UCard :ui="{ body: 'p-0 sm:p-0' }">
            <template #header>
              <h2 class="font-semibold text-highlighted">
                Parties jouées
                <span class="ms-1 text-sm font-normal text-muted">{{ data.matches.length }}</span>
              </h2>
            </template>
            <p
              v-if="!data.matches.length"
              class="p-4 text-sm text-muted"
            >
              Aucune partie enregistrée.
            </p>
            <ul class="divide-y divide-default">
              <li
                v-for="match in data.matches"
                :key="match.id"
              >
                <NuxtLink
                  :to="`/admin/parties/${match.id}`"
                  class="block space-y-1.5 px-4 py-3 hover:bg-elevated/50"
                >
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span class="font-mono font-semibold text-highlighted">{{ match.code }}</span>
                    <UBadge
                      v-if="match.rank === 1"
                      label="Victoire"
                      color="primary"
                      variant="subtle"
                      size="sm"
                      icon="i-lucide-crown"
                    />
                    <UBadge
                      v-else-if="match.rank"
                      :label="`${match.rank}e place`"
                      color="neutral"
                      variant="subtle"
                      size="sm"
                    />
                    <UBadge
                      v-else
                      label="Inachevée"
                      color="warning"
                      variant="subtle"
                      size="sm"
                    />
                    <UBadge
                      v-if="match.hosted"
                      label="Hôte"
                      color="neutral"
                      variant="outline"
                      size="sm"
                    />
                    <span class="text-muted">
                      {{ match.playerCount }} joueurs · {{ match.dealCount }} donne{{ match.dealCount > 1 ? 's' : '' }}
                    </span>
                    <span
                      class="font-mono text-xs tabular-nums"
                      :class="match.delta > 0 ? 'text-success' : match.delta < 0 ? 'text-error' : 'text-muted'"
                    >{{ formatSigned(match.delta) }}</span>
                    <span
                      class="ms-auto text-xs text-dimmed"
                      :title="formatDateTime(match.startedAt)"
                    >{{ formatRelative(match.startedAt) }}</span>
                  </div>
                  <AdminSeats
                    :seats="match.seats"
                    :scores="match.finalScores"
                    :highlight-user-id="data.user.id"
                  />
                </NuxtLink>
              </li>
            </ul>
          </UCard>

          <div class="space-y-6">
            <UCard>
              <template #header>
                <h2 class="font-semibold text-highlighted">
                  Rôles et enchères
                </h2>
              </template>
              <dl class="grid grid-cols-3 gap-2 text-center text-sm">
                <div>
                  <dt class="text-xs text-muted">
                    Preneur
                  </dt>
                  <dd class="font-semibold tabular-nums">
                    {{ data.tarot.takes }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Partenaire
                  </dt>
                  <dd class="font-semibold tabular-nums">
                    {{ data.tarot.partner }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Défense
                  </dt>
                  <dd class="font-semibold tabular-nums">
                    {{ data.tarot.defended }}
                  </dd>
                </div>
              </dl>
              <p class="mt-2 text-center text-xs text-dimmed">
                Défense gagnée : {{ formatPercent(data.tarot.defendedWon, data.tarot.defended) }}
              </p>
              <ul
                v-if="bidRows.length"
                class="mt-4 space-y-1 text-sm"
              >
                <li
                  v-for="row in bidRows"
                  :key="row.label"
                  class="flex justify-between gap-2"
                >
                  <span>{{ row.label }}</span>
                  <span class="text-muted tabular-nums">{{ row.count }} · {{ row.share }}</span>
                </li>
              </ul>
            </UCard>

            <UCard :ui="{ body: 'p-0 sm:p-0' }">
              <template #header>
                <h2 class="font-semibold text-highlighted">
                  Decks
                  <span class="ms-1 text-sm font-normal text-muted">{{ data.decks.length }}</span>
                </h2>
                <p class="mt-0.5 text-xs text-muted">
                  {{ data.generation?.jobs ?? 0 }} générations · {{ data.generation?.cards ?? 0 }} cartes produites
                  · {{ data.generation?.failedCards ?? 0 }} en échec
                </p>
              </template>
              <p
                v-if="!data.decks.length"
                class="p-4 text-sm text-muted"
              >
                Aucun deck.
              </p>
              <ul class="divide-y divide-default">
                <li
                  v-for="deck in data.decks"
                  :key="deck.id"
                  class="space-y-1 px-4 py-2.5"
                  :class="deck.deletedAt ? 'opacity-50' : ''"
                >
                  <p class="flex items-center gap-2 text-sm font-medium text-highlighted">
                    <span class="truncate">{{ deck.title }}</span>
                    <UBadge
                      v-if="deck.deletedAt"
                      label="Supprimé"
                      color="error"
                      variant="subtle"
                      size="xs"
                    />
                  </p>
                  <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <span>{{ deckTypeLabels[deck.type as DeckType] ?? deck.type }}</span>
                    <UBadge
                      :label="deckStatusMeta[deck.status]?.label ?? deck.status"
                      :color="deckStatusMeta[deck.status]?.color ?? 'neutral'"
                      variant="subtle"
                      size="xs"
                    />
                    <span class="tabular-nums">{{ deck.readyCardCount }}/{{ deck.cardCount }} cartes</span>
                    <UIcon
                      v-if="deck.shared"
                      name="i-lucide-share-2"
                      class="size-3.5"
                      title="Lien de partage actif"
                    />
                    <UIcon
                      v-if="deck.copied"
                      name="i-lucide-copy"
                      class="size-3.5"
                      title="Copié depuis un partage"
                    />
                    <span class="ms-auto text-dimmed">{{ formatRelative(deck.createdAt) }}</span>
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
