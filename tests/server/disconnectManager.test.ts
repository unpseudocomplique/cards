import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onDisconnect, onHello } from '../../server/game/DisconnectManager'
import { gameStore } from '../../server/game/GameStore'

const HOST_ID = 'user-host-1'

describe('DisconnectManager', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    gameStore.resetForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    gameStore.resetForTests()
  })

  it('reclaims human control on hello without changing seat or userId', () => {
    const { code } = gameStore.createTable({
      hostUserId: HOST_ID,
      hostName: 'Alice',
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })

    onDisconnect(code, HOST_ID)

    let state = gameStore.get(code)!
    expect(state.seats[0]).toMatchObject({
      userId: HOST_ID,
      seatId: 0,
      connected: false,
      controlledBy: 'human'
    })

    vi.advanceTimersByTime(8_000)

    state = gameStore.get(code)!
    expect(state.seats[0]).toMatchObject({
      userId: HOST_ID,
      seatId: 0,
      connected: false,
      controlledBy: 'bot'
    })

    const hello = onHello(code, HOST_ID)
    expect(hello.ok).toBe(true)
    if (!hello.ok) {
      return
    }

    expect(hello.state.seats[0]).toMatchObject({
      userId: HOST_ID,
      seatId: 0,
      connected: true,
      controlledBy: 'human'
    })
    expect(gameStore.get(code)?.seats[0]).toEqual(hello.state.seats[0])
  })

  it('cancels bot takeover when user reconnects within grace period', () => {
    const { code } = gameStore.createTable({
      hostUserId: HOST_ID,
      hostName: 'Alice',
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })

    onDisconnect(code, HOST_ID)
    vi.advanceTimersByTime(4_000)

    const hello = onHello(code, HOST_ID)
    expect(hello.ok).toBe(true)

    vi.advanceTimersByTime(8_000)

    const state = gameStore.get(code)!
    expect(state.seats[0]).toMatchObject({
      userId: HOST_ID,
      connected: true,
      controlledBy: 'human'
    })
  })

  it('lets someone away come back: their bot waits 20 s into the turn before playing', () => {
    const { code } = gameStore.createTable({
      hostUserId: HOST_ID,
      hostName: 'Alice',
      playerCount: 4,
      endMode: 'threshold',
      endValue: 1000,
      deckId: 'deck-test'
    })
    for (let i = 0; i < 3; i++) {
      gameStore.applyIntent(code, { type: 'addBot' }, { userId: HOST_ID })
    }
    expect(gameStore.applyIntent(code, { type: 'start' }, { userId: HOST_ID }).ok).toBe(true)

    const myBidTurn = () => {
      const state = gameStore.get(code)!
      return state.phase === 'Bidding' && state.currentSeat === 0
    }
    for (let i = 0; i < 400 && !myBidTurn(); i++) {
      vi.advanceTimersByTime(500)
    }
    expect(myBidTurn()).toBe(true)
    const before = gameStore.get(code)!
    const stillMyTurn = () => {
      const state = gameStore.get(code)!
      return myBidTurn() && state.dealIndex === before.dealIndex && state.bidSpoken.length === before.bidSpoken.length
    }

    // Tab in the background: after the grace period a bot holds the seat...
    onDisconnect(code, HOST_ID)
    vi.advanceTimersByTime(8_000)
    expect(gameStore.get(code)!.seats[0]?.controlledBy).toBe('bot')
    // ...but does not bid at bot speed: the turn is still mine after 18 s.
    vi.advanceTimersByTime(10_000)
    expect(stillMyTurn()).toBe(true)
    vi.advanceTimersByTime(3_000)
    expect(stillMyTurn()).toBe(false)
  })
})
