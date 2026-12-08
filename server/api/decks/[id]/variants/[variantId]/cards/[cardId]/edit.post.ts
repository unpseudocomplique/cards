import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { editPersonCardFace, loadCardPerson } from '~~/server/utils/cardFaceGeneration'
import { requireOwnedDeck } from '~~/server/utils/deckAccess'
import { findVariantCard, requireDeckCard, requireOwnedVariant, serializeVariantCard } from '~~/server/utils/deckVariants'
import { db, deckVariantCards } from '~~/server/utils/db'
import { assertCanGenerate } from '~~/server/utils/generationAccess'
import { normalizeGenerationError } from '~~/server/utils/generationErrors'
import { usesClassicDesign } from '~~/shared/utils/classicCards'

const editSchema = z.object({
  instruction: z.string().trim().min(3).max(600),
  layer: z.enum(['character', 'scene']).default('character')
})

/**
 * Retouch a card inside a variant. Starts from the variant's own face, or from
 * the deck card when the variant still shows it (the retouch then becomes the
 * variant's version of the card; the deck card is left untouched).
 */
export default defineEventHandler(async (event) => {
  const session = await requireUserSession(event) as { user: { email: string, id: string } }
  const deckId = getRouterParam(event, 'id')
  const variantId = getRouterParam(event, 'variantId')
  const cardId = getRouterParam(event, 'cardId')

  if (!deckId || !variantId || !cardId) {
    throw createError({ status: 400, message: 'Carte manquante' })
  }

  const body = editSchema.safeParse(await readBody(event).catch(() => ({})))

  if (!body.success) {
    throw createError({ status: 400, message: 'Décrivez la retouche en quelques mots (600 caractères au plus).' })
  }

  const deck = await requireOwnedDeck(deckId, session.user.id)
  const variant = await requireOwnedVariant(deck.id, variantId, session.user.id)
  const baseCard = await requireDeckCard(deck.id, cardId, session.user.id)

  if (usesClassicDesign(baseCard.metadata.role, deck.settings)) {
    throw createError({ status: 400, message: 'Les cartes classiques ne sont pas illustrées : rien à retoucher.' })
  }

  const existing = await findVariantCard(variant.id, baseCard.id)
  const ownFace = existing?.status === 'ready' && existing.rawImageUrl && existing.metadata.foregroundImageUrl
    ? { sceneUrl: existing.rawImageUrl, foregroundUrl: existing.metadata.foregroundImageUrl }
    : null
  // The deck face is a valid start only if the variant shows the same person on it.
  const deckFaceUsable = baseCard.status === 'ready'
    && baseCard.rawImageUrl
    && baseCard.metadata.foregroundImageUrl
    && (!existing || existing.sourcePersonId === baseCard.sourcePersonId)
  const source = ownFace ?? (deckFaceUsable
    ? { sceneUrl: baseCard.rawImageUrl!, foregroundUrl: baseCard.metadata.foregroundImageUrl! }
    : null)

  if (!source) {
    throw createError({ status: 400, message: 'Générez d’abord la carte dans cette variante, puis retouchez-la.' })
  }

  assertCanGenerate(session.user)

  const personId = existing ? existing.sourcePersonId : baseCard.sourcePersonId
  const person = personId ? await loadCardPerson(deck.id, personId).catch(() => null) : null

  try {
    const face = await editPersonCardFace({
      deckId: deck.id,
      cardId: baseCard.id,
      settings: deck.settings,
      metadata: baseCard.metadata,
      person,
      storagePrefix: `users/${session.user.id}/decks/${deck.id}/variants/${variant.id}/cards/${baseCard.id}`,
      layer: body.data.layer,
      instruction: body.data.instruction,
      ...source
    })
    const faceColumns = {
      status: 'ready' as const,
      rawImageKey: face.rawImageKey,
      rawImageUrl: face.rawImageUrl,
      finalImageKey: face.finalImageKey,
      finalImageUrl: face.finalImageUrl,
      metadata: { format: face.format, layoutVersion: face.layoutVersion, foregroundImageUrl: face.foregroundImageUrl },
      errorMessage: null,
      updatedAt: new Date()
    }

    if (existing) {
      const [updated] = await db
        .update(deckVariantCards)
        .set(faceColumns)
        .where(eq(deckVariantCards.id, existing.id))
        .returning()
      return serializeVariantCard(updated!)
    }

    // First change of this card in the variant: it becomes an override with
    // the deck card's person and prompt.
    const [created] = await db
      .insert(deckVariantCards)
      .values({
        variantId: variant.id,
        deckId: deck.id,
        baseCardId: baseCard.id,
        userId: session.user.id,
        sourcePersonId: baseCard.sourcePersonId,
        sourcePhotoId: baseCard.sourcePhotoId,
        prompt: null,
        ...faceColumns
      })
      .returning()

    return serializeVariantCard(created!)
  } catch (error) {
    const normalized = normalizeGenerationError(error)

    console.error('[variant-card.edit] failed', {
      deckId: deck.id,
      variantId: variant.id,
      cardId: baseCard.id,
      layer: body.data.layer,
      code: normalized.code,
      message: normalized.message,
      cause: normalized.cause
    })

    throw createError({
      status: normalized.status,
      message: normalized.message,
      data: { code: normalized.code, cardId: baseCard.id }
    })
  }
})
