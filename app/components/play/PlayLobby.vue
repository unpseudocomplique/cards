<script setup lang="ts">
import { BOT_LEVEL_LABELS, BOT_LEVELS, DEFAULT_BOT_LEVEL } from '~~/shared/tarot'
import type { BotLevel, PublicGameView } from '~~/shared/tarot'

const props = defineProps<{
  code: string
  state: PublicGameView | null
  connected: boolean
  isHost: boolean
  inviteUrl: string
}>()

const emit = defineEmits<{
  addBot: [level: BotLevel]
  setBotLevel: [seat: number, level: BotLevel]
  removeBot: [seat: number]
  start: []
}>()

const toast = useToast()

const BOT_LEVEL_HINTS: Record<BotLevel, string> = {
  facile: 'Joue simplement et se trompe souvent',
  moyen: 'Retient les cartes tombées et joue pour son camp',
  difficile: 'Déduit les coupes et simule les donnes possibles avant chaque carte'
}
const nextBotLevel = ref<BotLevel>(DEFAULT_BOT_LEVEL)

function cycleBotLevel(seatId: number, current: BotLevel | undefined) {
  const index = BOT_LEVELS.indexOf(current ?? DEFAULT_BOT_LEVEL)
  emit('setBotLevel', seatId, BOT_LEVELS[(index + 1) % BOT_LEVELS.length]!)
}
const { copy, copied } = useClipboard({ copiedDuring: 2000 })
const canShare = computed(() => import.meta.client && typeof navigator.share === 'function')

const seated = computed(() => props.state?.seats.filter(seat => seat.userId || seat.controlledBy === 'bot').length ?? 0)
const missing = computed(() => (props.state?.playerCount ?? 0) - seated.value)
const ready = computed(() => props.state?.seats.every(seat => seat.userId !== null) ?? false)

/** The link without its scheme, easier to read. */
const inviteLabel = computed(() => props.inviteUrl.replace(/^https?:\/\//, ''))

const endLabel = computed(() => {
  if (!props.state) {
    return ''
  }
  return props.state.endMode === 'threshold'
    ? `Partie en ${props.state.endValue} points`
    : `Partie en ${props.state.endValue} donne${props.state.endValue > 1 ? 's' : ''}`
})

function seatPosition(index: number, total: number) {
  const angle = Math.PI / 2 + (index * 2 * Math.PI) / total
  return {
    left: `${50 + 42 * Math.cos(angle)}%`,
    top: `${50 + 38 * Math.sin(angle)}%`
  }
}

async function copyLink() {
  await copy(props.inviteUrl)
  toast.add({ title: 'Lien copié', description: 'Envoyez-le aux autres joueurs.', color: 'success', icon: 'i-lucide-link' })
}

async function share() {
  try {
    await navigator.share({ title: 'Une partie de tarot ?', text: `Rejoins ma table (code ${props.code})`, url: props.inviteUrl })
  } catch {
    // Share sheet dismissed.
  }
}
</script>

<template>
  <div class="relative min-h-dvh overflow-x-clip px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6">
    <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_45%,var(--color-violet-950),transparent_80%)]" />

    <div class="relative mx-auto flex max-w-3xl flex-col gap-8 short:gap-4">
      <header class="flex items-center justify-between">
        <UButton
          to="/play"
          icon="i-lucide-arrow-left"
          label="Quitter"
          color="neutral"
          variant="ghost"
        />
        <UBadge
          :label="connected ? 'Connecté' : 'Connexion…'"
          :color="connected ? 'success' : 'warning'"
          variant="subtle"
          :icon="connected ? 'i-lucide-wifi' : 'i-lucide-loader-circle'"
          :ui="{ leadingIcon: connected ? '' : 'animate-spin' }"
        />
      </header>

      <div class="text-center">
        <p class="text-sm text-muted">
          Salle d’attente · {{ endLabel }}
        </p>
        <h1 class="mt-2 font-display text-5xl text-highlighted sm:text-6xl short:mt-0 short:text-3xl">
          Table {{ code }}
        </h1>
      </div>

      <AppInstallBanner class="mx-auto w-full max-w-xl short:hidden" />

      <template v-if="state">
        <!-- Table -->
        <div class="relative mx-auto aspect-[16/10] w-full max-w-xl short:max-w-sm">
          <div class="absolute inset-[16%_14%] rounded-[50%] bg-emerald-900 shadow-[inset_0_0_80px_rgba(0,0,0,0.65),0_30px_60px_-20px_rgba(0,0,0,0.8)] ring-[10px] ring-amber-950" />
          <div class="absolute inset-0 grid place-items-center">
            <p
              class="rounded-full bg-black/30 px-4 py-1.5 text-sm font-medium text-white/80 backdrop-blur"
              aria-live="polite"
            >
              <template v-if="ready">
                Tout le monde est là
              </template>
              <template v-else>
                {{ missing }} place{{ missing > 1 ? 's' : '' }} libre{{ missing > 1 ? 's' : '' }}
              </template>
            </p>
          </div>

          <div
            v-for="(seat, index) in state.seats"
            :key="seat.seatId"
            class="absolute flex w-24 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 text-center"
            :style="seatPosition(index, state.seats.length)"
          >
            <div class="relative">
              <UAvatar
                v-if="seat.userId || seat.controlledBy === 'bot'"
                :alt="seat.name"
                :icon="seat.controlledBy === 'bot' ? 'i-lucide-bot' : undefined"
                size="xl"
                :class="seat.controlledBy === 'bot' ? 'bg-sky-950 text-sky-300 ring-2 ring-sky-400/40' : 'bg-primary/20 text-primary ring-2 ring-primary/50'"
                :chip="seat.controlledBy === 'human' ? { color: seat.connected ? 'success' : 'neutral', position: 'bottom-right' } : undefined"
              />
              <div
                v-else
                class="grid size-12 place-items-center rounded-full border-2 border-dashed border-white/25 text-white/40"
              >
                <UIcon
                  name="i-lucide-user-round-plus"
                  class="size-5"
                />
              </div>
              <UButton
                v-if="isHost && seat.controlledBy === 'bot'"
                icon="i-lucide-x"
                size="xs"
                color="neutral"
                variant="solid"
                class="absolute -top-1.5 -right-1.5 rounded-full p-0.5"
                :aria-label="`Retirer ${seat.name}`"
                @click="emit('removeBot', seat.seatId)"
              />
            </div>
            <p class="w-full truncate text-xs font-medium text-default">
              {{ seat.userId || seat.controlledBy === 'bot' ? seat.name : 'Libre' }}
              <span
                v-if="seat.seatId === 0"
                class="text-dimmed"
              > · hôte</span>
            </p>
            <template v-if="seat.controlledBy === 'bot'">
              <UButton
                v-if="isHost"
                :label="BOT_LEVEL_LABELS[seat.botLevel ?? DEFAULT_BOT_LEVEL]"
                trailing-icon="i-lucide-refresh-cw"
                size="xs"
                color="info"
                variant="soft"
                class="-mt-1 rounded-full"
                :aria-label="`Niveau de ${seat.name} : ${BOT_LEVEL_LABELS[seat.botLevel ?? DEFAULT_BOT_LEVEL]}. Changer`"
                @click="cycleBotLevel(seat.seatId, seat.botLevel)"
              />
              <UBadge
                v-else
                :label="BOT_LEVEL_LABELS[seat.botLevel ?? DEFAULT_BOT_LEVEL]"
                size="sm"
                color="info"
                variant="soft"
                class="-mt-1 rounded-full"
              />
            </template>
          </div>
        </div>

        <!-- Invite: only useful while seats are free -->
        <div
          v-if="!ready"
          class="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-2xl bg-elevated/60 p-4 ring ring-default backdrop-blur"
        >
          <p class="text-sm text-muted">
            Invitez les autres joueurs · code <span class="font-mono font-semibold text-default">{{ code }}</span>
          </p>
          <!-- Phones: a truncated URL helps no one, the buttons say it all. -->
          <UInput
            :model-value="inviteLabel"
            readonly
            class="hidden w-full sm:block"
            :ui="{ base: 'font-mono text-xs' }"
            aria-label="Lien d’invitation"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <div class="flex w-full gap-2">
            <UButton
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              :label="copied ? 'Lien copié' : 'Copier le lien'"
              color="neutral"
              variant="subtle"
              size="lg"
              class="flex-1 justify-center"
              @click="copyLink"
            />
            <UButton
              v-if="canShare"
              icon="i-lucide-share"
              label="Partager"
              color="neutral"
              variant="subtle"
              size="lg"
              class="flex-1 justify-center"
              @click="share"
            />
          </div>
        </div>

        <!-- Host actions -->
        <div
          v-if="isHost && !ready"
          class="mx-auto flex w-full max-w-md flex-col items-center gap-2"
        >
          <p class="text-sm text-muted">
            Niveau des bots
          </p>
          <div
            class="grid w-full grid-cols-3 gap-1 rounded-xl bg-elevated/60 p-1 ring ring-default"
            role="radiogroup"
            aria-label="Niveau des bots"
          >
            <UButton
              v-for="level in BOT_LEVELS"
              :key="level"
              :label="BOT_LEVEL_LABELS[level]"
              role="radio"
              :aria-checked="nextBotLevel === level"
              :color="nextBotLevel === level ? 'primary' : 'neutral'"
              :variant="nextBotLevel === level ? 'solid' : 'ghost'"
              block
              @click="nextBotLevel = level"
            />
          </div>
          <p class="text-center text-xs text-dimmed">
            {{ BOT_LEVEL_HINTS[nextBotLevel] }}
          </p>
        </div>
        <!-- Host actions stay under the thumb on phones. -->
        <div
          v-if="isHost"
          class="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mx-auto flex w-full max-w-md flex-col items-stretch gap-3 sm:static sm:flex-row sm:justify-center"
        >
          <UButton
            v-if="!ready"
            :label="`Ajouter un bot ${BOT_LEVEL_LABELS[nextBotLevel].toLowerCase()}`"
            icon="i-lucide-bot"
            color="neutral"
            variant="subtle"
            size="lg"
            class="justify-center bg-elevated shadow-lg shadow-black/40 sm:shadow-none"
            @click="emit('addBot', nextBotLevel)"
          />
          <UButton
            label="Lancer la partie"
            icon="i-lucide-play"
            size="xl"
            class="justify-center shadow-lg shadow-black/40 sm:shadow-none"
            :disabled="!ready"
            @click="emit('start')"
          />
        </div>
        <p
          v-else
          class="text-center text-sm text-muted"
          aria-live="polite"
        >
          {{ ready ? 'Tout le monde est là : l’hôte va lancer la partie.' : 'L’hôte lancera la partie dès que la table sera complète.' }}
        </p>
      </template>

      <div
        v-else
        class="mx-auto w-full max-w-xl space-y-4"
      >
        <USkeleton class="aspect-[16/10] w-full rounded-[50%]" />
        <USkeleton class="mx-auto h-16 w-full max-w-md rounded-2xl" />
      </div>
    </div>
  </div>
</template>
