import { describe, expect, it } from 'vitest'
import { apply } from '../../shared/tarot/apply'
import { createBidState, expectedSeat } from '../../shared/tarot/bid'
import { createEmptyGame } from '../../shared/tarot/createGame'
import { toPrivateView, toPublicView } from '../../shared/tarot/publicView'
import type { CardId, GameState } from '../../shared/tarot/types'

const c = (id: string) => id as CardId

const HOST = 'user:host'

function addBots(state: GameState, count: number): GameState {
  let current = state
  for (let i = 0; i < count; i++) {
    const result = apply(current, { type: 'addBot' }, { userId: HOST })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return current
    }
    current = result.state
  }
  return current
}

function actorForSeat(state: GameState, seat: number) {
  const userId = state.seats[seat]?.userId
  if (!userId) {
    throw new Error(`Seat ${seat} has no user`)
  }
  return { userId, seat }
}

/** The cutter lifts half the pack; returns the dealt state. */
function cutPack(state: GameState, at = 39): GameState {
  const result = apply(state, { type: 'cut', at }, actorForSeat(state, state.currentSeat))
  if (!result.ok) {
    throw new Error(result.reason)
  }
  return result.state
}

describe('createEmptyGame + lobby flow', () => {
  it('4p addBot×3 then start enters Bidding with dealt hands', () => {
    let state = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })

    state = addBots(state, 3)

    const start = apply(state, { type: 'start' }, { userId: HOST })
    expect(start.ok).toBe(true)
    if (!start.ok) {
      return
    }

    // The pack is shuffled and put down for the dealer's left neighbour to cut.
    expect(start.state.phase).toBe('Cutting')
    expect(start.state.dealIndex).toBe(1)
    expect(start.state.deck).toHaveLength(78)
    expect(start.state.currentSeat).toBe(3)
    expect(start.state.hands.every(hand => hand.length === 0)).toBe(true)

    const dealt = cutPack(start.state)
    expect(dealt.phase).toBe('Bidding')
    expect(dealt.dealIndex).toBe(1)
    expect(dealt.deck).toBeUndefined()
    expect(dealt.hands.every(hand => hand.length === 18)).toBe(true)
    expect(dealt.chien).toHaveLength(6)
    expect(dealt.bidState).not.toBeNull()
    expect(dealt.currentSeat).toBe(expectedSeat(dealt.bidState!))
  })
})

describe('all-pass redeal', () => {
  it('returns to Bidding with a fresh deal when everyone passes', () => {
    let state = addBots(
      createEmptyGame({
        hostUserId: HOST,
        playerCount: 4,
        endMode: 'threshold',
        endValue: 1000,
        deckId: 'deck-test'
      }),
      3
    )

    const started = apply(state, { type: 'start' }, { userId: HOST })
    expect(started.ok).toBe(true)
    if (!started.ok) {
      return
    }
    state = cutPack(started.state)

    const beforeHands = state.hands.map(hand => [...hand])
    const beforeDealer = state.dealerSeat
    const beforeDealIndex = state.dealIndex

    for (let i = 0; i < 4; i++) {
      const seat = state.currentSeat
      const bid = apply(state, { type: 'bid', bid: 'passe' }, actorForSeat(state, seat))
      expect(bid.ok).toBe(true)
      if (!bid.ok) {
        return
      }
      state = bid.state
    }

    // The hands are put back together as they are and cut again.
    expect(state.phase).toBe('Cutting')
    expect(state.redealReason).toBe('all_pass')
    expect(state.deckSource).toBe('gathered')
    expect(state.dealerSeat).toBe((beforeDealer + 1) % 4)
    expect(state.dealIndex).toBe(beforeDealIndex)
    expect(state.deck).toHaveLength(78)
    expect(state.deck!.slice(0, 18)).toEqual([...beforeHands[1]!].reverse())

    state = cutPack(state)
    expect(state.phase).toBe('Bidding')
    expect(state.hands).not.toEqual(beforeHands)
    expect(state.bidState).not.toBeNull()
  })
})

describe('playCard legality', () => {
  function midTrickState(overrides: Partial<GameState> = {}): GameState {
    return {
      ...createEmptyGame({
        hostUserId: HOST,
        playerCount: 4,
        endMode: 'threshold',
        endValue: 1000,
        deckId: 'deck-test'
      }),
      phase: 'Trick',
      version: 1,
      dealerSeat: 0,
      currentSeat: 1,
      bid: { seat: 0, contract: 'garde_sans' },
      bidState: null,
      bidSpoken: [],
      chien: [],
      ecart: [],
      pilesAttack: [],
      pilesDefense: [],
      dealIndex: 1,
      rngCounter: 1,
      seats: [
        { seatId: 0, userId: 'user:0', name: 'P0', connected: true, controlledBy: 'human' },
        { seatId: 1, userId: 'user:1', name: 'P1', connected: true, controlledBy: 'human' },
        { seatId: 2, userId: 'user:2', name: 'P2', connected: true, controlledBy: 'human' },
        { seatId: 3, userId: 'user:3', name: 'P3', connected: true, controlledBy: 'human' }
      ],
      ...overrides
    }
  }

  it('accepts a legal follow and rejects an illegal card', () => {
    const legalCard = c('hearts-2')
    const illegalCard = c('clubs-5')

    const state = midTrickState({
      hands: [
        [c('hearts-k')],
        [legalCard, illegalCard, c('trump-10')],
        [c('diamonds-3'), c('diamonds-4')],
        [c('spades-8'), c('spades-9')]
      ],
      trick: [{ seat: 0, card: c('hearts-7') }]
    })

    const legal = apply(state, { type: 'playCard', card: legalCard }, actorForSeat(state, 1))
    expect(legal.ok).toBe(true)
    if (!legal.ok) {
      return
    }
    expect(legal.state.trick).toEqual([
      { seat: 0, card: c('hearts-7') },
      { seat: 1, card: legalCard }
    ])
    expect(legal.state.hands[1]).not.toContain(legalCard)

    const illegal = apply(state, { type: 'playCard', card: illegalCard }, actorForSeat(state, 1))
    expect(illegal.ok).toBe(false)
    if (illegal.ok) {
      return
    }
    expect(illegal.error).toBe('ILLEGAL_MOVE')
  })

  it('forces following suit when able', () => {
    const state = midTrickState({
      hands: [
        [c('hearts-k')],
        [c('hearts-2'), c('clubs-5')],
        [c('diamonds-3')],
        [c('spades-8')]
      ],
      trick: [{ seat: 0, card: c('hearts-7') }]
    })

    const illegal = apply(
      state,
      { type: 'playCard', card: c('clubs-5') },
      actorForSeat(state, 1)
    )
    expect(illegal.ok).toBe(false)
    if (illegal.ok) {
      return
    }
    expect(illegal.error).toBe('ILLEGAL_MOVE')
  })
})

describe('publicView secrecy', () => {
  it('does not expose every seat full hand in the public view', () => {
    const state: GameState = {
      ...createEmptyGame({
        hostUserId: HOST,
        playerCount: 4,
        endMode: 'threshold',
        endValue: 1000,
        deckId: 'deck-test'
      }),
      phase: 'Trick',
      version: 2,
      currentSeat: 1,
      hands: [
        [c('hearts-k'), c('trump-21'), c('excuse')],
        [c('hearts-2'), c('clubs-5')],
        [c('diamonds-3')],
        [c('spades-8')]
      ],
      bid: { seat: 0, contract: 'prise' },
      trick: [{ seat: 0, card: c('hearts-7') }],
      dealIndex: 1
    }

    const view = toPublicView(state)
    expect(view.handCounts).toEqual([3, 2, 1, 1])
    expect(view).not.toHaveProperty('hands')

    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain('"hearts-k"')
    expect(serialized).not.toContain('"trump-21"')
    expect(serialized).toContain('"hearts-7"')

    const privateView = toPrivateView(state, 0)
    expect(privateView.hand).toEqual(['trump-21', 'excuse', 'hearts-k'])
    expect(privateView.legalMoves.length).toBe(0)
  })

  it('exposes deckId in public view', () => {
    const state = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'deals',
      endValue: 1,
      deckId: 'deck-abc'
    })
    expect(toPublicView(state).deckId).toBe('deck-abc')
  })

  it('never reveals the dog in garde sans / garde contre', () => {
    const dog = [c('hearts-2'), c('spades-a'), c('diamonds-k'), c('clubs-3'), c('trump-4'), c('spades-j')]
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'deals',
      endValue: 1,
      deckId: 'deck-test'
    })
    for (const contract of ['garde_sans', 'garde_contre'] as const) {
      const ready: GameState = {
        ...base,
        phase: 'ReadyToPlay',
        bid: { seat: 0, contract },
        chien: dog,
        currentSeat: 1
      }
      expect(toPublicView(ready).chienRevealed).toBeNull()
    }
  })

  it('shows the prise / garde dog to everyone until the taker discards', () => {
    const dog = [c('hearts-2'), c('spades-a'), c('diamonds-k'), c('clubs-3'), c('trump-4'), c('spades-j')]
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'deals',
      endValue: 1,
      deckId: 'deck-test'
    })
    const ecarta: GameState = {
      ...base,
      phase: 'DogEcarta',
      bid: { seat: 0, contract: 'garde' },
      dogShown: dog,
      currentSeat: 0
    }
    expect(toPublicView(ecarta).chienRevealed).toEqual(dog)
    expect(toPublicView({ ...ecarta, phase: 'ReadyToPlay', dogShown: undefined }).chienRevealed).toBeNull()
  })

  it('keeps the called partner secret until the called king is played', () => {
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 5,
      endMode: 'deals',
      endValue: 1,
      deckId: 'deck-test'
    })
    const king = c('hearts-k')
    const playing: GameState = {
      ...base,
      phase: 'Trick',
      bid: { seat: 0, contract: 'garde' },
      calledKing: king,
      partnerSeat: 3,
      trick: [{ seat: 1, card: c('hearts-2') }]
    }
    expect(toPublicView(playing).partnerSeat).toBeUndefined()
    expect(toPrivateView(playing, 3).partnerSeat).toBeUndefined()
    expect(toPublicView({ ...playing, trick: [...playing.trick, { seat: 3, card: king }] }).partnerSeat).toBe(3)
    expect(toPublicView({ ...playing, trick: [], pilesDefense: [king] }).partnerSeat).toBe(3)
    expect(toPublicView({ ...playing, phase: 'Scoring', trick: [] }).partnerSeat).toBe(3)
  })

  it('offers no card to the leader until the taker calls a king (5 players, garde sans)', () => {
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 5,
      endMode: 'deals',
      endValue: 1,
      deckId: 'deck-test'
    })
    const hands = base.hands.map(() => [c('hearts-2'), c('spades-3'), c('trump-5')])
    const waiting: GameState = {
      ...base,
      phase: 'ReadyToPlay',
      bid: { seat: 2, contract: 'garde_sans' },
      hands,
      currentSeat: 1
    }
    expect(toPrivateView(waiting, 1).legalMoves).toEqual([])
    expect(toPrivateView({ ...waiting, calledKing: c('clubs-k') }, 1).legalMoves.length).toBeGreaterThan(0)
  })
})

describe('match end', () => {
  function lastTrickState(overrides: Partial<GameState> = {}): GameState {
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })

    return {
      ...base,
      phase: 'Trick',
      version: 1,
      dealerSeat: 0,
      currentSeat: 3,
      bid: { seat: 0, contract: 'garde_sans' },
      bidState: null,
      bidSpoken: [],
      chien: [],
      ecart: [],
      pilesAttack: [c('trump-21'), c('excuse')],
      pilesDefense: [c('hearts-k')],
      dealIndex: 1,
      rngCounter: 1,
      scores: [5000, 0, 0, 0],
      seats: base.seats.map((seat, index) => ({
        ...seat,
        userId: `user:${index}`,
        name: `P${index}`,
        connected: true
      })),
      hands: [[], [], [], [c('hearts-2')]],
      trick: [
        { seat: 0, card: c('hearts-3') },
        { seat: 1, card: c('hearts-4') },
        { seat: 2, card: c('hearts-5') }
      ],
      ...overrides
    }
  }

  it('enters Scoring then MatchOver when threshold is reached', () => {
    const state = lastTrickState()
    const result = apply(state, { type: 'playCard', card: c('hearts-2') }, actorForSeat(state, 3))
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.phase).toBe('Scoring')
    expect(result.state.matchShouldEnd).toBe(true)
    expect(result.events.some(event => event.type === 'dealScored')).toBe(true)

    const continued = apply(result.state, { type: 'continue' }, { userId: HOST })
    expect(continued.ok).toBe(true)
    if (!continued.ok) {
      return
    }
    expect(continued.state.phase).toBe('MatchOver')
    expect(continued.events.some(event => event.type === 'matchOver')).toBe(true)
  })

  it('enters MatchOver via continue when dealIndex reaches endValue in deals mode', () => {
    const state = lastTrickState({
      endMode: 'deals',
      endValue: 1,
      dealIndex: 1,
      scores: [0, 0, 0, 0]
    })
    const result = apply(state, { type: 'playCard', card: c('hearts-2') }, actorForSeat(state, 3))
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.phase).toBe('Scoring')
    expect(result.state.matchShouldEnd).toBe(true)

    const continued = apply(result.state, { type: 'continue' }, { userId: HOST })
    expect(continued.ok).toBe(true)
    if (!continued.ok) {
      return
    }
    expect(continued.state.phase).toBe('MatchOver')
  })

  it('stays on Scoring then deals again when neither end condition is reached', () => {
    const state = lastTrickState({
      endMode: 'threshold',
      endValue: 5000,
      dealIndex: 1,
      scores: [0, 0, 0, 0]
    })
    const result = apply(state, { type: 'playCard', card: c('hearts-2') }, actorForSeat(state, 3))
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.phase).toBe('Scoring')
    expect(result.state.matchShouldEnd).toBe(false)
    expect(result.state.lastDeltas).toBeDefined()

    const continued = apply(result.state, { type: 'continue' }, { userId: HOST })
    expect(continued.ok).toBe(true)
    if (!continued.ok) {
      return
    }
    expect(continued.state.phase).toBe('Cutting')
    expect(continued.state.deckSource).toBe('gathered')
    expect(continued.state.dealIndex).toBe(2)
    expect(continued.events.some(event => event.type === 'matchOver')).toBe(false)
  })
})

describe('bidState wiring smoke', () => {
  it('can construct mid-state bidding from createBidState', () => {
    const bidState = createBidState(4, 2)
    const base = createEmptyGame({
      hostUserId: HOST,
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })
    const state: GameState = {
      ...base,
      phase: 'Bidding',
      bidState,
      currentSeat: expectedSeat(bidState),
      dealIndex: 1,
      seats: base.seats.map((seat, index) =>
        index === 2
          ? { ...seat, userId: 'user:2', name: 'P2', connected: true }
          : seat
      )
    }

    const result = apply(state, { type: 'bid', bid: 'prise' }, actorForSeat(state, 2))
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.state.bidState?.spoken).toHaveLength(1)
  })
})
