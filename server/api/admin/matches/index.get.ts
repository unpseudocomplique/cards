import { and, desc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db, decks, tarotMatches, users } from '~~/server/utils/db'
import { requireAdmin } from '~~/server/utils/admin'
import { gameStore } from '~~/server/game/GameStore'

const querySchema = z.object({
  status: z.enum(['all', 'finished', 'unfinished']).default('all'),
  players: z.enum(['all', '3', '4', '5']).default('all'),
  tables: z.enum(['all', 'humans', 'bots']).default('all'),
  page: z.coerce.number().int().min(1).default(1)
})

const PAGE_SIZE = 40

/** Every match that reached a scored deal, newest first. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({ status: 400, message: 'Filtres invalides' })
  }
  const { status, players, tables, page } = parsed.data

  const conditions: SQL[] = []
  if (status === 'finished') {
    conditions.push(isNotNull(tarotMatches.finishedAt))
  } else if (status === 'unfinished') {
    conditions.push(isNull(tarotMatches.finishedAt))
  }
  if (players !== 'all') {
    conditions.push(eq(tarotMatches.playerCount, Number(players)))
  }
  if (tables !== 'all') {
    conditions.push(eq(tarotMatches.withBots, tables === 'bots'))
  }
  const where = conditions.length ? and(...conditions) : undefined

  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(tarotMatches)
    .where(where)

  const rows = await db
    .select({
      id: tarotMatches.id,
      code: tarotMatches.code,
      playerCount: tarotMatches.playerCount,
      endMode: tarotMatches.endMode,
      endValue: tarotMatches.endValue,
      withBots: tarotMatches.withBots,
      seats: tarotMatches.seats,
      dealCount: tarotMatches.dealCount,
      finalScores: tarotMatches.finalScores,
      startedAt: tarotMatches.startedAt,
      finishedAt: tarotMatches.finishedAt,
      hostUserId: tarotMatches.hostUserId,
      hostName: users.username,
      deckId: tarotMatches.deckId,
      deckTitle: decks.title
    })
    .from(tarotMatches)
    .leftJoin(users, eq(users.id, tarotMatches.hostUserId))
    .leftJoin(decks, eq(decks.id, tarotMatches.deckId))
    .where(where)
    .orderBy(desc(tarotMatches.startedAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)

  const liveMatchIds = new Set(gameStore.listRooms().map(({ room }) => room.matchId))

  return {
    total,
    page,
    pageSize: PAGE_SIZE,
    matches: rows.map(row => ({ ...row, live: liveMatchIds.has(row.id) }))
  }
})
