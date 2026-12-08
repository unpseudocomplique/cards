import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import { describeAiImageModel, detectImageMediaType, generateCardImage, getAiImageModelIds, type AiImageModel, type CardImageInput } from '~~/server/utils/ai'
import {
  buildCardEditPrompt,
  buildCardForegroundPrompt,
  buildCardScenePrompt,
  buildPersonStyleReferencePrompt,
  type CardEditLayer,
  type ForegroundBackground
} from '~~/server/utils/cardPromptBuilder'
import { hasTransparentBackground, renderCardImage } from '~~/server/utils/cardRenderer'
import { MAX_PERSON_REFERENCE_PHOTOS } from '~~/server/utils/deckPersons'
import { db, deckPersons, deckPhotos, type DeckCardMetadata, type DeckStyleSettings } from '~~/server/utils/db'
import { deleteFile, generateFileKey, uploadFile } from '~~/server/utils/s3'
import { resolveDeckCardFormat, type CardFormatId } from '~~/shared/utils/printSpec'

function mediaTypeToExtension(mediaType?: string) {
  const extensions: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  }

  return extensions[mediaType || ''] || 'png'
}

async function readPhotoBuffer(url: string) {
  if (url.startsWith('/')) {
    return readFile(join(process.cwd(), 'public', url.replace(/^\/+/, '')))
  }

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error('Photo source inaccessible')
  }

  return Buffer.from(await response.arrayBuffer())
}

/**
 * Reference photos and prompt layer of the person on a card. Throws a 400
 * when the person has no photo, before anything is marked as generating.
 */
export async function loadCardPerson(deckId: string, personId: string) {
  const referencePhotos = await db
    .select()
    .from(deckPhotos)
    .where(and(
      eq(deckPhotos.personId, personId),
      eq(deckPhotos.deckId, deckId)
    ))
    .orderBy(asc(deckPhotos.createdAt))
    .limit(MAX_PERSON_REFERENCE_PHOTOS)

  if (!referencePhotos.length) {
    throw createError({ status: 400, message: 'Cette personne n\'a aucune photo de référence' })
  }

  const [person] = await db
    .select({
      id: deckPersons.id,
      userId: deckPersons.userId,
      label: deckPersons.label,
      prompt: deckPersons.prompt,
      styleReferenceKey: deckPersons.styleReferenceKey,
      styleReferenceUrl: deckPersons.styleReferenceUrl,
      styleReferenceHash: deckPersons.styleReferenceHash
    })
    .from(deckPersons)
    .where(and(eq(deckPersons.id, personId), eq(deckPersons.deckId, deckId)))
    .limit(1)

  return { referencePhotos, person }
}

type CardPerson = Awaited<ReturnType<typeof loadCardPerson>>

export type GeneratedCardFace = {
  rawImageKey: string
  rawImageUrl: string
  finalImageKey: string
  finalImageUrl: string
  format: CardFormatId
  /** Layout version the face was drawn with. */
  layoutVersion: number
  foregroundImageUrl: string
}

type GeneratedImage = { uint8Array: Uint8Array, mediaType: string }

const MAX_ATTEMPTS = 3

/**
 * Up to three attempts. `build` sees the attempt number, so a later attempt
 * can ask for something safer (e.g. chroma green after a failed cutout);
 * `accept` rejects an image that came back but is unusable.
 */
async function generateWithRetry(
  context: { deckId: string, cardId: string, label: string },
  build: (model: AiImageModel, attempt: number) => CardImageInput,
  accept?: (image: GeneratedImage) => Promise<boolean>
): Promise<GeneratedImage> {
  let lastError: unknown

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const result = await generateCardImage(model => build(model, attempt))

      if (!result.image?.uint8Array?.byteLength) {
        lastError = new Error(`Aucune image générée (${context.label}, tentative ${attempt}/${MAX_ATTEMPTS})${result.text ? ` : ${result.text}` : ''}`)
        console.warn('[card.generate] empty image', { ...context, attempt, finishReason: result.finishReason })
        continue
      }

      if (accept && !(await accept(result.image))) {
        lastError = new Error(`Aucune image générée exploitable (${context.label}, tentative ${attempt}/${MAX_ATTEMPTS})`)
        console.warn('[card.generate] image rejected', { ...context, attempt, model: result.modelId })
        continue
      }

      return result.image
    } catch (error) {
      lastError = error
      console.warn('[card.generate] attempt failed', {
        ...context,
        attempt,
        message: error instanceof Error ? error.message : String(error)
      })
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Génération impossible (${context.label})`)
}

/**
 * Transparent cutout when the model supports it, except on the last attempt
 * after a cutout came back unusable: chroma green always works.
 */
function foregroundBackgroundFor(model: AiImageModel, attempt: number): ForegroundBackground {
  return model.transparentBackground && attempt < MAX_ATTEMPTS ? 'transparent' : 'chroma'
}

/** A transparent request must really come back transparent, or the figure would hide the scene. */
async function acceptForeground(image: GeneratedImage, requested: ForegroundBackground) {
  return requested !== 'transparent' || hasTransparentBackground(Buffer.from(image.uint8Array))
}

/* ------------------------------------------------------------------ */
/* Person style reference                                              */
/* ------------------------------------------------------------------ */

const STYLE_REFERENCE_VERSION = 1
const styleReferencesInFlight = new Map<string, Promise<Buffer | null>>()

/** Changes whenever the photos, the deck style or the image model change. */
export function getStyleReferenceHash(settings: DeckStyleSettings, photoIds: string[], modelId: string) {
  return createHash('sha256')
    .update(JSON.stringify({
      v: STYLE_REFERENCE_VERSION,
      model: modelId,
      photos: [...photoIds].sort(),
      visualStyle: settings.visualStyle?.trim() ?? '',
      theme: settings.colorTheme ?? null
    }))
    .digest('hex')
    .slice(0, 32)
}

/**
 * The person drawn once in the deck style, reused by every card of that
 * person (character consistency). Generated on first use and whenever the
 * photos or the deck style change. Never blocks a card: null on failure.
 */
async function getPersonStyleReference(options: {
  deckId: string
  cardId: string
  settings: DeckStyleSettings
  person: CardPerson
  photos: Buffer[]
}): Promise<Buffer | null> {
  const { person: personRow, referencePhotos } = options.person

  if (!personRow) {
    return null
  }

  const primaryModel = describeAiImageModel(getAiImageModelIds()[0]!)
  const hash = getStyleReferenceHash(options.settings, referencePhotos.map(photo => photo.id), primaryModel.id)

  if (personRow.styleReferenceHash === hash && personRow.styleReferenceUrl) {
    try {
      return await readPhotoBuffer(personRow.styleReferenceUrl)
    } catch (error) {
      console.warn('[card.generate] style reference unreadable, drawing it again', {
        personId: personRow.id,
        message: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const lockKey = `${personRow.id}:${hash}`
  const pending = styleReferencesInFlight.get(lockKey)

  if (pending) {
    return pending
  }

  const task = (async () => {
    try {
      const image = await generateWithRetry(
        { deckId: options.deckId, cardId: options.cardId, label: 'portrait de référence' },
        (model, attempt) => ({
          prompt: buildPersonStyleReferencePrompt(options.settings, foregroundBackgroundFor(model, attempt)),
          images: options.photos.slice(0, model.maxCharacterImages),
          aspectRatio: '3:4',
          background: foregroundBackgroundFor(model, attempt) === 'transparent' ? 'transparent' : undefined
        })
      )
      const buffer = Buffer.from(image.uint8Array)
      const key = generateFileKey(
        `users/${personRow.userId}/decks/${options.deckId}/persons/${personRow.id}`,
        `style-reference.${mediaTypeToExtension(image.mediaType)}`
      )
      const url = await uploadFile(buffer, key, image.mediaType)

      await db
        .update(deckPersons)
        .set({ styleReferenceKey: key, styleReferenceUrl: url, styleReferenceHash: hash })
        .where(eq(deckPersons.id, personRow.id))

      if (personRow.styleReferenceKey && personRow.styleReferenceKey !== key) {
        await deleteFile(personRow.styleReferenceKey).catch(() => {})
      }

      return buffer
    } catch (error) {
      console.warn('[card.generate] style reference failed, card drawn from photos only', {
        personId: personRow.id,
        message: error instanceof Error ? error.message : String(error)
      })
      return null
    } finally {
      styleReferencesInFlight.delete(lockKey)
    }
  })()

  styleReferencesInFlight.set(lockKey, task)
  return task
}

/* ------------------------------------------------------------------ */
/* Faces                                                               */
/* ------------------------------------------------------------------ */

async function storeAndRenderFace(options: {
  settings: DeckStyleSettings
  metadata: DeckCardMetadata
  storagePrefix: string
  scene: GeneratedImage | { buffer: Buffer, mediaType: string }
  foreground: GeneratedImage | { buffer: Buffer, mediaType: string }
}): Promise<GeneratedCardFace> {
  const format = resolveDeckCardFormat(options.settings)
  const toBuffer = (image: GeneratedImage | { buffer: Buffer }) =>
    'buffer' in image ? image.buffer : Buffer.from(image.uint8Array)
  const rawBuffer = toBuffer(options.scene)
  const rawMediaType = options.scene.mediaType || 'image/png'
  const foregroundBuffer = toBuffer(options.foreground)
  const foregroundMediaType = options.foreground.mediaType || 'image/png'
  const prefix = options.storagePrefix
  const rawImageKey = generateFileKey(prefix, `scene.${mediaTypeToExtension(rawMediaType)}`)
  const rawImageUrl = await uploadFile(rawBuffer, rawImageKey, rawMediaType)
  // Character layer kept so the card can be recomposed (or retouched) later.
  const foregroundImageUrl = await uploadFile(
    foregroundBuffer,
    generateFileKey(prefix, `foreground.${mediaTypeToExtension(foregroundMediaType)}`),
    foregroundMediaType
  )
  const finalBuffer = await renderCardImage(rawBuffer, options.metadata, foregroundBuffer, {
    theme: options.settings.colorTheme,
    format: format.id
  }).catch((error) => {
    throw new Error(`Assemblage de la carte impossible: ${error instanceof Error ? error.message : 'erreur inconnue'}`)
  })
  const finalImageKey = generateFileKey(prefix, 'final.png')
  const finalImageUrl = await uploadFile(finalBuffer, finalImageKey, 'image/png')

  return {
    rawImageKey,
    rawImageUrl,
    finalImageKey,
    finalImageUrl,
    format: format.id,
    layoutVersion: format.layoutVersion,
    foregroundImageUrl
  }
}

/**
 * Generate an illustrated face with a person, composed into the deck frame and
 * stored under `storagePrefix`. Shared by the deck cards and the cards a
 * variant overrides.
 *
 * 1. Scene and the person's style reference, in parallel.
 * 2. Character from the photos + style reference, lit to match the scene,
 *    returned as a transparent cutout (chroma green on older models).
 */
export async function generatePersonCardFace(options: {
  deckId: string
  cardId: string
  settings: DeckStyleSettings
  metadata: DeckCardMetadata
  cardPrompt: string | null
  person: CardPerson
  storagePrefix: string
}): Promise<GeneratedCardFace> {
  const { deckId, cardId, settings, metadata } = options
  const photos = await Promise.all(
    options.person.referencePhotos.map(photo => readPhotoBuffer(photo.url))
  )
  const format = resolveDeckCardFormat(settings)
  // Layered prompt: deck → suit → card rank → person → this card (later wins).
  const promptOptions = { cardPrompt: options.cardPrompt, person: options.person.person }

  const [scene, styleReference] = await Promise.all([
    generateWithRetry(
      { deckId, cardId, label: 'décor' },
      () => ({
        prompt: buildCardScenePrompt(metadata, settings, promptOptions),
        aspectRatio: format.artAspectRatio
      })
    ),
    getPersonStyleReference({ deckId, cardId, settings, person: options.person, photos })
  ])

  const sceneBuffer = Buffer.from(scene.uint8Array)
  let currentBackground: ForegroundBackground = 'chroma'

  const foreground = await generateWithRetry(
    { deckId, cardId, label: 'personnage' },
    (model, attempt) => {
      const background = foregroundBackgroundFor(model, attempt)
      // Character references share the model's budget; the style portrait takes one slot.
      const photoBudget = Math.max(1, model.maxCharacterImages - (styleReference ? 1 : 0))
      const usedPhotos = photos.slice(0, photoBudget)
      // Scene as a lighting reference only with a real cutout: on chroma
      // green the model tends to paint the scene behind the figure.
      const withScene = background === 'transparent'

      currentBackground = background

      return {
        prompt: buildCardForegroundPrompt(metadata, settings, promptOptions, {
          background,
          references: { photoCount: usedPhotos.length, styleReference: Boolean(styleReference), scene: withScene }
        }),
        images: [
          ...usedPhotos,
          ...(styleReference ? [styleReference] : []),
          ...(withScene ? [sceneBuffer] : [])
        ],
        aspectRatio: format.artAspectRatio,
        background: background === 'transparent' ? 'transparent' : undefined
      }
    },
    image => acceptForeground(image, currentBackground)
  )

  return storeAndRenderFace({
    settings,
    metadata,
    storagePrefix: options.storagePrefix,
    scene,
    foreground
  })
}

/**
 * Retouch one layer of an existing face from a short instruction ("make him
 * smile", "night sky"), keeping everything else, then recompose the card.
 */
export async function editPersonCardFace(options: {
  deckId: string
  cardId: string
  settings: DeckStyleSettings
  metadata: DeckCardMetadata
  person: CardPerson | null
  storagePrefix: string
  layer: CardEditLayer
  instruction: string
  sceneUrl: string
  foregroundUrl: string
}): Promise<GeneratedCardFace> {
  const { deckId, cardId, settings, metadata, layer, instruction } = options
  const format = resolveDeckCardFormat(settings)
  const [sceneBuffer, foregroundBuffer] = await Promise.all([
    readPhotoBuffer(options.sceneUrl),
    readPhotoBuffer(options.foregroundUrl)
  ])

  if (layer === 'scene') {
    const scene = await generateWithRetry(
      { deckId, cardId, label: 'retouche du décor' },
      () => ({
        prompt: buildCardEditPrompt(metadata, settings, 'scene', instruction),
        images: [sceneBuffer],
        aspectRatio: format.artAspectRatio
      })
    )

    return storeAndRenderFace({
      settings,
      metadata,
      storagePrefix: options.storagePrefix,
      scene,
      foreground: { buffer: foregroundBuffer, mediaType: detectImageMediaType(foregroundBuffer) }
    })
  }

  const photos = options.person
    ? await Promise.all(options.person.referencePhotos.map(photo => readPhotoBuffer(photo.url)))
    : []
  let currentBackground: ForegroundBackground = 'chroma'

  const foreground = await generateWithRetry(
    { deckId, cardId, label: 'retouche du personnage' },
    (model, attempt) => {
      const background = foregroundBackgroundFor(model, attempt)
      const usedPhotos = photos.slice(0, Math.max(0, model.maxCharacterImages - 1))

      currentBackground = background

      return {
        prompt: buildCardEditPrompt(metadata, settings, 'character', instruction, {
          background,
          photoCount: usedPhotos.length
        }),
        images: [foregroundBuffer, ...usedPhotos],
        aspectRatio: format.artAspectRatio,
        background: background === 'transparent' ? 'transparent' : undefined
      }
    },
    image => acceptForeground(image, currentBackground)
  )

  return storeAndRenderFace({
    settings,
    metadata,
    storagePrefix: options.storagePrefix,
    scene: { buffer: sceneBuffer, mediaType: detectImageMediaType(sceneBuffer) },
    foreground
  })
}

/**
 * The character prompt exactly as the next generation will send it with the
 * configured model (cutout mode and attached images), for the prompt preview.
 */
export async function previewCharacterPrompt(options: {
  deckId: string
  personId: string | null
  metadata: DeckCardMetadata
  settings: DeckStyleSettings
  promptOptions: Parameters<typeof buildCardForegroundPrompt>[2]
}) {
  const model = describeAiImageModel(getAiImageModelIds()[0]!)
  const background = foregroundBackgroundFor(model, 1)
  const photos = options.personId
    ? await db
        .select({ id: deckPhotos.id })
        .from(deckPhotos)
        .where(and(eq(deckPhotos.personId, options.personId), eq(deckPhotos.deckId, options.deckId)))
        .limit(MAX_PERSON_REFERENCE_PHOTOS)
    : []
  const styleReference = photos.length > 0

  return buildCardForegroundPrompt(options.metadata, options.settings, options.promptOptions, {
    background,
    references: {
      photoCount: Math.min(photos.length, Math.max(1, model.maxCharacterImages - (styleReference ? 1 : 0))),
      styleReference,
      scene: background === 'transparent'
    }
  })
}
