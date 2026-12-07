<script setup lang="ts">
import type { Contract, Phase } from '~~/shared/tarot'
import { contractLabels } from '~/utils/tarotContracts'
import { botLevelLabels, formatSigned } from '~/utils/adminFormat'
import { tarotPhaseLabel } from '~/utils/tarotPhaseLabel'

/** A table held in server memory right now. */
defineProps<{
  table: {
    code: string
    matchId: string
    phase: string
    playerCount: number
    endMode: string
    endValue: number
    dealIndex: number
    dealsPlayed: number
    contract: string | null
    takerSeat: number | null
    scores: number[]
    connectedPeople: number
    seats: Array<{
      seat: number
      userId: string | null
      name: string
      isBot: boolean
      controlledBy: string
      connected: boolean
      botLevel: string | null
      empty: boolean
    }>
  }
}>()
</script>

<template>
  <UCard :ui="{ body: 'p-4 sm:p-4 space-y-3' }">
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-mono text-sm font-semibold text-highlighted">{{ table.code }}</span>
      <UBadge
        :label="tarotPhaseLabel(table.phase as Phase) ?? table.phase"
        :color="table.phase === 'Lobby' ? 'neutral' : table.phase === 'MatchOver' ? 'success' : 'warning'"
        variant="subtle"
        size="sm"
      />
      <UBadge
        :label="`${table.playerCount} joueurs`"
        color="neutral"
        variant="outline"
        size="sm"
      />
      <span class="ms-auto flex items-center gap-1 text-xs text-muted">
        <UIcon
          name="i-lucide-wifi"
          class="size-3.5"
          :class="table.connectedPeople ? 'text-success' : 'text-dimmed'"
        />
        {{ table.connectedPeople }} connecté{{ table.connectedPeople > 1 ? 's' : '' }}
      </span>
    </div>

    <p class="text-xs text-muted">
      {{ table.endMode === 'deals' ? `En ${table.endValue} donnes` : `Jusqu’à ${table.endValue} points` }}
      · {{ table.dealsPlayed }} donne{{ table.dealsPlayed > 1 ? 's' : '' }} jouée{{ table.dealsPlayed > 1 ? 's' : '' }}
      <template v-if="table.contract && table.takerSeat !== null">
        · {{ table.seats[table.takerSeat]?.name }} en {{ contractLabels[table.contract as Contract] ?? table.contract }}
      </template>
    </p>

    <ul class="grid gap-1 text-sm">
      <li
        v-for="seat in table.seats"
        :key="seat.seat"
        class="flex items-center gap-2"
      >
        <span
          class="size-2 shrink-0 rounded-full"
          :class="seat.isBot ? 'bg-info' : seat.connected ? 'bg-success' : 'bg-error'"
          :title="seat.isBot ? 'Bot' : seat.connected ? 'Connecté' : 'Déconnecté'"
        />
        <span
          v-if="seat.empty"
          class="text-dimmed italic"
        >Place libre</span>
        <NuxtLink
          v-else-if="seat.userId"
          :to="`/admin/joueurs/${seat.userId}`"
          class="truncate hover:underline"
        >{{ seat.name }}</NuxtLink>
        <span
          v-else
          class="truncate"
        >{{ seat.name }}</span>
        <UBadge
          v-if="seat.isBot && seat.botLevel"
          :label="botLevelLabels[seat.botLevel] ?? seat.botLevel"
          color="info"
          variant="subtle"
          size="xs"
        />
        <UBadge
          v-else-if="!seat.isBot && seat.controlledBy === 'bot'"
          label="Pilote auto"
          color="warning"
          variant="subtle"
          size="xs"
        />
        <span class="ms-auto font-mono text-xs tabular-nums text-muted">{{ formatSigned(table.scores[seat.seat] ?? 0) }}</span>
      </li>
    </ul>

    <UButton
      v-if="table.dealsPlayed > 0"
      :to="`/admin/parties/${table.matchId}`"
      label="Détail de la partie"
      icon="i-lucide-arrow-right"
      trailing
      color="neutral"
      variant="ghost"
      size="xs"
    />
  </UCard>
</template>
