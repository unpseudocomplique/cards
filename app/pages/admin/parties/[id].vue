<script setup lang="ts">
import type { CardId, Contract } from '~~/shared/tarot'
import type { DealStatsRecord } from '~~/shared/tarot/stats'
import { cardLabelFr } from '~~/shared/tarot/trickSummary'
import { contractLabels } from '~/utils/tarotContracts'
import { botLevelLabels, chelemLabels, formatDateTime, formatDuration, formatSigned, roleLabels } from '~/utils/adminFormat'

definePageMeta({
  layout: 'dashboard',
  middleware: 'admin'
})

const route = useRoute()
const id = computed(() => String(route.params.id))

const { data, error, status, refresh } = await useFetch(() => `/api/admin/matches/${id.value}`)

useSeoMeta({
  title: () => `Partie ${data.value?.match.code ?? ''} · Administration`
})

const seats = computed(() => data.value?.match.seats ?? [])

/** Each deal with the running score of every seat after it. */
const deals = computed(() => {
  const running = seats.value.map(() => 0)
  return (data.value?.deals ?? []).map((deal) => {
    const record = deal.record as DealStatsRecord
    const deltas = seats.value.map(seat => Math.round(record.seats.find(entry => entry.seat === seat.seat)?.delta ?? 0))
    deltas.forEach((delta, index) => {
      running[index] = (running[index] ?? 0) + delta
    })
    return { ...deal, record, deltas, totals: [...running] }
  })
})

const nameOf = (seat: number | undefined) => seat === undefined ? '—' : seats.value.find(entry => entry.seat === seat)?.name ?? `Place ${seat + 1}`

const finished = computed(() => !!data.value?.match.finishedAt)
const finalScores = computed(() => data.value?.match.finalScores ?? deals.value.at(-1)?.totals ?? null)

/** "Contrat +58 (×2) · Petit +20 · Poignée +20", as the attack scores it. */
function scoreLine(record: DealStatsRecord) {
  const parts = [`Contrat ${formatSigned(record.contractPart)}${record.multiplier > 1 ? ` (×${record.multiplier})` : ''}`]
  if (record.petitPart) {
    parts.push(`Petit ${formatSigned(record.petitPart)}`)
  }
  if (record.poigneePart) {
    parts.push(`Poignée ${formatSigned(record.poigneePart)}`)
  }
  if (record.chelemPart) {
    parts.push(`Chelem ${formatSigned(record.chelemPart)}`)
  }
  return parts.join(' · ')
}

function bidLabel(bid: string | null) {
  if (!bid) {
    return '—'
  }
  return bid === 'passe' ? 'Passe' : contractLabels[bid as Contract] ?? bid
}
</script>

<template>
  <UDashboardPanel id="admin-match">
    <template #header>
      <AdminHeader :title="data ? `Partie ${data.match.code}` : 'Partie'">
        <template #right>
          <UButton
            v-if="data?.live"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            square
            aria-label="Rafraîchir"
            :loading="status === 'pending'"
            @click="refresh()"
          />
          <UButton
            to="/admin/parties"
            icon="i-lucide-arrow-left"
            label="Parties"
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
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-mono text-lg font-semibold text-highlighted">{{ data.match.code }}</span>
            <UBadge
              v-if="data.live"
              label="En cours"
              color="info"
              variant="subtle"
              icon="i-lucide-radio"
            />
            <UBadge
              v-else
              :label="finished ? 'Terminée' : 'Inachevée'"
              :color="finished ? 'success' : 'warning'"
              variant="subtle"
            />
            <UBadge
              v-if="data.match.withBots"
              label="Avec bots"
              color="neutral"
              variant="outline"
              icon="i-lucide-bot"
            />
          </div>
          <dl class="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <dt class="text-xs text-muted">
                Format
              </dt>
              <dd>{{ data.match.playerCount }} joueurs</dd>
            </div>
            <div>
              <dt class="text-xs text-muted">
                Fin de partie
              </dt>
              <dd>{{ data.match.endMode === 'deals' ? `En ${data.match.endValue} donnes` : `À ${data.match.endValue} points` }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted">
                Hôte
              </dt>
              <dd>
                <NuxtLink
                  v-if="data.match.hostUserId"
                  :to="`/admin/joueurs/${data.match.hostUserId}`"
                  class="hover:underline"
                >
                  {{ data.match.hostName ?? '—' }}
                </NuxtLink>
                <template v-else>
                  —
                </template>
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted">
                Deck
              </dt>
              <dd class="truncate">
                {{ data.match.deckTitle ?? 'Deck classique' }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted">
                Début
              </dt>
              <dd>{{ formatDateTime(data.match.startedAt) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted">
                Durée
              </dt>
              <dd>{{ finished ? formatDuration(data.match.startedAt, data.match.finishedAt) : '—' }}</dd>
            </div>
          </dl>
          <div class="mt-4">
            <p class="mb-1.5 text-xs text-muted">
              {{ finished ? 'Scores finaux' : 'Scores après la dernière donne enregistrée' }}
            </p>
            <AdminSeats
              :seats="data.match.seats"
              :scores="finalScores"
            />
          </div>
        </UCard>

        <AdminLiveTable
          v-if="data.live"
          :table="data.live"
        />

        <UCard :ui="{ body: 'p-0 sm:p-0 overflow-x-auto' }">
          <template #header>
            <h2 class="font-semibold text-highlighted">
              Feuille de marque
            </h2>
          </template>
          <p
            v-if="!deals.length"
            class="p-4 text-sm text-muted"
          >
            Aucune donne enregistrée.
          </p>
          <table
            v-else
            class="w-full text-sm"
          >
            <thead class="bg-elevated/50 text-xs text-muted">
              <tr>
                <th class="px-3 py-2 text-start font-medium">
                  #
                </th>
                <th class="px-3 py-2 text-start font-medium">
                  Contrat
                </th>
                <th
                  v-for="seat in seats"
                  :key="seat.seat"
                  class="px-3 py-2 text-end font-medium whitespace-nowrap"
                >
                  {{ seat.name }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="deal in deals"
                :key="deal.id"
              >
                <td class="px-3 py-2 text-muted tabular-nums">
                  {{ deal.dealIndex + 1 }}
                </td>
                <td class="px-3 py-2 whitespace-nowrap">
                  <span class="font-medium">{{ nameOf(deal.record.takerSeat) }}</span>
                  · {{ contractLabels[deal.record.contract] ?? deal.record.contract }}
                  <UIcon
                    :name="deal.success ? 'i-lucide-check' : 'i-lucide-x'"
                    class="ms-1 size-4 align-[-3px]"
                    :class="deal.success ? 'text-success' : 'text-error'"
                  />
                </td>
                <td
                  v-for="(delta, index) in deal.deltas"
                  :key="index"
                  class="px-3 py-2 text-end font-mono tabular-nums"
                >
                  <span :class="delta > 0 ? 'text-success' : delta < 0 ? 'text-error' : 'text-muted'">{{ formatSigned(delta) }}</span>
                  <span class="block text-xs text-dimmed">{{ deal.totals[index] }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </UCard>

        <section
          v-if="deals.length"
          class="space-y-3"
        >
          <h2 class="text-base font-semibold text-highlighted">
            Détail des donnes
          </h2>
          <details
            v-for="deal in deals"
            :key="deal.id"
            class="group rounded-lg border border-default bg-default"
          >
            <summary class="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 text-sm">
              <UIcon
                name="i-lucide-chevron-right"
                class="size-4 text-muted transition-transform group-open:rotate-90"
              />
              <span class="text-muted tabular-nums">Donne {{ deal.dealIndex + 1 }}</span>
              <span class="font-medium text-highlighted">
                {{ nameOf(deal.record.takerSeat) }} · {{ contractLabels[deal.record.contract] ?? deal.record.contract }}
              </span>
              <template v-if="deal.record.partnerSeat !== undefined && deal.record.partnerSeat !== deal.record.takerSeat">
                <span class="text-muted">avec {{ nameOf(deal.record.partnerSeat) }}</span>
              </template>
              <UBadge
                :label="deal.success ? `Fait de ${deal.record.diff}` : `Chuté de ${Math.abs(deal.record.diff)}`"
                :color="deal.success ? 'success' : 'error'"
                variant="subtle"
                size="sm"
              />
              <span class="ms-auto text-xs text-dimmed">{{ formatDateTime(deal.playedAt) }}</span>
            </summary>

            <div class="space-y-4 border-t border-default px-4 py-4">
              <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                <div>
                  <dt class="text-xs text-muted">
                    Points de l’attaque
                  </dt>
                  <dd class="tabular-nums">
                    {{ deal.record.points }} / {{ deal.record.required }} requis
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Bouts de l’attaque
                  </dt>
                  <dd class="tabular-nums">
                    {{ deal.record.oudlers }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Calcul
                  </dt>
                  <dd class="tabular-nums">
                    {{ scoreLine(deal.record) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Donneur
                  </dt>
                  <dd>{{ nameOf(deal.record.dealerSeat) }}</dd>
                </div>
                <div v-if="deal.record.calledKing">
                  <dt class="text-xs text-muted">
                    Roi appelé
                  </dt>
                  <dd>
                    {{ cardLabelFr(deal.record.calledKing as CardId) }}
                    <span
                      v-if="deal.record.calledSelf"
                      class="text-muted"
                    >(appelé seul)</span>
                  </dd>
                </div>
                <div v-if="deal.record.petitAuBoutCamp">
                  <dt class="text-xs text-muted">
                    Petit au bout
                  </dt>
                  <dd>{{ deal.record.petitAuBoutCamp === 'attack' ? 'Attaque' : 'Défense' }}</dd>
                </div>
                <div v-if="deal.record.chelem">
                  <dt class="text-xs text-muted">
                    Chelem
                  </dt>
                  <dd>{{ chelemLabels[deal.record.chelem] ?? deal.record.chelem }}</dd>
                </div>
                <div v-if="deal.record.takerHandWithDog">
                  <dt class="text-xs text-muted">
                    Main du preneur avec le chien
                  </dt>
                  <dd class="tabular-nums">
                    {{ deal.record.takerHandWithDog.trumps }} atouts · {{ deal.record.takerHandWithDog.bouts }} bouts · {{ deal.record.takerHandWithDog.points }} pts
                  </dd>
                </div>
              </dl>

              <div class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead class="text-xs text-muted">
                    <tr class="border-b border-default">
                      <th class="py-1.5 pe-3 text-start font-medium">
                        Joueur
                      </th>
                      <th class="px-3 py-1.5 text-start font-medium">
                        Rôle
                      </th>
                      <th class="px-3 py-1.5 text-start font-medium">
                        Enchère
                      </th>
                      <th class="px-3 py-1.5 text-start font-medium">
                        Main distribuée
                      </th>
                      <th class="px-3 py-1.5 text-end font-medium">
                        Plis
                      </th>
                      <th class="px-3 py-1.5 text-end font-medium">
                        Points ramassés
                      </th>
                      <th class="ps-3 py-1.5 text-end font-medium">
                        Score
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-default">
                    <tr
                      v-for="seat in deal.record.seats"
                      :key="seat.seat"
                    >
                      <td class="py-1.5 pe-3 whitespace-nowrap">
                        <NuxtLink
                          v-if="seat.userId"
                          :to="`/admin/joueurs/${seat.userId}`"
                          class="hover:underline"
                        >
                          {{ seat.name }}
                        </NuxtLink>
                        <span v-else>{{ seat.name }}</span>
                        <UBadge
                          v-if="seat.isBot && seat.botLevel"
                          :label="botLevelLabels[seat.botLevel] ?? 'Bot'"
                          color="info"
                          variant="subtle"
                          size="xs"
                          class="ms-1"
                        />
                        <UBadge
                          v-if="seat.autopilot"
                          label="Pilote auto"
                          color="warning"
                          variant="subtle"
                          size="xs"
                          class="ms-1"
                        />
                      </td>
                      <td class="px-3 py-1.5 whitespace-nowrap">
                        {{ roleLabels[seat.role] ?? seat.role }}
                        <span
                          v-if="seat.poignee"
                          class="text-xs text-muted"
                        >· poignée {{ seat.poignee }}</span>
                        <span
                          v-if="seat.petitAuBout"
                          class="text-xs text-muted"
                        >· petit au bout</span>
                        <span
                          v-if="seat.petitLost"
                          class="text-xs text-error"
                        >· petit perdu</span>
                      </td>
                      <td class="px-3 py-1.5 whitespace-nowrap">
                        {{ bidLabel(seat.bid) }}
                        <span class="text-xs text-dimmed">(parle en {{ seat.position }})</span>
                      </td>
                      <td class="px-3 py-1.5 whitespace-nowrap text-muted tabular-nums">
                        {{ seat.hand.trumps }} atouts · {{ seat.hand.bouts }} bouts · {{ seat.hand.kings }} rois · {{ seat.hand.points }} pts
                      </td>
                      <td class="px-3 py-1.5 text-end tabular-nums">
                        {{ seat.tricksWon }}
                      </td>
                      <td class="px-3 py-1.5 text-end tabular-nums">
                        {{ seat.cardPoints }}
                      </td>
                      <td
                        class="ps-3 py-1.5 text-end font-mono tabular-nums"
                        :class="seat.delta > 0 ? 'text-success' : seat.delta < 0 ? 'text-error' : 'text-muted'"
                      >
                        {{ formatSigned(Math.round(seat.delta)) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
