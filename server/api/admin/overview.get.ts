import { desc, isNull, sql } from 'drizzle-orm'
import { db, deckCards, decks, tarotDeals, tarotMatches, users } from '~~/server/utils/db'
import { requireAdmin } from '~~/server/utils/admin'
import { summarizeLiveTables } from '~~/server/utils/adminLive'

/** Admin home: totals, tables in memory, latest matches and sign-ups. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const weekAgo = new Date(Date.now() - 7 * 86_400_000)

  const userTotals = await db
    .select({
      total: sql<number>`count(*)::int`,
      newThisWeek: sql<number>`count(*) filter (where ${users.createdAt} >= ${weekAgo})::int`,
      activeThisWeek: sql<number>`count(*) filter (where ${users.lastLoginAt} >= ${weekAgo})::int`,
      google: sql<number>`count(*) filter (where ${users.providerUserId} is not null)::int`,
      disabled: sql<number>`count(*) filter (where not ${users.isActive})::int`
    })
    .from(users)

  const deckTotals = await db
    .select({
      total: sql<number>`count(*)::int`,
      ready: sql<number>`count(*) filter (where ${decks.status} = 'ready')::int`,
      generating: sql<number>`count(*) filter (where ${decks.status} in ('queued', 'generating'))::int`,
      failed: sql<number>`count(*) filter (where ${decks.status} = 'failed')::int`,
      shared: sql<number>`count(*) filter (where ${decks.shareToken} is not null)::int`
    })
    .from(decks)
    .where(isNull(decks.deletedAt))

  const cardTotals = await db
    .select({
      ready: sql<number>`count(*) filter (where ${deckCards.status} = 'ready')::int`,
      failed: sql<number>`count(*) filter (where ${deckCards.status} = 'failed')::int`
    })
    .from(deckCards)

  const matchTotals = await db
    .select({
      total: sql<number>`count(*)::int`,
      finished: sql<number>`count(*) filter (where ${tarotMatches.finishedAt} is not null)::int`,
      thisWeek: sql<number>`count(*) filter (where ${tarotMatches.startedAt} >= ${weekAgo})::int`,
      withBots: sql<number>`count(*) filter (where ${tarotMatches.withBots})::int`
    })
    .from(tarotMatches)

  const dealTotals = await db
    .select({
      total: sql<number>`count(*)::int`,
      thisWeek: sql<number>`count(*) filter (where ${tarotDeals.playedAt} >= ${weekAgo})::int`,
      won: sql<number>`count(*) filter (where ${tarotDeals.success})::int`
    })
    .from(tarotDeals)

  const contracts = await db
    .select({
      contract: tarotDeals.contract,
      count: sql<number>`count(*)::int`,
      won: sql<number>`count(*) filter (where ${tarotDeals.success})::int`
    })
    .from(tarotDeals)
    .groupBy(tarotDeals.contract)

  const recentMatches = await db
    .select({
      id: tarotMatches.id,
      code: tarotMatches.code,
      playerCount: tarotMatches.playerCount,
      withBots: tarotMatches.withBots,
      seats: tarotMatches.seats,
      dealCount: tarotMatches.dealCount,
      finalScores: tarotMatches.finalScores,
      startedAt: tarotMatches.startedAt,
      finishedAt: tarotMatches.finishedAt
    })
    .from(tarotMatches)
    .orderBy(desc(tarotMatches.startedAt))
    .limit(10)

  const recentUsers = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      picture: users.picture,
      provider: users.provider,
      createdAt: users.createdAt,
      lastLoginAt: users.lastLoginAt
    })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(8)

  return {
    // Aggregates without GROUP BY always return exactly one row.
    users: userTotals[0]!,
    decks: deckTotals[0]!,
    cards: cardTotals[0]!,
    matches: matchTotals[0]!,
    deals: dealTotals[0]!,
    contracts,
    live: summarizeLiveTables(),
    recentMatches,
    recentUsers
  }
})
