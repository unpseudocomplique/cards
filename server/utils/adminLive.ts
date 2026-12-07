import { gameStore } from '../game/GameStore'
import { isBotUserId } from '../../shared/tarot/stats'

/** What the admin area shows of a table held in memory (never the hands). */
export type AdminLiveTable = ReturnType<typeof summarizeLiveTables>[number]

export function summarizeLiveTables() {
  return gameStore.listRooms().map(({ code, room }) => {
    const state = room.state
    const seats = state.seats.slice(0, state.playerCount).map(seat => ({
      seat: seat.seatId,
      userId: isBotUserId(seat.userId) ? null : seat.userId,
      name: seat.name,
      picture: seat.picture ?? null,
      isBot: isBotUserId(seat.userId),
      controlledBy: seat.controlledBy,
      connected: seat.connected,
      botLevel: seat.botLevel ?? null,
      empty: !seat.userId && !seat.name
    }))
    return {
      code,
      matchId: room.matchId,
      phase: state.phase,
      playerCount: state.playerCount,
      endMode: state.endMode,
      endValue: state.endValue,
      dealIndex: state.dealIndex,
      deckId: state.deckId,
      hostUserId: isBotUserId(state.hostUserId) ? null : state.hostUserId,
      contract: state.bid?.contract ?? null,
      takerSeat: state.bid?.seat ?? null,
      scores: state.scores.slice(0, state.playerCount).map(score => Math.round(score)),
      dealsPlayed: state.dealHistory?.length ?? 0,
      connectedPeople: room.peers.size,
      seats
    }
  }).sort((a, b) => b.connectedPeople - a.connectedPeople || a.code.localeCompare(b.code))
}
