import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique
} from 'drizzle-orm/pg-core'
import type { CardThemeId } from '../../shared/utils/cardThemes'
import type { CardFormatId } from '../../shared/utils/printSpec'
import type { PipCardStyle } from '../../shared/utils/classicCards'
import type { DealStatsRecord } from '../../shared/tarot/stats'

const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID())

export const userRoleEnum = pgEnum('user_role', ['USER', 'ADMIN'])
export const authTokenPurposeEnum = pgEnum('auth_token_purpose', ['EMAIL_VERIFICATION', 'PASSWORD_RESET'])
export const deckTypeEnum = pgEnum('deck_type', ['classic52', 'tarot56', 'tarot78'])
export const deckStatusEnum = pgEnum('deck_status', ['draft', 'queued', 'generating', 'ready', 'failed'])
export const cardStatusEnum = pgEnum('card_status', ['pending', 'queued', 'generating', 'ready', 'failed'])
export const generationJobStatusEnum = pgEnum('generation_job_status', ['queued', 'running', 'completed', 'failed'])
export const exportTypeEnum = pgEnum('export_type', ['images', 'zip', 'pdf'])
export const exportJobStatusEnum = pgEnum('export_job_status', ['queued', 'running', 'ready', 'failed'])

export type DeckStyleSettings = {
  allowPhotoReuse: boolean
  visualStyle: string
  rolePrompts?: Partial<Record<'number' | 'ace' | 'jack' | 'knight' | 'queen' | 'king' | 'trump' | 'excuse', string>>
  suitPrompts?: Partial<Record<'hearts' | 'diamonds' | 'clubs' | 'spades' | 'trumps', string>>
  /** Deck colour theme (see shared/utils/cardThemes.ts). Drives prompts + frame colours. */
  colorTheme?: CardThemeId
  cardBackPrompt?: string
  cardBackImageUrl?: string | null
  cardBackImageKey?: string | null
  /** Card format of the deck (see shared/utils/printSpec.ts). Absent on old decks = poker. */
  cardFormat?: CardFormatId
  /** Format the current back was rendered in. Absent = poker. */
  cardBackFormat?: CardFormatId
  /** Aces and numerals: classic pips (default) or AI illustration like the other cards. */
  pipCardStyle?: PipCardStyle
  /** Set on a deck saved from someone else's share link (faces copied, no AI). */
  copiedFrom?: DeckCopySource
}

export type DeckCopySource = {
  deckId: string
  /** Variant the copy was made from (null = the deck itself). */
  variantId: string | null
  ownerName: string
  copiedAt: string
}

export type DeckCardMetadata = {
  label: string
  shortLabel: string
  suit?: string
  rank?: string
  role?: string
  sortOrder: number
  /** Legacy hint, ignored by the renderer: use `format` and the deck's cardFormat. */
  aspectRatio: '3:4' | '9:16'
  promptHint: string
  /** Format the stored face was rendered in. Absent on faces generated before formats = poker. */
  format?: CardFormatId
  /** Character layer (chroma-key cutout) of the last generation, to recompose without AI. */
  foregroundImageUrl?: string
  /** Layout version the face was drawn with (absent = 1); see CardFormat.layoutVersion. */
  layoutVersion?: number
  /** Set when the face is the classic pip design (no AI image). */
  design?: 'classic'
  /** Colour theme the classic face was drawn with, to redraw it when the theme changes. */
  theme?: CardThemeId
}

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  username: text('username').notNull(),
  picture: text('picture'),
  role: userRoleEnum('role').default('USER').notNull(),
  provider: text('provider'),
  providerUserId: text('provider_user_id'),
  passwordHash: text('password_hash'),
  locale: text('locale').default('fr-FR').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at'),
  passwordUpdatedAt: timestamp('password_updated_at'),
  emailVerifiedAt: timestamp('email_verified_at')
}, table => [
  unique().on(table.provider, table.providerUserId),
  index('users_email_idx').on(table.email)
])

export const authTokens = pgTable('auth_tokens', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: authTokenPurposeEnum('purpose').notNull(),
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, table => [
  index('auth_tokens_user_id_idx').on(table.userId),
  index('auth_tokens_purpose_idx').on(table.purpose, table.expiresAt),
  index('auth_tokens_used_at_idx').on(table.usedAt)
])

export const decks = pgTable('decks', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  type: deckTypeEnum('type').notNull(),
  status: deckStatusEnum('status').default('draft').notNull(),
  settings: jsonb('settings').$type<DeckStyleSettings>().notNull().default({
    allowPhotoReuse: true,
    visualStyle: 'illustration royale contemporaine'
  }),
  cardCount: integer('card_count').default(0).notNull(),
  readyCardCount: integer('ready_card_count').default(0).notNull(),
  /** Unguessable token of the public read-only link (null = not shared). */
  shareToken: text('share_token').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at')
}, table => [
  index('decks_user_id_idx').on(table.userId),
  index('decks_status_idx').on(table.status),
  index('decks_deleted_at_idx').on(table.deletedAt)
])

export const deckPersons = pgTable('deck_persons', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  /** Prompt layer applied to every card of this person (see cardPromptBuilder). */
  prompt: text('prompt'),
  /**
   * Illustrated portrait of the person in the deck style, attached to every
   * card of this person so the face stays the same (see personStyleReference).
   */
  styleReferenceKey: text('style_reference_key'),
  styleReferenceUrl: text('style_reference_url'),
  /** Photos + style it was drawn from; a different hash means it is stale. */
  styleReferenceHash: text('style_reference_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  index('deck_persons_deck_id_idx').on(table.deckId),
  index('deck_persons_user_id_idx').on(table.userId)
])

export const deckPhotos = pgTable('deck_photos', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  personId: text('person_id').references(() => deckPersons.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  originalFilename: text('original_filename'),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key').notNull(),
  url: text('url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, table => [
  index('deck_photos_deck_id_idx').on(table.deckId),
  index('deck_photos_user_id_idx').on(table.userId),
  index('deck_photos_person_id_idx').on(table.personId)
])

export const deckCards = pgTable('deck_cards', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sourcePhotoId: text('source_photo_id').references(() => deckPhotos.id, { onDelete: 'set null' }),
  sourcePersonId: text('source_person_id').references(() => deckPersons.id, { onDelete: 'set null' }),
  cardCode: text('card_code').notNull(),
  status: cardStatusEnum('status').default('pending').notNull(),
  metadata: jsonb('metadata').$type<DeckCardMetadata>().notNull(),
  prompt: text('prompt'),
  rawImageKey: text('raw_image_key'),
  rawImageUrl: text('raw_image_url'),
  finalImageKey: text('final_image_key'),
  finalImageUrl: text('final_image_url'),
  errorMessage: text('error_message'),
  sortOrder: integer('sort_order').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  unique().on(table.deckId, table.cardCode),
  index('deck_cards_deck_id_idx').on(table.deckId),
  index('deck_cards_user_id_idx').on(table.userId),
  index('deck_cards_status_idx').on(table.status),
  index('deck_cards_source_person_id_idx').on(table.sourcePersonId)
])

/** Print variant of a deck: every card and the back of the deck, except what it overrides. */
export const deckVariants = pgTable('deck_variants', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Back of this variant. All null = same back as the deck. */
  backPrompt: text('back_prompt'),
  backImageKey: text('back_image_key'),
  backImageUrl: text('back_image_url'),
  /** Format the variant back was rendered in. */
  backFormat: text('back_format').$type<CardFormatId>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  index('deck_variants_deck_id_idx').on(table.deckId)
])

export type DeckVariantCardMetadata = {
  /** Format the stored face was rendered in. */
  format?: CardFormatId
  /** Character layer of the last generation. */
  foregroundImageUrl?: string
  /** Layout version the face was drawn with (absent = 1). */
  layoutVersion?: number
}

/**
 * A card a variant overrides. Everything else (label, suit, role, and the
 * prompt when `prompt` is null) is read from the base card, so the variant
 * follows the deck for every card it does not override.
 */
export const deckVariantCards = pgTable('deck_variant_cards', {
  id: id(),
  variantId: text('variant_id').notNull().references(() => deckVariants.id, { onDelete: 'cascade' }),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  baseCardId: text('base_card_id').notNull().references(() => deckCards.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sourcePersonId: text('source_person_id').references(() => deckPersons.id, { onDelete: 'set null' }),
  sourcePhotoId: text('source_photo_id').references(() => deckPhotos.id, { onDelete: 'set null' }),
  /** Null = same prompt as the base card. */
  prompt: text('prompt'),
  status: cardStatusEnum('status').default('pending').notNull(),
  metadata: jsonb('metadata').$type<DeckVariantCardMetadata>().notNull().default({}),
  rawImageKey: text('raw_image_key'),
  rawImageUrl: text('raw_image_url'),
  finalImageKey: text('final_image_key'),
  finalImageUrl: text('final_image_url'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  unique().on(table.variantId, table.baseCardId),
  index('deck_variant_cards_variant_id_idx').on(table.variantId),
  index('deck_variant_cards_deck_id_idx').on(table.deckId)
])

export const generationJobs = pgTable('generation_jobs', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: generationJobStatusEnum('status').default('queued').notNull(),
  totalCards: integer('total_cards').default(0).notNull(),
  completedCards: integer('completed_cards').default(0).notNull(),
  failedCards: integer('failed_cards').default(0).notNull(),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  index('generation_jobs_deck_id_idx').on(table.deckId),
  index('generation_jobs_user_id_idx').on(table.userId),
  index('generation_jobs_status_idx').on(table.status)
])

export const exportJobs = pgTable('export_jobs', {
  id: id(),
  deckId: text('deck_id').notNull().references(() => decks.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: exportTypeEnum('type').notNull(),
  status: exportJobStatusEnum('status').default('queued').notNull(),
  storageKey: text('storage_key'),
  url: text('url'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, table => [
  index('export_jobs_deck_id_idx').on(table.deckId),
  index('export_jobs_user_id_idx').on(table.userId),
  index('export_jobs_status_idx').on(table.status)
])

/** A tarot match that reached at least one scored deal (statistics). */
export const tarotMatches = pgTable('tarot_matches', {
  id: id(),
  code: text('code').notNull(),
  hostUserId: text('host_user_id').references(() => users.id, { onDelete: 'set null' }),
  deckId: text('deck_id'),
  playerCount: integer('player_count').notNull(),
  endMode: text('end_mode').notNull(),
  endValue: integer('end_value').notNull(),
  withBots: boolean('with_bots').default(false).notNull(),
  /** Seats at the start of the first scored deal. */
  seats: jsonb('seats').$type<TarotMatchSeat[]>().notNull().default([]),
  dealCount: integer('deal_count').default(0).notNull(),
  /** Final scores per seat, once the match is over. */
  finalScores: jsonb('final_scores').$type<number[]>(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  finishedAt: timestamp('finished_at')
}, table => [
  index('tarot_matches_finished_at_idx').on(table.finishedAt)
])

export type TarotMatchSeat = {
  seat: number
  userId: string | null
  name: string
  isBot: boolean
  botLevel?: string
}

/** One scored deal, with the full record (hands, bids, result) of every seat. */
export const tarotDeals = pgTable('tarot_deals', {
  id: id(),
  matchId: text('match_id').notNull().references(() => tarotMatches.id, { onDelete: 'cascade' }),
  dealIndex: integer('deal_index').notNull(),
  playerCount: integer('player_count').notNull(),
  withBots: boolean('with_bots').default(false).notNull(),
  contract: text('contract').notNull(),
  success: boolean('success').notNull(),
  record: jsonb('record').$type<DealStatsRecord>().notNull(),
  playedAt: timestamp('played_at').defaultNow().notNull()
}, table => [
  unique().on(table.matchId, table.dealIndex),
  index('tarot_deals_played_at_idx').on(table.playedAt)
])

/** A person's line in a scored deal, to find their deals quickly. */
export const tarotDealPlayers = pgTable('tarot_deal_players', {
  id: id(),
  dealId: text('deal_id').notNull().references(() => tarotDeals.id, { onDelete: 'cascade' }),
  matchId: text('match_id').notNull().references(() => tarotMatches.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  seat: integer('seat').notNull(),
  role: text('role').notNull(),
  bid: text('bid'),
  won: boolean('won').notNull(),
  delta: integer('delta').notNull(),
  playerCount: integer('player_count').notNull(),
  withBots: boolean('with_bots').default(false).notNull(),
  playedAt: timestamp('played_at').defaultNow().notNull()
}, table => [
  unique().on(table.dealId, table.userId),
  index('tarot_deal_players_user_idx').on(table.userId, table.playedAt),
  index('tarot_deal_players_match_idx').on(table.matchId)
])

/** A person's final place in a finished match. */
export const tarotMatchPlayers = pgTable('tarot_match_players', {
  id: id(),
  matchId: text('match_id').notNull().references(() => tarotMatches.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  seat: integer('seat').notNull(),
  score: integer('score').notNull(),
  rank: integer('rank').notNull(),
  finishedAt: timestamp('finished_at').defaultNow().notNull()
}, table => [
  unique().on(table.matchId, table.userId),
  index('tarot_match_players_user_idx').on(table.userId, table.finishedAt)
])
