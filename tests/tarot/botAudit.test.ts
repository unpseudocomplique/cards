import { describe, it } from 'vitest'
import { apply } from '../../shared/tarot/apply'
import { chooseBotIntent, handPoints } from '../../shared/tarot/botPolicy'
import { createEmptyGame } from '../../shared/tarot/createGame'
import { legalMovesForSeat } from '../../shared/tarot/legalMoves'
import { beats, botSuit, currentWinner, isRealTrump, ledSuitOf, points, rankOf } from '../../shared/tarot/bot/cards'
import type { BotLevel, CardId, GameState, Intent, PlayerCount } from '../../shared/tarot/types'

/**
 * Strategy audit of the bots: plays many deals and counts, per level, the
 * classic tarot mistakes. Run on demand:
 *   BOT_AUDIT=60 BOT_AUDIT_PLAYERS=4,5 pnpm vitest run tests/tarot/botAudit.test.ts
 * BOT_AUDIT_DUELS=difficile/moyen only plays the listed duels (same deals,
 * levels swapped between seats); BOT_CALIBRATE=250 measures where taking pays.
 */

type Policy = { label: string, level: BotLevel, choose: (state: GameState, seat: number) => Intent }

const HOST = 'user:host'

function loadPolicies(): Policy[] {
  const levels: BotLevel[] = ['facile', 'moyen', 'difficile']
  return levels.map(level => ({ label: level, level, choose: (s, seat) => chooseBotIntent(s, seat, level) }))
}

function table(count: PlayerCount, seed: number): GameState {
  let state = createEmptyGame({ hostUserId: HOST, playerCount: count, endMode: 'deals', endValue: 1, deckId: 'deck-test' })
  state = {
    ...state,
    seats: state.seats.map((seat, index) => index === 0
      ? { ...seat, userId: 'bot:1', name: 'Bot 1', controlledBy: 'bot' as const, botLevel: 'moyen' as BotLevel }
      : seat),
    hostUserId: HOST
  }
  for (let i = 1; i < count; i++) {
    const added = apply(state, { type: 'addBot', level: 'moyen' }, { userId: HOST })
    if (!added.ok) {
      throw new Error(added.reason)
    }
    state = added.state
  }
  state = { ...state, rngCounter: seed, dealerSeat: seed % count }
  const started = apply(state, { type: 'start' }, { userId: HOST })
  if (!started.ok) {
    throw new Error(started.reason)
  }
  return started.state
}

function actingSeat(state: GameState): number {
  if (state.playerCount === 5 && state.bid && !state.calledKing
    && (state.phase === 'DogEcarta' || state.phase === 'ReadyToPlay')) {
    return state.bid.seat
  }
  return state.currentSeat
}

type Play = { seat: number, card: CardId, legal: CardId[], before: Array<{ seat: number, card: CardId }>, hands: CardId[][], trickIndex: number, publicVoids: Array<Set<string>> }

type Stats = {
  decisions: number
  faults: Record<string, number>
  takes: number
  wins: number
  takerScore: number
  contracts: Record<string, { takes: number, wins: number }>
  seatDelta: number
  seatDeals: number
}

const FAULTS = {
  chargeLost: 'charge un pli perdu',
  noCharge: 'ne charge pas le pli de son camp',
  petitLost: 'perd le Petit sans y être forcé',
  defTrumpLead: 'défense qui entame atout',
  overPartner: 'surcoupe son partenaire',
  bigTrump: 'gros atout gaspillé',
  kingCut: 'roi joué dans une coupe connue',
  kingLost: 'roi pris par l’adversaire',
  excuseLate: 'Excuse gardée trop tard'
} as const

function emptyStats(): Stats {
  return { decisions: 0, faults: Object.fromEntries(Object.keys(FAULTS).map(k => [k, 0])), takes: 0, wins: 0, takerScore: 0, contracts: {}, seatDelta: 0, seatDeals: 0 }
}

function publicVoids(state: GameState): Array<Set<string>> {
  const voids = Array.from({ length: state.playerCount }, () => new Set<string>())
  for (const trick of [...(state.playedTricks ?? []), state.trick]) {
    const led = ledSuitOf(trick)
    if (!led) {
      continue
    }
    for (const entry of trick) {
      const suit = botSuit(entry.card)
      if (entry.card === 'excuse' || suit === led) {
        continue
      }
      voids[entry.seat]!.add(led)
      if (suit !== 'trumps') {
        voids[entry.seat]!.add('trumps')
      }
    }
  }
  return voids
}

/** Plays one deal; returns the final state and every card decision. */
function playDeal(count: PlayerCount, seed: number, seatPolicy: Policy[]): { end: GameState, plays: Play[] } | null {
  let state = table(count, seed)
  const plays: Play[] = []
  for (let steps = 0; steps < 600; steps++) {
    if (state.phase === 'Scoring') {
      return { end: state, plays }
    }
    const seat = actingSeat(state)
    const policy = seatPolicy[seat]!
    const intent = policy.choose(state, seat)
    if (intent.type === 'playCard') {
      plays.push({
        seat,
        card: intent.card,
        legal: legalMovesForSeat(state, seat),
        before: state.trick.map(e => ({ ...e })),
        hands: state.hands.map(h => [...h]),
        trickIndex: state.playedTricks?.length ?? 0,
        publicVoids: publicVoids(state)
      })
    }
    const result = apply(state, intent, { userId: state.seats[seat]!.userId!, seat })
    if (!result.ok) {
      throw new Error(`${intent.type} rejected: ${result.reason}`)
    }
    if (result.events.some(event => event.type === 'redeal')) {
      return null
    }
    state = result.state
  }
  throw new Error('deal did not finish')
}

function attackCamp(end: GameState, firstHands: CardId[][]): Set<number> {
  const attack = new Set<number>([end.bid!.seat])
  if (end.playerCount === 5 && end.calledKing) {
    const holder = firstHands.findIndex(h => h.includes(end.calledKing!))
    if (holder >= 0) {
      attack.add(holder)
    }
  }
  return attack
}

function audit(end: GameState, plays: Play[], seatPolicy: Policy[], stats: Map<string, Stats>) {
  if (plays.length === 0) {
    return
  }
  const attack = attackCamp(end, plays[0]!.hands)
  const camp = (s: number) => attack.has(s)
  const tricks = end.playedTricks ?? []
  const n = end.playerCount
  for (const play of plays) {
    const st = stats.get(seatPolicy[play.seat]!.label)!
    if (play.legal.length > 1) {
      st.decisions++
    }
    if (play.legal.length <= 1) {
      continue
    }
    const trick = tricks[play.trickIndex]
    if (!trick) {
      continue
    }
    const finalWinner = currentWinner(trick)!
    const ourTrick = camp(finalWinner.seat) === camp(play.seat)
    const before = play.before
    const led = ledSuitOf(before)
    const winnerBefore = currentWinner(before)
    const position = before.length
    const after = Array.from({ length: n - position - 1 }, (_, i) => (play.seat + 1 + i) % n)
    const allyAfter = after.some(s => camp(s) === camp(play.seat))
    const pts = points(play.card)
    const plain = (c: CardId) => !isRealTrump(c) && c !== 'excuse'

    // Honour thrown on a trick the other camp takes, while a cheaper card was possible.
    if (winnerBefore && led && camp(winnerBefore.seat) !== camp(play.seat) && !allyAfter && !ourTrick
      && plain(play.card) && pts >= 2.5
      && !play.legal.some(c => beats(c, winnerBefore.card, led))
      && play.legal.some(c => c !== 'trump-1' && points(c) < pts)) {
      st.faults.chargeLost!++
    }
    // Last to play, my camp holds the trick, small card played while an honour (not a king) could go in.
    if (winnerBefore && led && after.length === 0 && camp(winnerBefore.seat) === camp(play.seat)
      && pts <= 0.5 && play.card !== 'excuse'
      && play.legal.some(c => plain(c) && points(c) >= 1.5 && !c.endsWith('-k') && !beats(c, winnerBefore.card, led))) {
      st.faults.noCharge!++
    }
    if (play.card === 'trump-1' && !ourTrick && play.legal.some(c => c !== 'trump-1')) {
      st.faults.petitLost!++
    }
    if (position === 0 && !camp(play.seat) && isRealTrump(play.card)
      && play.hands[play.seat]!.some(plain) && play.hands[play.seat]!.length > 3) {
      st.faults.defTrumpLead!++
    }
    if (winnerBefore && led && camp(winnerBefore.seat) === camp(play.seat) && winnerBefore.seat !== play.seat
      && isRealTrump(play.card) && botSuit(winnerBefore.card) === 'trumps'
      && beats(play.card, winnerBefore.card, led) && ourTrick
      && play.legal.some(c => !beats(c, winnerBefore.card, led))) {
      st.faults.overPartner!++
    }
    if (finalWinner.seat === play.seat && isRealTrump(play.card) && play.card !== 'trump-21' && rankOf(play.card) >= 15) {
      const others = trick.filter(e => e.seat !== play.seat && e.card !== 'excuse')
      const cheaper = play.legal.filter(c => isRealTrump(c) && c !== 'trump-1' && rankOf(c) <= rankOf(play.card) - 5
        && others.every(o => beats(c, o.card, ledSuitOf(trick))))
      if (cheaper.length > 0) {
        st.faults.bigTrump!++
      }
    }
    if (play.card.endsWith('-k') && plain(play.card) && !ourTrick) {
      st.faults.kingLost!++
    }
    if (position === 0 && play.card.endsWith('-k') && plain(play.card)) {
      const suit = botSuit(play.card)!
      const cutter = after.some(s => camp(s) !== camp(play.seat) && play.publicVoids[s]!.has(suit) && !play.publicVoids[s]!.has('trumps'))
      if (cutter) {
        st.faults.kingCut!++
      }
    }
  }
  // Excuse still in hand with two tricks to go (it is then forced late or lost).
  for (const play of plays) {
    if (play.card === 'excuse' && play.trickIndex >= (end.playedTricks?.length ?? 0) - 1) {
      stats.get(seatPolicy[play.seat]!.label)!.faults.excuseLate!++
    }
  }

  const taker = end.bid!.seat
  const tst = stats.get(seatPolicy[taker]!.label)!
  const delta = end.lastDeltas?.[taker] ?? 0
  tst.takes++
  tst.takerScore += delta
  const row = tst.contracts[end.bid!.contract] ??= { takes: 0, wins: 0 }
  row.takes++
  if (delta > 0) {
    tst.wins++
    row.wins++
  }
  for (let s = 0; s < n; s++) {
    const st = stats.get(seatPolicy[s]!.label)!
    st.seatDelta += end.lastDeltas?.[s] ?? 0
    st.seatDeals++
  }
}

const deals = Number(process.env.BOT_AUDIT ?? 0)
const calibrate = Number(process.env.BOT_CALIBRATE ?? 0)

/**
 * Bidding calibration: the first player to speak takes `contract` whatever
 * the hand, the others pass, then the deal is played by `level` bots. The
 * taker's average result by hand count shows where taking starts to pay.
 */
describe('bot bidding calibration', () => {
  it.runIf(calibrate > 0)('expected result of a take by hand count', () => {
    const players = (process.env.BOT_AUDIT_PLAYERS ?? '4,5').split(',').map(Number) as PlayerCount[]
    const levels = (process.env.BOT_CALIBRATE_LEVELS ?? 'moyen,difficile').split(',') as BotLevel[]
    const contracts = (process.env.BOT_CALIBRATE_CONTRACTS ?? 'prise,garde').split(',') as Array<'prise' | 'garde' | 'garde_sans' | 'garde_contre'>
    for (const count of players) {
      for (const level of levels) {
        for (const contract of contracts) {
          const buckets = new Map<number, { n: number, total: number, wins: number }>()
          let takerPoints = 0
          const forced: Policy = {
            label: `${level}:${contract}`,
            level,
            choose: (state, seat) => {
              if (state.phase === 'Bidding') {
                if (state.bidSpoken.length === 0) {
                  takerPoints = handPoints(state.hands[seat]!)
                  return { type: 'bid', bid: contract }
                }
                return { type: 'bid', bid: 'passe' }
              }
              return chooseBotIntent(state, seat, level)
            }
          }
          for (let seed = 1; seed <= calibrate; seed++) {
            const seats = Array.from({ length: count }, () => forced)
            const res = playDeal(count, seed * 15485863 + count, seats)
            if (!res || !res.end.bid) {
              continue
            }
            const points = takerPoints
            const delta = res.end.lastDeltas?.[res.end.bid.seat] ?? 0
            const key = Math.floor(points / 5) * 5
            const b = buckets.get(key) ?? { n: 0, total: 0, wins: 0 }
            b.n++
            b.total += delta
            b.wins += delta > 0 ? 1 : 0
            buckets.set(key, b)
          }
          const rows = [...buckets.entries()].sort((a, b) => a[0] - b[0])
            .map(([k, b]) => `${k}-${k + 4}: ${b.n} × ${(b.total / b.n).toFixed(0)} (${Math.round(100 * b.wins / b.n)}%)`)
          process.stdout.write(`\n${count}p ${level} ${contract}\n  ${rows.join('\n  ')}\n`)
        }
      }
    }
  }, 3_600_000)
})

describe('bot strategy audit', () => {
  it.runIf(deals > 0)('counts classic tarot mistakes per level', () => {
    const policies = loadPolicies()
    const byLabel = new Map(policies.map(p => [p.label, p]))
    const players = (process.env.BOT_AUDIT_PLAYERS ?? '4,5').split(',').map(Number) as PlayerCount[]
    for (const count of players) {
      // Same level at every seat: mistakes and contracts of that level alone.
      const stats = new Map(policies.map(p => [p.label, emptyStats()]))
      const started = Date.now()
      // BOT_AUDIT_DUELS=difficile/moyen,... only plays those duels.
      const onlyDuels = process.env.BOT_AUDIT_DUELS?.split(',').map(pair => pair.split('/') as [string, string])
      for (const policy of onlyDuels ? [] : policies) {
        for (let seed = 1; seed <= deals; seed++) {
          const seats = Array.from({ length: count }, () => policy)
          const res = playDeal(count, seed * 7907 + count, seats)
          if (res) {
            audit(res.end, res.plays, seats, stats)
          }
        }
      }
      process.stdout.write(`\n=== ${count} joueurs, ${deals} donnes par niveau (${Math.round((Date.now() - started) / 1000)} s) ===\n`)
      process.stdout.write(`${'niveau'.padEnd(16)}${'choix'.padStart(7)}${Object.values(FAULTS).map(f => f.slice(0, 14).padStart(16)).join('')}   prises  réussies  score preneur\n`)
      for (const [label, st] of stats) {
        const rate = (k: string) => `${(1000 * st.faults[k]! / Math.max(1, st.decisions)).toFixed(1)}‰`.padStart(16)
        const contracts = Object.entries(st.contracts).map(([c, r]) => `${c} ${r.wins}/${r.takes}`).join(', ')
        process.stdout.write(`${label.padEnd(16)}${String(st.decisions).padStart(7)}${Object.keys(FAULTS).map(rate).join('')}   ${String(st.takes).padStart(5)}  ${(100 * st.wins / Math.max(1, st.takes)).toFixed(0).padStart(6)}%  ${(st.takerScore / Math.max(1, st.takes)).toFixed(0).padStart(8)}   ${contracts}\n`)
      }

      // Head to head, duplicate: same deals, levels swapped between seats.
      const pairs: Array<[string, string]> = onlyDuels ?? [['difficile', 'moyen'], ['moyen', 'facile'], ['difficile', 'facile']]
      for (const [a, b] of pairs) {
        const pa = byLabel.get(a)!
        const pb = byLabel.get(b)!
        let totalA = 0
        let totalB = 0
        let seatsA = 0
        let seatsB = 0
        for (let seed = 1; seed <= deals; seed++) {
          for (const flip of [false, true]) {
            const seats = Array.from({ length: count }, (_, i) => ((i % 2 === 0) !== flip ? pa : pb))
            const res = playDeal(count, seed * 104729 + count, seats)
            if (!res) {
              continue
            }
            seats.forEach((p, s) => {
              const d = res.end.lastDeltas?.[s] ?? 0
              if (p === pa) {
                totalA += d
                seatsA++
              } else {
                totalB += d
                seatsB++
              }
            })
          }
        }
        process.stdout.write(`duel ${a} vs ${b}: ${(totalA / Math.max(1, seatsA)).toFixed(1)} vs ${(totalB / Math.max(1, seatsB)).toFixed(1)} points/siège/donne\n`)
      }
    }
  }, 3_600_000)
})
