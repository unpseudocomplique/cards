import type { PipCardStyle } from '~~/shared/utils/classicCards'
import type { CardThemeId } from '~~/shared/utils/cardThemes'
import type { CardFormatId } from '~~/shared/utils/printSpec'

export type DeckType = 'classic52' | 'tarot56' | 'tarot78'
export type CardRolePromptKey = 'number' | 'ace' | 'jack' | 'knight' | 'queen' | 'king' | 'trump' | 'excuse'
export type CardSuitPromptKey = 'hearts' | 'diamonds' | 'clubs' | 'spades' | 'trumps'

export type DeckSummary = {
  id: string
  title: string
  description: string | null
  type: DeckType
  status: 'draft' | 'queued' | 'generating' | 'ready' | 'failed'
  cardCount: number
  readyCardCount: number
  /** Token of the public read-only link (null/absent = not shared). */
  shareToken?: string | null
  createdAt: string
  updatedAt: string
  /** Up to three ready faces picked for the deck cover (list endpoint only). */
  coverUrls?: string[]
  settings?: DeckSettings
}

export type DeckCard = {
  id: string
  cardCode: string
  sourcePhotoId: string | null
  sourcePersonId: string | null
  status: 'pending' | 'queued' | 'generating' | 'ready' | 'failed'
  metadata: {
    label: string
    shortLabel: string
    suit?: string
    rank?: string
    role?: string
    sortOrder: number
    aspectRatio: '3:4' | '9:16'
    promptHint: string
    /** Format the stored face was rendered in (absent = poker). */
    format?: CardFormatId
    /** 'classic' when the face is the ready-made pip design (no AI). */
    design?: 'classic'
    /** Character layer of the last generation (needed to retouch the card). */
    foregroundImageUrl?: string
  }
  prompt: string | null
  rawImageUrl: string | null
  finalImageUrl: string | null
  errorMessage: string | null
}

export type DeckPhoto = {
  id: string
  personId: string | null
  label: string
  url: string
  originalFilename: string | null
  size: number
  createdAt: string
}

export type DeckPerson = {
  id: string
  label: string
  /** Prompt layer applied to all of this person's cards. */
  prompt: string | null
  createdAt: string
  photos: DeckPhoto[]
}

export type DeckSettings = {
  allowPhotoReuse: boolean
  visualStyle: string
  rolePrompts?: Partial<Record<CardRolePromptKey, string>>
  suitPrompts?: Partial<Record<CardSuitPromptKey, string>>
  colorTheme?: CardThemeId
  cardBackPrompt?: string
  cardBackImageUrl?: string | null
  cardBackImageKey?: string | null
  /** Deck card format (absent on decks created before formats = poker). */
  cardFormat?: CardFormatId
  /** Format the current back was rendered in (absent = poker). */
  cardBackFormat?: CardFormatId
  /** Aces and numerals: classic pips (default) or AI illustration. */
  pipCardStyle?: PipCardStyle
  /** Set on a deck saved from someone else's share link. */
  copiedFrom?: { deckId: string, variantId: string | null, ownerName: string, copiedAt: string }
}

/** A card overridden in a print variant; every other field comes from the deck card. */
export type DeckVariantCard = {
  id: string
  variantId: string
  baseCardId: string
  sourcePersonId: string | null
  sourcePhotoId: string | null
  /** null = same prompt as the deck card. */
  prompt: string | null
  status: DeckCard['status']
  metadata: { format?: CardFormatId }
  rawImageUrl: string | null
  finalImageUrl: string | null
  errorMessage: string | null
  /** Has its own generated face with the layers a retouch needs. */
  canRetouch?: boolean
}

/** Print variant: the whole deck, except the cards listed in `cards`. */
export type DeckVariant = {
  id: string
  name: string
  /** Back of its own; null = same back as the deck. */
  back: { prompt: string | null, imageUrl: string, format: CardFormatId | null } | null
  createdAt: string
  cards: DeckVariantCard[]
}

export type DeckDetails = {
  deck: DeckSummary & {
    settings: DeckSettings
  }
  cards: DeckCard[]
  persons: DeckPerson[]
  /** Absent on payloads that predate variants. */
  variants?: DeckVariant[]
  photos: DeckPhoto[]
}
