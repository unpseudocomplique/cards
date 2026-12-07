import { BID_RANK, type Contract } from '../bid'
import { isOudler } from '../deck'
import type { BotLevel, CardId, PlayerCount } from '../types'
import { botSuit, isRealTrump, PLAIN_SUITS, rankOf } from './cards'
import type { Rng } from './rng'

/**
 * Classic French point count for a tarot hand (the one taught in clubs):
 * trumps, oudlers (the Petit only counts when it is protected), honours,
 * long suits and voids/singletons.
 */
export function handPoints(hand: CardId[]): number {
  const trumps = hand.filter(isRealTrump)
  const trumpCount = trumps.length
  let total = trumpCount * 5
  for (const trump of trumps) {
    const rank = rankOf(trump)
    if (rank >= 16 && rank <= 20) {
      total += 2
    }
  }
  if (hand.includes('trump-21' as CardId)) {
    total += 10
  }
  if (hand.includes('excuse' as CardId)) {
    total += 8
  }
  if (hand.includes('trump-1' as CardId)) {
    total += trumpCount >= 6 ? 8 : trumpCount === 5 ? 6 : trumpCount === 4 ? 3 : 0
  }
  for (const suit of PLAIN_SUITS) {
    const cards = hand.filter(card => botSuit(card) === suit)
    const has = (rank: string) => cards.includes(`${suit}-${rank}` as CardId)
    if (has('k')) {
      total += 6
    }
    if (has('q')) {
      total += has('k') ? 4 : 2
    }
    if (has('c')) {
      total += has('k') || has('q') ? 2 : 1
    }
    if (has('j')) {
      total += 1
    }
    const length = cards.length
    if (length >= 5) {
      total += length === 5 ? 5 : length === 6 ? 7 : 9
    }
    if (trumpCount >= 4) {
      if (length === 0) {
        total += 6
      } else if (length === 1 && !has('k')) {
        total += 3
      }
    }
  }
  return total
}

const LADDER: Contract[] = ['prise', 'garde', 'garde_sans', 'garde_contre']

/**
 * Points (counted before the dog) needed for each contract. Set from bot
 * games where the first player took whatever his hand: below these counts the
 * taker loses more than he wins against a defence of the same level. Higher
 * than the club table (40 / 56 / 71 / 81 with 4 players), made for people.
 */
const THRESHOLDS: Record<PlayerCount, Record<Contract, number>> = {
  3: { prise: 75, garde: 84, garde_sans: 94, garde_contre: 104 },
  4: { prise: 58, garde: 66, garde_sans: 76, garde_contre: 86 },
  5: { prise: 37, garde: 47, garde_sans: 58, garde_contre: 66 }
}

function thresholdFor(contract: Contract, playerCount: PlayerCount): number {
  return THRESHOLDS[playerCount][contract]
}

/** How many points a beginner adds to its count. */
const FACILE_OPTIMISM = 4

export function chooseBid(
  hand: CardId[],
  playerCount: PlayerCount,
  level: BotLevel,
  minOvercall: Contract | null,
  rng: Rng
): Contract | 'passe' {
  // A beginner counts its hand roughly and is a bit optimistic; a medium
  // player sometimes misjudges a borderline hand; the hard bot counts exactly.
  const noise = level === 'facile' ? (rng() - 0.5) * 16 + FACILE_OPTIMISM : level === 'moyen' ? (rng() - 0.5) * 6 : 0
  const value = handPoints(hand) + noise
  let wanted: Contract | null = null
  for (const contract of [...LADDER].reverse()) {
    if (value >= thresholdFor(contract, playerCount)) {
      wanted = contract
      break
    }
  }
  // Garde sans / contre without at least two oudlers is a gamble.
  const oudlers = hand.filter(isOudler).length
  if (oudlers < 2 && wanted && BID_RANK[wanted] > BID_RANK.garde) {
    wanted = 'garde'
  }

  if (!wanted) {
    return 'passe'
  }
  if (minOvercall && BID_RANK[wanted] <= BID_RANK[minOvercall]) {
    return 'passe'
  }
  return wanted
}
