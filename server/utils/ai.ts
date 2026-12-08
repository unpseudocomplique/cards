/**
 * Image model used for card faces (scene + character), card backs and person
 * style references. Nano Banana 3 by default; override with NUXT_AI_IMAGE_MODEL
 * without a code change (e.g. `gemini-3-pro-image` for Nano Banana Pro).
 *
 * Calls the Gemini REST API directly: the AI SDK drops the image options this
 * model adds (native transparent background), which the character layer needs.
 */
export const DEFAULT_AI_IMAGE_MODEL = 'gemini-nano-banana-3'

/**
 * Tried in order when the configured model is unknown to the API (renamed,
 * retired or not yet available on this key).
 */
export const FALLBACK_AI_IMAGE_MODELS = ['gemini-nano-banana-2.1', 'gemini-3.1-flash-image'] as const

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta'
const REQUEST_TIMEOUT_MS = 180_000

export function getAiImageModelIds() {
  const configured = String(useRuntimeConfig().aiImageModel || DEFAULT_AI_IMAGE_MODEL).trim()
  return [...new Set([configured, ...FALLBACK_AI_IMAGE_MODELS])]
}

export type AiImageModel = {
  id: string
  /** Returns RGBA PNGs on request (`imageConfig.background: transparent`). */
  transparentBackground: boolean
  /** Character reference images the model keeps consistent at once. */
  maxCharacterImages: number
}

/** Nano Banana 3 and later: native transparency, 4 character references. */
export function describeAiImageModel(id: string): AiImageModel {
  const match = /nano-banana-(\d+)/.exec(id)
  const generation = match ? Number(match[1]) : 0
  const modern = generation >= 3

  return {
    id,
    transparentBackground: modern,
    maxCharacterImages: modern ? 4 : 6
  }
}

/** The API rejected the model itself (404, unknown or unsupported model), not the request. */
export function isModelUnavailableError(error: unknown) {
  const status = (error as { statusCode?: number } | null)?.statusCode
  const message = error instanceof Error ? error.message : String(error ?? '')

  return status === 404
    || /models\/[\w.-]+ is not found|is not supported for generatecontent|unknown model|model not found/i.test(message)
}

export type CardImageInput = {
  prompt: string
  /** Attached after the prompt, in this order (the prompt refers to them by position). */
  images?: Array<Buffer | Uint8Array | { data: Buffer | Uint8Array, mediaType: string }>
  aspectRatio?: string
  /** Ask for an RGBA PNG with nothing behind the subject (only when the model supports it). */
  background?: 'transparent'
}

export type CardImageResult = {
  image: { uint8Array: Uint8Array, mediaType: string } | null
  modelId: string
  /** Text the model returned instead of / beside the image (refusals, notes). */
  text?: string
  finishReason?: string
}

/** Sniff the image type from its first bytes (uploads may be JPEG, PNG or WebP). */
export function detectImageMediaType(data: Uint8Array) {
  if (data[0] === 0x89 && data[1] === 0x50) {
    return 'image/png'
  }
  if (data[0] === 0xFF && data[1] === 0xD8) {
    return 'image/jpeg'
  }
  if (data[0] === 0x52 && data[1] === 0x49 && data[8] === 0x57 && data[9] === 0x45) {
    return 'image/webp'
  }
  return 'image/png'
}

function toInlinePart(image: NonNullable<CardImageInput['images']>[number]) {
  const data = 'mediaType' in image && 'data' in image ? image.data : image as Uint8Array
  const mediaType = 'mediaType' in image && 'data' in image ? image.mediaType : detectImageMediaType(data)

  return { inlineData: { mimeType: mediaType, data: Buffer.from(data).toString('base64') } }
}

type GeminiResponse = {
  candidates?: Array<{
    finishReason?: string
    content?: { parts?: Array<{ text?: string, thought?: boolean, inlineData?: { mimeType?: string, data?: string } }> }
  }>
  promptFeedback?: { blockReason?: string }
  error?: { code?: number, message?: string, status?: string }
}

function getApiKey() {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()

  if (!key) {
    throw new Error('Google API key missing (GOOGLE_GENERATIVE_AI_API_KEY)')
  }

  return key
}

/** One generateContent call returning the first image of the answer. */
export async function requestGeminiImage(model: AiImageModel, input: CardImageInput): Promise<CardImageResult> {
  const imageConfig: Record<string, string> = {}

  if (input.aspectRatio) {
    imageConfig.aspectRatio = input.aspectRatio
  }
  if (input.background === 'transparent' && model.transparentBackground) {
    imageConfig.background = 'TRANSPARENT'
  }

  const response = await fetch(`${GEMINI_API_BASE}/models/${model.id}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': getApiKey() },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [{ text: input.prompt }, ...(input.images ?? []).map(toInlinePart)]
      }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        ...(Object.keys(imageConfig).length ? { imageConfig } : {})
      }
    })
  })

  const payload = await response.json().catch(() => ({})) as GeminiResponse

  if (!response.ok || payload.error) {
    const message = payload.error?.message || `Gemini API error ${response.status}`
    throw Object.assign(new Error(`${payload.error?.status ? `${payload.error.status}: ` : ''}${message}`), {
      statusCode: payload.error?.code ?? response.status
    })
  }

  const candidate = payload.candidates?.[0]
  const parts = candidate?.content?.parts ?? []
  const imagePart = parts.find(part => !part.thought && part.inlineData?.data && part.inlineData.mimeType?.startsWith('image/'))
  const text = parts.filter(part => part.text && !part.thought).map(part => part.text).join('\n').trim()

  if (!imagePart?.inlineData?.data) {
    return {
      image: null,
      modelId: model.id,
      text: text || payload.promptFeedback?.blockReason,
      finishReason: candidate?.finishReason ?? payload.promptFeedback?.blockReason
    }
  }

  const bytes = new Uint8Array(Buffer.from(imagePart.inlineData.data, 'base64'))

  return {
    image: { uint8Array: bytes, mediaType: imagePart.inlineData.mimeType || detectImageMediaType(bytes) },
    modelId: model.id,
    text: text || undefined,
    finishReason: candidate?.finishReason
  }
}

/**
 * Generate with the configured model, falling back to the next model when the
 * configured one does not exist for this API key. The request may depend on
 * the model (e.g. transparent background vs chroma green), hence the builder.
 */
export async function generateCardImage(build: CardImageInput | ((model: AiImageModel) => CardImageInput)) {
  const ids = getAiImageModelIds()
  let lastError: unknown

  for (const [position, id] of ids.entries()) {
    const model = describeAiImageModel(id)
    const input = typeof build === 'function' ? build(model) : build

    try {
      return await requestGeminiImage(model, input)
    } catch (error) {
      lastError = error

      if (position === ids.length - 1 || !isModelUnavailableError(error)) {
        throw error
      }

      console.warn('[ai] image model unavailable, falling back', {
        model: id,
        fallback: ids[position + 1],
        message: error instanceof Error ? error.message : String(error)
      })
    }
  }

  throw lastError
}
