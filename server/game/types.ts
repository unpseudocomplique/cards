import type { GameState } from '~~/shared/tarot'

export interface PeerHandle {
  send(data: unknown): void
}

export type Room = {
  /** Unique id of this table's match (statistics). */
  matchId: string
  state: GameState
  peers: Map<string, PeerHandle>
  botTimer: ReturnType<typeof setTimeout> | null
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>
  /** People whose seat a bot holds only until they come back (lost connection, tab in the background). */
  awayUsers?: Set<string>
  /** Whose turn it is and since when (a bot standing in for someone away waits on it). */
  turn?: { key: string, startedAt: number }
}
