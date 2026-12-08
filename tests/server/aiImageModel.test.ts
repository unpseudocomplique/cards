import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runtimeConfig = { aiImageModel: '' }
const fetchMock = vi.fn()

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4E, 0x47, 1, 2, 3])

function imageResponse(mimeType = 'image/png') {
  return new Response(JSON.stringify({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType, data: PNG_BYTES.toString('base64') } }] } }]
  }), { status: 200 })
}

function errorResponse(code: number, message: string, status = 'NOT_FOUND') {
  return new Response(JSON.stringify({ error: { code, message, status } }), { status: code })
}

function sentBody(call = 0) {
  return JSON.parse(fetchMock.mock.calls[call]![1].body)
}

function sentModel(call = 0) {
  return String(fetchMock.mock.calls[call]![0]).match(/models\/([^:]+):/)![1]
}

describe('card image model', () => {
  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test-key')
    fetchMock.mockReset()
    runtimeConfig.aiImageModel = ''
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('uses Nano Banana 3 by default, then the older models as fallbacks', async () => {
    const { getAiImageModelIds } = await import('../../server/utils/ai')
    expect(getAiImageModelIds()).toEqual(['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-image'])
  })

  it('follows NUXT_AI_IMAGE_MODEL without duplicating a fallback', async () => {
    runtimeConfig.aiImageModel = 'gemini-3.1-flash-image'
    const { getAiImageModelIds } = await import('../../server/utils/ai')
    expect(getAiImageModelIds()).toEqual(['gemini-3.1-flash-image', 'gemini-nano-banana-2.1'])
  })

  it('knows which models cut out natively', async () => {
    const { describeAiImageModel } = await import('../../server/utils/ai')
    expect(describeAiImageModel('gemini-nano-banana-3')).toMatchObject({ transparentBackground: true, maxCharacterImages: 4 })
    expect(describeAiImageModel('gemini-nano-banana-2.1').transparentBackground).toBe(false)
    expect(describeAiImageModel('gemini-3.1-flash-image').transparentBackground).toBe(false)
  })

  it('recognises an unknown model error', async () => {
    const { isModelUnavailableError } = await import('../../server/utils/ai')
    expect(isModelUnavailableError(Object.assign(new Error('Not Found'), { statusCode: 404 }))).toBe(true)
    expect(isModelUnavailableError(new Error('models/gemini-nano-banana-3 is not found for API version v1beta'))).toBe(true)
    expect(isModelUnavailableError(Object.assign(new Error('Resource exhausted'), { statusCode: 429 }))).toBe(false)
    expect(isModelUnavailableError(new Error('The response was blocked due to safety'))).toBe(false)
  })

  it('asks for a transparent PNG and attaches the images after the prompt', async () => {
    const { generateCardImage } = await import('../../server/utils/ai')
    fetchMock.mockResolvedValueOnce(imageResponse())

    const result = await generateCardImage({
      prompt: 'character',
      images: [Buffer.from([0xFF, 0xD8, 0xFF]), PNG_BYTES],
      aspectRatio: '2:3',
      background: 'transparent'
    })
    const body = sentBody()

    expect(result.image?.mediaType).toBe('image/png')
    expect(result.modelId).toBe('gemini-nano-banana-3')
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '2:3', background: 'TRANSPARENT' })
    expect(body.contents[0].parts[0]).toEqual({ text: 'character' })
    expect(body.contents[0].parts.slice(1).map((part: { inlineData: { mimeType: string } }) => part.inlineData.mimeType))
      .toEqual(['image/jpeg', 'image/png'])
    expect(fetchMock.mock.calls[0]![1].headers['x-goog-api-key']).toBe('test-key')
  })

  it('never sends the transparent option to a model without it', async () => {
    runtimeConfig.aiImageModel = 'gemini-nano-banana-2.1'
    const { generateCardImage } = await import('../../server/utils/ai')
    fetchMock.mockResolvedValueOnce(imageResponse())

    await generateCardImage({ prompt: 'character', aspectRatio: '2:3', background: 'transparent' })

    expect(sentBody().generationConfig.imageConfig).toEqual({ aspectRatio: '2:3' })
  })

  it('falls back to the next model, rebuilding the request for it', async () => {
    const { generateCardImage } = await import('../../server/utils/ai')
    fetchMock
      .mockResolvedValueOnce(errorResponse(404, 'models/gemini-nano-banana-3 is not found'))
      .mockResolvedValueOnce(imageResponse('image/jpeg'))

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await generateCardImage(model => ({
      prompt: model.transparentBackground ? 'transparent' : 'chroma'
    }))
    warn.mockRestore()

    expect(result.modelId).toBe('gemini-nano-banana-2.1')
    expect([sentModel(0), sentModel(1)]).toEqual(['gemini-nano-banana-3', 'gemini-nano-banana-2.1'])
    expect(sentBody(1).contents[0].parts[0].text).toBe('chroma')
  })

  it('does not hide other errors behind the fallback', async () => {
    const { generateCardImage } = await import('../../server/utils/ai')
    fetchMock.mockResolvedValueOnce(errorResponse(429, 'Resource exhausted', 'RESOURCE_EXHAUSTED'))

    await expect(generateCardImage({ prompt: 'test' })).rejects.toThrow('RESOURCE_EXHAUSTED: Resource exhausted')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns no image (with the reason) when the model only answers text', async () => {
    const { generateCardImage } = await import('../../server/utils/ai')
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      candidates: [{ finishReason: 'IMAGE_SAFETY', content: { parts: [{ text: 'I cannot draw this.' }] } }]
    }), { status: 200 }))

    const result = await generateCardImage({ prompt: 'test' })

    expect(result.image).toBeNull()
    expect(result.finishReason).toBe('IMAGE_SAFETY')
    expect(result.text).toBe('I cannot draw this.')
  })
})
