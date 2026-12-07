<script setup lang="ts">
import { botLevelLabels, formatSigned, ranksOf } from '~/utils/adminFormat'

/** The seats of a match, best score first when the scores are known. */
const props = defineProps<{
  seats: Array<{ seat: number, userId: string | null, name: string, isBot: boolean, botLevel?: string | null }>
  scores?: number[] | null
  highlightUserId?: string
}>()

const rows = computed(() => {
  const scores = props.scores ?? null
  const ranks = scores ? ranksOf(scores) : null
  const list = props.seats.map(seat => ({
    ...seat,
    score: scores ? scores[seat.seat] ?? 0 : null,
    rank: ranks ? ranks[seat.seat] ?? null : null
  }))
  return scores ? list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)) : list
})
</script>

<template>
  <ul class="flex flex-wrap gap-1.5">
    <li
      v-for="seat in rows"
      :key="seat.seat"
    >
      <UBadge
        :color="seat.rank === 1 ? 'primary' : 'neutral'"
        :variant="seat.userId && seat.userId === highlightUserId ? 'solid' : 'subtle'"
        size="sm"
        class="gap-1"
      >
        <UIcon
          :name="seat.isBot ? 'i-lucide-bot' : seat.rank === 1 ? 'i-lucide-crown' : 'i-lucide-user'"
          class="size-3.5"
        />
        <NuxtLink
          v-if="seat.userId"
          :to="`/admin/joueurs/${seat.userId}`"
          class="hover:underline"
          @click.stop
        >
          {{ seat.name || 'Sans nom' }}
        </NuxtLink>
        <span
          v-else
          :title="seat.botLevel ? botLevelLabels[seat.botLevel] : undefined"
        >{{ seat.name || 'Bot' }}</span>
        <span
          v-if="seat.score !== null"
          class="font-mono tabular-nums opacity-80"
        >{{ formatSigned(seat.score) }}</span>
      </UBadge>
    </li>
  </ul>
</template>
