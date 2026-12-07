import { asc, eq } from 'drizzle-orm'
import { db, decks, tarotDeals, tarotMatches, users } from '~~/server/utils/db'
import { requireAdmin } from '~~/server/utils/admin'
import { summarizeLiveTables } from '~~/server/utils/adminLive'

/** One match, deal by deal, with each seat's full record. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''

  const [match] = await db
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
      deckTitle: decks.title,
      deckOwnerId: decks.userId
    })
    .from(tarotMatches)
    .leftJoin(users, eq(users.id, tarotMatches.hostUserId))
    .leftJoin(decks, eq(decks.id, tarotMatches.deckId))
    .where(eq(tarotMatches.id, id))
    .limit(1)
  if (!match) {
    throw createError({ status: 404, message: 'Partie introuvable' })
  }

  const deals = await db
    .select({
      id: tarotDeals.id,
      dealIndex: tarotDeals.dealIndex,
      contract: tarotDeals.contract,
      success: tarotDeals.success,
      record: tarotDeals.record,
      playedAt: tarotDeals.playedAt
    })
    .from(tarotDeals)
    .where(eq(tarotDeals.matchId, id))
    .orderBy(asc(tarotDeals.dealIndex))

  const live = summarizeLiveTables().find(table => table.matchId === id) ?? null

  return { match, deals, live }
})
