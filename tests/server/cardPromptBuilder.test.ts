import { describe, expect, it } from 'vitest'
import type { DeckStyleSettings } from '../../server/database/schema'
import { buildCardEditPrompt, buildCardForegroundPrompt, buildCardScenePrompt, buildPersonStyleReferencePrompt, getCardPromptLayers } from '../../server/utils/cardPromptBuilder'

const settings: DeckStyleSettings = {
  allowPhotoReuse: true,
  visualStyle: 'aquarelle douce, tons pastel',
  colorTheme: 'royal',
  suitPrompts: { hearts: 'Cœurs : ambiance chaleureuse et tendre.' },
  rolePrompts: { king: 'Les Rois portent une couronne fine.' }
}

const kingOfHearts = {
  label: 'Roi de Coeurs',
  shortLabel: 'R♥',
  rank: 'K',
  role: 'king',
  suit: 'hearts',
  promptHint: 'roi majestueux'
}

const person = { label: 'Paul', prompt: 'Ses chiens sont sur une des photos : ne les dessine pas.' }
const cardPrompt = 'Avec ses deux chiens assis à ses pieds.'

describe('prompt layers', () => {
  it('stacks deck, suit, rank, person and card from general to specific', () => {
    const layers = getCardPromptLayers(kingOfHearts, settings, { person, cardPrompt })

    expect(layers.map(layer => layer.level)).toEqual(['deck', 'suit', 'role', 'person', 'card'])
    expect(layers.map(layer => layer.title)).toEqual([
      'Jeu entier',
      'Couleur · Cœurs',
      'Type · Rois',
      'Personne · Paul',
      'Carte · Roi de Coeurs'
    ])
    expect(layers[0]!.text).toBe('aquarelle douce, tons pastel')
    expect(layers[3]!.text).toBe(person.prompt)
    expect(layers[4]!.text).toBe(cardPrompt)
  })

  it('skips empty person and card layers', () => {
    const layers = getCardPromptLayers(kingOfHearts, settings, { person: { label: 'Paul', prompt: '  ' }, cardPrompt: null })
    expect(layers.map(layer => layer.level)).toEqual(['deck', 'suit', 'role'])
  })

  it('tells the model that the later, more specific layer wins', () => {
    const prompt = buildCardForegroundPrompt(kingOfHearts, settings, { person, cardPrompt })

    expect(prompt).toContain('the later, more specific layer wins')
    expect(prompt).toContain(`4. Person (Paul): ${person.prompt}`)
    expect(prompt).toContain(`5. This card (Roi de Coeurs): ${cardPrompt}`)
    expect(prompt.indexOf(person.prompt)).toBeLessThan(prompt.indexOf(cardPrompt))
    expect(prompt.indexOf('aquarelle douce')).toBeLessThan(prompt.indexOf('Cœurs : ambiance'))
    // Companions on reference photos only come in when a layer asks for them.
    expect(prompt).toContain('Include them only when a layer above asks for them on this card')
  })

  it('keeps people and animals out of the background layer', () => {
    const prompt = buildCardScenePrompt(kingOfHearts, settings, { person, cardPrompt })

    expect(prompt).toContain(cardPrompt)
    expect(prompt).toContain('People, pets and animals they mention belong to the separate character layer')
  })
})

describe('character cutout', () => {
  it('keeps the chroma-green recipe by default (older models)', () => {
    const prompt = buildCardForegroundPrompt(kingOfHearts, settings)

    expect(prompt).toContain('chroma-key green #00FF00')
    expect(prompt).toContain('Never use bright or saturated green on the character')
  })

  it('asks for a transparent cutout without any green or solid background wording', () => {
    const prompt = buildCardForegroundPrompt(kingOfHearts, settings, {}, { background: 'transparent' })

    expect(prompt).toContain('Isolated on a transparent background')
    expect(prompt).toContain('including vivid greens')
    expect(prompt).not.toMatch(/#00FF00|chroma|solid background|checkerboard/i)
    expect(prompt).toContain('empty transparent margin')
  })

  it('names every attached image in order: photos, style portrait, scene', () => {
    const prompt = buildCardForegroundPrompt(kingOfHearts, settings, {}, {
      background: 'transparent',
      references: { photoCount: 3, styleReference: true, scene: true }
    })

    expect(prompt).toContain('Images 1 to 3: reference photos of the person')
    expect(prompt).toContain('Image 4: this same person already illustrated for this deck')
    expect(prompt).toContain('Image 5: the background scene this character will be composited onto')
    expect(prompt).toContain('Do not draw the scene')
  })

  it('gives the exact theme colours to every layer', () => {
    for (const prompt of [
      buildCardForegroundPrompt(kingOfHearts, settings),
      buildCardScenePrompt(kingOfHearts, settings)
    ]) {
      expect(prompt).toContain('frame #22304f')
      expect(prompt).toContain('red ink #a3232d')
    }
  })
})

describe('person style reference and retouch', () => {
  it('draws a neutral portrait in the deck style, without costume', () => {
    const prompt = buildPersonStyleReferencePrompt(settings, 'transparent')

    expect(prompt).toContain('aquarelle douce')
    expect(prompt).toContain('no costume')
    expect(prompt).toContain('transparent background')
    expect(buildPersonStyleReferencePrompt(settings, 'chroma')).toContain('light grey background')
  })

  it('changes only what the retouch asks for', () => {
    const character = buildCardEditPrompt(kingOfHearts, settings, 'character', 'fais-le sourire', { background: 'transparent', photoCount: 2 })
    const scene = buildCardEditPrompt(kingOfHearts, settings, 'scene', 'ciel de nuit')

    expect(character).toContain('Apply only this change: fais-le sourire')
    expect(character).toContain('Images 2 to 3: reference photos')
    expect(character).toContain('Isolated on a transparent background')
    expect(scene).toContain('Apply only this change: ciel de nuit')
    expect(scene).toContain('It stays a background without people')
  })
})
