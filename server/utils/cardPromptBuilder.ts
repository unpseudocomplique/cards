import type { DeckStyleSettings } from '~~/server/database/schema'
import type { CardPromptRole, CardPromptSuit } from '~~/shared/utils/cardPromptPresets'
import { cardPromptRoleValues, cardPromptSuitValues, mergeRolePrompts, mergeSuitPrompts } from '~~/shared/utils/cardPromptPresets'
import { getCardTheme } from '~~/shared/utils/cardThemes'
import { getTarotArcana, getTarotArcanaPromptHint } from '~~/shared/utils/tarotArcana'

type PromptCard = {
  label: string
  promptHint: string
  rank?: string
  role?: string
  shortLabel?: string
  suit?: string
}

function isPromptRole(role?: string): role is CardPromptRole {
  return cardPromptRoleValues.includes(role as CardPromptRole)
}

function isPromptSuit(suit?: string): suit is CardPromptSuit {
  return cardPromptSuitValues.includes(suit as CardPromptSuit)
}

function joinParts(parts: Array<string | null | undefined>) {
  return parts.filter(Boolean).join(' ')
}

function buildStructuredPrompt(options: {
  subject: string
  context: Array<string | null | undefined>
  style: Array<string | null | undefined>
  constraints?: Array<string | null | undefined>
}) {
  return joinParts([
    options.subject,
    joinParts(options.context),
    `Style: ${joinParts(options.style)}.`,
    options.constraints?.length ? joinParts(options.constraints) : null
  ])
}

function getRoleContext(card: PromptCard, settings: DeckStyleSettings) {
  const role = isPromptRole(card.role) ? card.role : null

  if (!role) {
    return null
  }

  return mergeRolePrompts(settings.rolePrompts)[role]
}

function getSuitContext(card: PromptCard, settings: DeckStyleSettings) {
  const suit = isPromptSuit(card.suit) ? card.suit : null

  if (!suit) {
    return null
  }

  return mergeSuitPrompts(settings.suitPrompts)[suit]
}

/* ------------------------------------------------------------------ */
/* Prompt layers                                                        */
/* ------------------------------------------------------------------ */

export type PromptLayerLevel = 'deck' | 'suit' | 'role' | 'person' | 'card'

export type PromptLayer = {
  level: PromptLayerLevel
  /** French label shown in the app, e.g. "Couleur · Cœurs". */
  title: string
  text: string
}

export type PromptPerson = {
  label: string
  prompt?: string | null
}

export type CardPromptOptions = {
  /** Instruction written on this card only. */
  cardPrompt?: string | null
  /** Person drawn on the card, with their own instruction. */
  person?: PromptPerson | null
}

const suitTitles: Record<CardPromptSuit, string> = {
  hearts: 'Cœurs',
  diamonds: 'Carreaux',
  clubs: 'Trèfles',
  spades: 'Piques',
  trumps: 'Atouts'
}

const roleTitles: Record<CardPromptRole, string> = {
  king: 'Rois',
  queen: 'Dames',
  knight: 'Cavaliers',
  jack: 'Valets',
  trump: 'Atouts',
  excuse: 'Excuse',
  ace: 'As',
  number: 'Numérales'
}

/** English names used inside the prompt for each level. */
const levelPromptNames: Record<PromptLayerLevel, string> = {
  deck: 'Whole deck',
  suit: 'Suit',
  role: 'Card rank',
  person: 'Person',
  card: 'This card'
}

/**
 * Every instruction that applies to a card, from the most general to the most
 * specific: whole deck → suit → card rank → person → this card. Generation
 * applies them in that order and the later layer wins on any conflict, so a
 * card can bring back what the person's layer excludes (or the reverse).
 */
export function getCardPromptLayers(card: PromptCard, settings: DeckStyleSettings, options: CardPromptOptions = {}): PromptLayer[] {
  const suit = isPromptSuit(card.suit) ? card.suit : null
  const role = isPromptRole(card.role) ? card.role : null
  const person = options.person ?? null
  const layers: Array<PromptLayer | null> = [
    settings.visualStyle?.trim()
      ? { level: 'deck', title: 'Jeu entier', text: settings.visualStyle.trim() }
      : null,
    suit
      ? { level: 'suit', title: `Couleur · ${suitTitles[suit]}`, text: getSuitContext(card, settings) ?? '' }
      : null,
    role
      ? { level: 'role', title: `Type · ${roleTitles[role]}`, text: getRoleContext(card, settings) ?? '' }
      : null,
    person?.prompt?.trim()
      ? { level: 'person', title: `Personne · ${person.label}`, text: person.prompt.trim() }
      : null,
    options.cardPrompt?.trim()
      ? { level: 'card', title: `Carte · ${card.label}`, text: options.cardPrompt.trim() }
      : null
  ]

  return layers.filter((layer): layer is PromptLayer => Boolean(layer?.text))
}

function formatLayers(layers: PromptLayer[], card: PromptCard, person?: PromptPerson | null) {
  if (!layers.length) {
    return null
  }

  const detail = (layer: PromptLayer) => {
    if (layer.level === 'suit' || layer.level === 'role') {
      return ` (${layer.title.split(' · ')[1]})`
    }
    if (layer.level === 'person') {
      return person?.label ? ` (${person.label})` : ''
    }
    if (layer.level === 'card') {
      return ` (${card.label})`
    }
    return ''
  }

  return [
    'Layered instructions, from the most general to the most specific. Apply them in this order; when two layers disagree, the later, more specific layer wins.',
    ...layers.map((layer, index) => `${index + 1}. ${levelPromptNames[layer.level]}${detail(layer)}: ${layer.text}`)
  ].join('\n')
}

/** Suit accent expressed inside the deck palette (never a colour of its own). */
function getSuitAccent(card: PromptCard, settings: DeckStyleSettings) {
  const theme = getCardTheme(settings.colorTheme)

  if (card.suit === 'hearts' || card.suit === 'diamonds') {
    return `Suit accent: ${theme.warmAccent}, used sparingly within the deck palette.`
  }

  if (card.suit === 'clubs' || card.suit === 'spades') {
    return `Suit accent: ${theme.coolAccent}, used sparingly within the deck palette.`
  }

  return null
}

/**
 * Art direction shared by every image of the deck (scene, character, back).
 * Same palette + same light on each layer is what makes the deck read as one set.
 */
function getDeckArtDirection(settings: DeckStyleSettings) {
  const theme = getCardTheme(settings.colorTheme)

  const { colors } = theme

  return [
    `Deck colour theme: ${theme.palette}. Stay strictly inside this palette, no off-palette saturated colours.`,
    `Exact deck colours, to echo in costumes, props and decor accents: frame ${colors.frame}, ornament ${colors.hairline}, red ink ${colors.redInk}, dark ink ${colors.darkInk}, card stock ${colors.paper}.`,
    `Lighting: ${theme.lighting}.`
  ]
}

/** Always resolve Marseille arcana meaning from role/rank, even for older decks. */
function getArcanaContext(card: PromptCard) {
  const arcana = getTarotArcana(card.role, card.rank)

  if (!arcana) {
    return card.promptHint || null
  }

  const fromCatalog = getTarotArcanaPromptHint(arcana)

  // Prefer live arcana text; keep a custom promptHint only if it adds something else.
  if (card.promptHint && card.promptHint !== fromCatalog && !card.promptHint.includes(arcana.name)) {
    return joinParts([fromCatalog, card.promptHint])
  }

  return fromCatalog
}

function getCardDisplayName(card: PromptCard) {
  const arcana = getTarotArcana(card.role, card.rank)

  if (!arcana) {
    return card.label
  }

  if (arcana.key === 'excuse') {
    return `${arcana.name} (Excuse)`
  }

  return `${arcana.roman} ${arcana.name} (Atout ${arcana.number})`
}

function getExpressionDirection(card: PromptCard) {
  const arcana = getTarotArcana(card.role, card.rank)

  if (arcana) {
    return `Facial expression must strictly match ${arcana.name}: ${arcana.expression} Do not default to a friendly smile unless the arcana requires joy.`
  }

  return 'Flattering natural expression matching the card role.'
}

const sharedArtConstraints = [
  'No text, no letters, no numbers, no card index, no suit pips.',
  'No painted frame, no border, no ornamental edge, no white margin, no passe-partout: the card frame is added afterwards.',
  'Full-bleed image to the edges.',
  'NOT cartoon, NOT comic-book, NOT cel-shaded, NOT thick black outlines, NOT manga or clip-art style.'
]

const premiumIllustrationStyle = [
  'premium European playing-card / Marseille-tarot illustration',
  'painterly refined shading, soft natural edges, print-ready card art',
  'no cartoon outlines, no comic ink lines, no flat cel shading'
]

/** Text-to-image only: empty scenic backdrop for the card window. */
export function buildCardScenePrompt(card: PromptCard, settings: DeckStyleSettings, options: CardPromptOptions = {}) {
  const displayName = getCardDisplayName(card)
  const arcana = getTarotArcana(card.role, card.rank)
  const layers = getCardPromptLayers(card, settings, options)

  return buildStructuredPrompt({
    subject: arcana
      ? `An empty illustrated environment for the major-arcana playing card ${displayName}, atmosphere only, no people, no faces, no animals in the foreground.`
      : `An empty illustrated environment for the playing card ${displayName}, atmosphere only, no people, no faces, no animals in the foreground.`,
    context: [
      getArcanaContext(card),
      arcana ? `Evoke the symbolism and mood of ${arcana.name} through setting, light, and props only (${arcana.meaning}).` : null,
      formatLayers(layers, card, options.person),
      layers.length
        ? 'This image is only the background: take from the layers what concerns the setting, light, colours and props. People, pets and animals they mention belong to the separate character layer and must not appear here.'
        : null,
      getSuitAccent(card, settings),
      'Soft depth, calm readable shapes, decor filling the whole frame, ready to sit behind a character cutout.',
      'Keep the centre of the image calm and slightly darker or lighter than the figure will be, so the character stands out; detail stays in the background.'
    ],
    style: [
      ...getDeckArtDirection(settings),
      ...premiumIllustrationStyle,
      'gentle lighting, painterly background, edge-to-edge composition'
    ],
    constraints: sharedArtConstraints
  })
}

/**
 * The single back shared by every card of the deck.
 * Uses the deck colour theme so it matches the faces; the renderer adds the
 * same outer contour as the faces around it.
 */
export function buildCardBackPrompt(settings: DeckStyleSettings, cardBackPrompt?: string | null) {
  return buildStructuredPrompt({
    subject: 'A full-bleed ornamental playing-card back pattern, perfectly centered, symmetrical, edge-to-edge, no people, no faces, no animals, no letters, no numbers.',
    context: [
      settings.cardBackPrompt || cardBackPrompt,
      'Classic European card-back motif: repeating or radial ornament (sacred geometry, filigree, fleurs-de-lis, foliage or heraldic pattern) that covers the whole surface evenly.',
      'Exactly the same when rotated 180 degrees (point symmetry), so no card can be told apart from its back or its orientation.',
      'Medium density pattern, no single large focal illustration, no scene, no horizon.'
    ],
    style: [
      settings.visualStyle,
      ...getDeckArtDirection(settings),
      'flat, even lighting on the pattern, crisp print-ready ornament, cohesive with the deck faces'
    ],
    constraints: [
      ...sharedArtConstraints,
      'No portraits, no photos, no logos, no QR codes.',
      'No mockup, no isolated card on a background, no drop shadow, no rounded card corners drawn in the image.',
      'Pattern fills the entire image to the edges.'
    ]
  })
}

/**
 * How the character layer is cut out:
 * - transparent: the model returns an RGBA PNG (Nano Banana 3), any colour allowed;
 * - chroma: older models paint the figure on #00FF00, keyed out by the renderer.
 */
export type ForegroundBackground = 'transparent' | 'chroma'

/** Images attached after the character prompt, in this order. */
export type ForegroundReferences = {
  /** Reference photos of the person (always first). */
  photoCount: number
  /** Illustrated portrait of this person already drawn in the deck style. */
  styleReference?: boolean
  /** The scene the character will be composited onto (always last). */
  scene?: boolean
}

export type ForegroundPromptOptions = {
  background?: ForegroundBackground
  references?: ForegroundReferences
}

function describeReferenceImages(references: ForegroundReferences) {
  const lines: string[] = []
  let position = 1

  if (references.photoCount > 0) {
    const last = position + references.photoCount - 1
    lines.push(references.photoCount === 1
      ? 'Image 1: reference photo of the person (source of truth for likeness).'
      : `Images 1 to ${last}: reference photos of the person (source of truth for likeness).`)
    position = last + 1
  }

  if (references.styleReference) {
    lines.push(`Image ${position}: this same person already illustrated for this deck. Keep exactly the same face rendering, features, hair and painting technique so every card of the deck shows the same character; the costume and pose still follow this card.`)
    position += 1
  }

  if (references.scene) {
    lines.push(`Image ${position}: the background scene this character will be composited onto. Light the character to belong in it: same light direction, colour temperature, ambient bounce and contrast, with a subtle rim light matching the scene. Do not draw the scene, its ground or any of its elements.`)
  }

  return lines.length ? ['Attached images, in order:', ...lines].join('\n') : null
}

function getForegroundBackgroundConstraints(background: ForegroundBackground) {
  if (background === 'transparent') {
    return [
      'Isolated on a transparent background: only the character (and any companion or prop it holds) is drawn, nothing behind it, no ground, no floor, no cast shadow, no scenery, no vignette.',
      'Clean, fully opaque figure with crisp anti-aliased silhouette edges; hair and fur keep fine natural strands.',
      'Any colour of the palette may be used on the character, including vivid greens.'
    ]
  }

  return [
    'Mandatory background: flat pure chroma-key green #00FF00 only, edge-to-edge, uniform, no texture, no scenery, no gradient, no green cast shadow.',
    'Character fully opaque against that green. Hard clean silhouette edges. Absolutely no green halo, fringe, glow, outline, or green contamination on hair, skin, clothes, or props.',
    'Never use bright or saturated green on the character (it would be keyed out): render any green of the palette as dark olive, bottle green or teal.'
  ]
}

/** Image edit: likeness of the person, cut out (transparent or chroma green). */
export function buildCardForegroundPrompt(
  card: PromptCard,
  settings: DeckStyleSettings,
  options: CardPromptOptions = {},
  foreground: ForegroundPromptOptions = {}
) {
  const displayName = getCardDisplayName(card)
  const arcana = getTarotArcana(card.role, card.rank)
  const layers = getCardPromptLayers(card, settings, options)
  const background = foreground.background ?? 'chroma'
  const marginBand = background === 'transparent'
    ? 'Keep an empty transparent margin along the left, right and top borders, at least 5% of the image width.'
    : 'Keep a clear band of pure green along the left, right and top borders, at least 5% of the image width.'

  return buildStructuredPrompt({
    subject: arcana
      ? `Transform the person from the reference photos into an illustrated embodiment of ${displayName}, keep a clear likeness consistent with all references, full figure from head to feet with a readable silhouette.`
      : `Transform the person from the reference photos into an illustrated character for the playing card ${displayName}, keep a clear likeness consistent with all references, full figure from head to feet with a readable silhouette.`,
    context: [
      getArcanaContext(card),
      getExpressionDirection(card),
      arcana
        ? `Costume, pose, and one symbolic prop must express ${arcana.name} (${arcana.meaning}). The mood of the portrait is as important as the costume.`
        : null,
      formatLayers(layers, card, options.person),
      getSuitAccent(card, settings),
      'Use the reference photos of the person to lock identity: face shape, age, hair, glasses, and distinctive features.',
      'Reference photos may also show companions, pets or objects. Include them only when a layer above asks for them on this card; otherwise leave them out.',
      arcana
        ? 'Character (with any companion a layer asks for) in the foreground only, minimal props, theatrical Marseille-tarot presence without clutter. This is a major arcana, not a suit card.'
        : 'Character (with any companion a layer asks for) in the foreground only, costume and pose matching the card role, minimal props.',
      foreground.references ? describeReferenceImages(foreground.references) : null
    ],
    style: [
      ...getDeckArtDirection(settings),
      ...premiumIllustrationStyle,
      'clean silhouette edges, studio cutout look, refined costume rendering'
    ],
    constraints: [
      ...getForegroundBackgroundConstraints(background),
      'Do not paint any card frame, border, number, letter, or suit pip.',
      'Full-length framing, never cropped by any border: head, hands, cape, weapon, props, legs and feet all stay inside the image; the feet rest just above the bottom edge.',
      'The figure fills most of the image height so the face stays large and readable; pose it compactly (standing, seated or kneeling) rather than shrinking it.',
      marginBand,
      'A mounted character shows the whole horse down to its hooves, standing in a compact three-quarter view that fits the image; any other animal is likewise shown whole.'
    ]
  })
}

/**
 * One illustrated portrait of a person per deck, generated once and attached
 * to every card of that person so the face reads the same across the deck.
 */
export function buildPersonStyleReferencePrompt(settings: DeckStyleSettings, background: ForegroundBackground) {
  return buildStructuredPrompt({
    subject: 'Character reference portrait: turn the person from the reference photos into the illustrated character of this playing-card deck. Head and shoulders, facing three-quarter towards the viewer, calm neutral expression, simple plain clothing.',
    context: [
      settings.visualStyle?.trim() ? `Deck art direction: ${settings.visualStyle.trim()}` : null,
      'Lock identity from all the photos: face shape, age, skin tone, eyes, nose, mouth, hair, beard, glasses and distinctive marks. Strong likeness is the only goal of this image.',
      'This portrait is only a style anchor reused on every card: no costume, no crown, no props, no companions, no animals.'
    ],
    style: [
      ...getDeckArtDirection(settings),
      ...premiumIllustrationStyle,
      'even soft studio light so the face reads clearly'
    ],
    constraints: [
      ...(background === 'transparent'
        ? ['Isolated on a transparent background, nothing behind the person.']
        : ['Plain flat light grey background, no texture, no scenery.']),
      'No text, no letters, no frame, no border.'
    ]
  })
}

export type CardEditLayer = 'character' | 'scene'

/**
 * Targeted retouch of one layer of an existing card: only the requested change,
 * everything else stays identical (Nano Banana 3 keeps edits consistent).
 */
export function buildCardEditPrompt(
  card: PromptCard,
  settings: DeckStyleSettings,
  layer: CardEditLayer,
  instruction: string,
  options: { background?: ForegroundBackground, photoCount?: number } = {}
) {
  const displayName = getCardDisplayName(card)
  const background = options.background ?? 'chroma'

  if (layer === 'scene') {
    return buildStructuredPrompt({
      subject: `Edit image 1, the background scene of the playing card ${displayName}. Apply only this change: ${instruction}`,
      context: [
        'Keep everything that the change does not mention exactly as it is: composition, framing, palette, light, painting technique and level of detail.',
        'It stays a background without people, faces or animals in the foreground; the character is a separate layer.'
      ],
      style: getDeckArtDirection(settings),
      constraints: [...sharedArtConstraints, 'Same aspect ratio and framing as image 1.']
    })
  }

  const photoCount = options.photoCount ?? 0

  return buildStructuredPrompt({
    subject: `Edit image 1, the character layer of the playing card ${displayName}. Apply only this change: ${instruction}`,
    context: [
      'Keep everything that the change does not mention exactly as it is: identity and likeness, face, pose, costume, props, framing, scale, palette, light and painting technique.',
      photoCount > 0
        ? `Images 2${photoCount > 1 ? ` to ${photoCount + 1}` : ''}: reference photos of the person, only to keep the likeness; do not copy their background or clothing.`
        : null,
      background === 'transparent'
        ? 'Any flat green or transparent area around the figure in image 1 is not part of the character.'
        : null
    ],
    style: getDeckArtDirection(settings),
    constraints: [
      ...getForegroundBackgroundConstraints(background),
      'Do not paint any card frame, border, number, letter, or suit pip.',
      'Same aspect ratio, framing and figure size as image 1.'
    ]
  })
}
