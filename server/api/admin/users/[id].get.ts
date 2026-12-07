import { desc, eq, sql } from 'drizzle-orm'
import { db, decks, generationJobs, tarotDealPlayers, tarotMatches, tarotMatchPlayers, users } from '~~/server/utils/db'
import { requireAdmin } from '~~/server/utils/admin'
import { summarizeLiveTables } from '~~/server/utils/adminLive'

/** One account: profile, decks, generation history, tarot record and matches. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''

  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      username: users.username,
      picture: users.picture,
      role: users.role,
      provider: users.provider,
      google: sql<boolean>`${users.providerUserId} is not null`,
      hasPassword: sql<boolean>`${users.passwordHash} is not null`,
      locale: users.locale,
      isActive: users.isActive,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      lastLoginAt: users.lastLoginAt,
      passwordUpdatedAt: users.passwordUpdatedAt,
      emailVerifiedAt: users.emailVerifiedAt
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1)
  if (!user) {
    throw createError({ status: 404, message: 'Joueur introuvable' })
  }

  const deckRows = await db
    .select({
      id: decks.id,
      title: decks.title,
      type: decks.type,
      status: decks.status,
      cardCount: decks.cardCount,
      readyCardCount: decks.readyCardCount,
      shared: sql<boolean>`${decks.shareToken} is not null`,
      copied: sql<boolean>`${decks.settings} ? 'copiedFrom'`,
      createdAt: decks.createdAt,
      updatedAt: decks.updatedAt,
      deletedAt: decks.deletedAt
    })
    .from(decks)
    .where(eq(decks.userId, id))
    .orderBy(desc(decks.createdAt))

  const generation = await db
    .select({
      jobs: sql<number>`count(*)::int`,
      failedJobs: sql<number>`count(*) filter (where ${generationJobs.status} = 'failed')::int`,
      cards: sql<number>`coalesce(sum(${generationJobs.completedCards}), 0)::int`,
      failedCards: sql<number>`coalesce(sum(${generationJobs.failedCards}), 0)::int`,
      lastAt: sql<Date | null>`max(${generationJobs.createdAt})`.mapWith(generationJobs.createdAt)
    })
    .from(generationJobs)
    .where(eq(generationJobs.userId, id))

  const tarot = await db
    .select({
      deals: sql<number>`count(*)::int`,
      takes: sql<number>`count(*) filter (where ${tarotDealPlayers.role} = 'taker')::int`,
      takesWon: sql<number>`count(*) filter (where ${tarotDealPlayers.role} = 'taker' and ${tarotDealPlayers.won})::int`,
      partner: sql<number>`count(*) filter (where ${tarotDealPlayers.role} = 'partner')::int`,
      defended: sql<number>`count(*) filter (where ${tarotDealPlayers.role} = 'defender')::int`,
      defendedWon: sql<number>`count(*) filter (where ${tarotDealPlayers.role} = 'defender' and ${tarotDealPlayers.won})::int`,
      won: sql<number>`count(*) filter (where ${tarotDealPlayers.won})::int`,
      totalDelta: sql<number>`coalesce(sum(${tarotDealPlayers.delta}), 0)::int`,
      firstAt: sql<Date | null>`min(${tarotDealPlayers.playedAt})`.mapWith(tarotDealPlayers.playedAt),
      lastAt: sql<Date | null>`max(${tarotDealPlayers.playedAt})`.mapWith(tarotDealPlayers.playedAt)
    })
    .from(tarotDealPlayers)
    .where(eq(tarotDealPlayers.userId, id))

  const bids = await db
    .select({ bid: tarotDealPlayers.bid, count: sql<number>`count(*)::int` })
    .from(tarotDealPlayers)
    .where(eq(tarotDealPlayers.userId, id))
    .groupBy(tarotDealPlayers.bid)

  const places = await db
    .select({
      matchesFinished: sql<number>`count(*)::int`,
      matchesWon: sql<number>`count(*) filter (where ${tarotMatchPlayers.rank} = 1)::int`,
      averageRank: sql<number | null>`round(avg(${tarotMatchPlayers.rank})::numeric, 2)::float`
    })
    .from(tarotMatchPlayers)
    .where(eq(tarotMatchPlayers.userId, id))

  // Matches this person sat at: dealt at least one scored deal, or hosted.
  // Drizzle writes columns unqualified inside sql``: name the outer row explicitly.
  const outerMatchId = sql.raw('"tarot_matches"."id"')
  const matchRows = await db
    .select({
      id: tarotMatches.id,
      code: tarotMatches.code,
      playerCount: tarotMatches.playerCount,
      withBots: tarotMatches.withBots,
      seats: tarotMatches.seats,
      dealCount: tarotMatches.dealCount,
      finalScores: tarotMatches.finalScores,
      startedAt: tarotMatches.startedAt,
      finishedAt: tarotMatches.finishedAt,
      hosted: sql<boolean>`${tarotMatches.hostUserId} = ${id}`,
      delta: sql<number>`(select coalesce(sum(${tarotDealPlayers.delta}), 0) from ${tarotDealPlayers} where ${tarotDealPlayers.matchId} = ${outerMatchId} and ${tarotDealPlayers.userId} = ${id})::int`,
      rank: sql<number | null>`(select ${tarotMatchPlayers.rank} from ${tarotMatchPlayers} where ${tarotMatchPlayers.matchId} = ${outerMatchId} and ${tarotMatchPlayers.userId} = ${id})`
    })
    .from(tarotMatches)
    .where(sql`${tarotMatches.hostUserId} = ${id} or exists (select 1 from ${tarotDealPlayers} where ${tarotDealPlayers.matchId} = ${outerMatchId} and ${tarotDealPlayers.userId} = ${id})`)
    .orderBy(desc(tarotMatches.startedAt))
    .limit(200)

  const live = summarizeLiveTables().filter(table =>
    table.hostUserId === id || table.seats.some(seat => seat.userId === id)
  )

  return {
    user,
    decks: deckRows,
    // Aggregates without GROUP BY always return exactly one row.
    generation: generation[0]!,
    tarot: { ...tarot[0]!, ...places[0]!, bids },
    matches: matchRows,
    live
  }
})
