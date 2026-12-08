import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { editPersonCardFace, loadCardPerson } from '~~/server/utils/cardFaceGeneration'
import { requireOwnedDeck } from '~~/server/utils/deckAccess'
import { db, deckCards } from '~~/server/utils/db'
import { assertCanGenerate } from '~~/server/utils/generationAccess'
import { normalizeGenerationError } from '~~/server/utils/generationErrors'
import { usesClassicDesign } from '~~/shared/utils/classicCards'

const editSchema = z.object({
  instruction: z.string().trim().min(3).max(600),
  layer: z.enum(['character', 'scene']).default('character')
})

/**
 * Retouch one layer of a generated card from a short instruction, keeping the
 * rest of the image. On failure the card keeps its current face.
 */
export default defineEventHandler(async (event) => {
  const session = await requireUserSession(event) as { user: { email: string, id: string } }
  const deckId = getRouterParam(event, 'id')
  const cardId = getRouterParam(event, 'cardId')

  if (!deckId || !cardId) {
    throw createError({ status: 400, message: 'Carte manquante' })
  }

  const body = editSchema.safeParse(await readBody(event).catch(() => ({})))

  if (!body.success) {
    throw createError({ status: 400, message: 'Décrivez la retouche en quelques mots (600 caractères au plus).' })
  }

  const deck = await requireOwnedDeck(deckId, session.user.id)
  const [card] = await db
    .select()
    .from(deckCards)
    .where(and(
      eq(deckCards.id, cardId),
      eq(deckCards.deckId, deck.id),
      eq(deckCards.userId, session.user.id)
    ))
    .limit(1)

  if (!card) {
    throw createError({ status: 404, message: 'Carte introuvable' })
  }

  if (usesClassicDesign(card.metadata.role, deck.settings)) {
    throw createError({ status: 400, message: 'Les cartes classiques ne sont pas illustrées : rien à retoucher.' })
  }

  if (card.status !== 'ready' || !card.rawImageUrl || !card.metadata.foregroundImageUrl) {
    throw createError({ status: 400, message: 'Générez d’abord la carte, puis retouchez-la.' })
  }

  assertCanGenerate(session.user)

  const person = card.sourcePersonId
    ? await loadCardPerson(deck.id, card.sourcePersonId).catch(() => null)
    : null

  try {
    const face = await editPersonCardFace({
      deckId: deck.id,
      cardId: card.id,
      settings: deck.settings,
      metadata: card.metadata,
      person,
      storagePrefix: `users/${session.user.id}/decks/${deck.id}/cards/${card.id}`,
      layer: body.data.layer,
      instruction: body.data.instruction,
      sceneUrl: card.rawImageUrl,
      foregroundUrl: card.metadata.foregroundImageUrl
    })

    const [updatedCard] = await db
      .update(deckCards)
      .set({
        status: 'ready',
        rawImageKey: face.rawImageKey,
        rawImageUrl: face.rawImageUrl,
        finalImageKey: face.finalImageKey,
        finalImageUrl: face.finalImageUrl,
        metadata: { ...card.metadata, format: face.format, layoutVersion: face.layoutVersion, foregroundImageUrl: face.foregroundImageUrl },
        errorMessage: null,
        updatedAt: new Date()
      })
      .where(eq(deckCards.id, card.id))
      .returning()

    return updatedCard
  } catch (error) {
    const normalized = normalizeGenerationError(error)

    console.error('[card.edit] failed', {
      deckId: deck.id,
      cardId: card.id,
      layer: body.data.layer,
      code: normalized.code,
      message: normalized.message,
      cause: normalized.cause
    })

    throw createError({
      status: normalized.status,
      message: normalized.message,
      data: { code: normalized.code, cardId: card.id }
    })
  }
})
