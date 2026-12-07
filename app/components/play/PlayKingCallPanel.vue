<script setup lang="ts">
import type { CardId } from '~~/shared/tarot'
import { callableCards, sortHand } from '~~/shared/tarot'

const props = defineProps<{
  hand: CardId[]
  faceUrlFor: (card: CardId) => string | null
}>()

/* Kings, plus queens with the 4 kings, etc. (FFT). */
const options = computed(() => callableCards(props.hand))
/* The hand stays in sight: the call depends on what you hold in each suit. */
const sorted = computed(() => sortHand(props.hand))

const emit = defineEmits<{
  call: [king: CardId]
}>()

const RANKS: Record<string, string> = { k: 'Roi', q: 'Dame', c: 'Cavalier', j: 'Valet' }
const SUITS: Record<string, string> = { hearts: 'cœur', diamonds: 'carreau', clubs: 'trèfle', spades: 'pique' }

function label(card: CardId) {
  const [suit, rank] = card.split('-')
  return `${RANKS[rank ?? ''] ?? ''} de ${SUITS[suit ?? ''] ?? ''}`
}
</script>

<template>
  <PlayPanel
    title="Appelez un roi"
    description="Le joueur qui le possède sera votre partenaire secret."
    icon="i-lucide-crown"
  >
    <div class="flex flex-wrap justify-center gap-3">
      <button
        v-for="king in options"
        :key="king"
        type="button"
        class="group flex flex-col items-center gap-1.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        @click="emit('call', king)"
      >
        <span class="transition-transform duration-150 group-hover:-translate-y-1.5">
          <PlayDeckCard
            :card-id="king"
            :face-url="faceUrlFor(king)"
            size="md"
          />
        </span>
        <span class="text-xs text-white/70 group-hover:text-white">{{ label(king) }}</span>
      </button>
    </div>

    <div
      v-if="sorted.length"
      class="mt-4 border-t border-white/10 pt-3 short:mt-2 short:pt-2"
    >
      <p class="mb-2 text-center text-xs font-semibold tracking-wide text-white/50 uppercase">
        Votre jeu
      </p>
      <ul
        class="flex flex-wrap justify-center gap-y-1.5 pl-4"
        aria-label="Votre jeu"
      >
        <li
          v-for="card in sorted"
          :key="card"
          class="-ml-4"
        >
          <PlayDeckCard
            :card-id="card"
            :face-url="faceUrlFor(card)"
            size="xs"
          />
        </li>
      </ul>
    </div>
  </PlayPanel>
</template>
