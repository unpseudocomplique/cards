#!/usr/bin/env node
/**
 * Plays complete 5-player tarot matches against a running server, with five
 * real accounts (one WebSocket each, no bot), and checks the rules held.
 *
 * Usage: node scripts/validate-tarot-5p.mjs [baseUrl] [matches] [dealsPerMatch]
 * BOTS=n replaces the last n players with server bots (0–4).
 */
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const baseUrl = process.argv[2] ?? 'http://localhost:3003'
const MATCHES = Number(process.argv[3] ?? 3)
const DEALS = Number(process.argv[4] ?? 3)
const BOTS = Number(process.env.BOTS ?? 0)
const PASSWORD = 'Tarot5p123!'

let WebSocket
try {
  WebSocket = require('ws')
} catch {
  const pnpmWs = readdirSync(join(process.cwd(), 'node_modules/.pnpm')).find(name => name.startsWith('ws@'))
  WebSocket = require(join(process.cwd(), 'node_modules/.pnpm', pnpmWs, 'node_modules/ws'))
}

// Seeded RNG so a failing run can be replayed (SEED=… node scripts/…).
let seed = Number(process.env.SEED ?? Date.now() % 1_000_000)
console.log(`seed=${seed}`)
function rand() {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const pick = list => list[Math.floor(rand() * list.length)]

const problems = []
function problem(msg) {
  problems.push(msg)
  console.error(`  ✗ ${msg}`)
}

async function api(path, { method = 'GET', body, cookie } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.Cookie = cookie
  return fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

function sessionCookie(res) {
  const raw = (res.headers.getSetCookie?.() ?? []).join('; ')
  return raw.match(/nuxt-auth-session=[^;]+/)?.[0] ?? null
}

async function account(i) {
  const email = `tarot-5p-${i}@example.com`
  let res = await api('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } })
  if (!res.ok) {
    res = await api('/api/auth/register', {
      method: 'POST',
      body: { email, password: PASSWORD, confirmPassword: PASSWORD, username: `Joueur${i + 1}` }
    })
  }
  const cookie = sessionCookie(res)
  if (!res.ok || !cookie) throw new Error(`auth ${email}: ${res.status} ${await res.text()}`)
  return { email, name: `Joueur${i + 1}`, cookie }
}

async function ensureDeck(cookie) {
  const decks = await (await api('/api/decks', { cookie })).json()
  const existing = Array.isArray(decks) ? decks.find(d => d.type === 'tarot78') : null
  if (existing) return existing.id
  const created = await (await api('/api/decks', {
    method: 'POST',
    cookie,
    body: { title: 'Tarot 5 joueurs', type: 'tarot78', visualStyle: 'test' }
  })).json()
  if (!created.id) throw new Error(`deck: ${JSON.stringify(created)}`)
  return created.id
}

const isTrump = c => c.startsWith('trump-')
const isOudler = c => c === 'trump-1' || c === 'trump-21' || c === 'excuse'
const isKing = c => c.endsWith('-k')
const BIDS = ['prise', 'garde', 'garde_sans', 'garde_contre']
const RANK = { prise: 1, garde: 2, garde_sans: 3, garde_contre: 4 }

function callable(hand) {
  const out = []
  for (const rank of ['k', 'q', 'c', 'j']) {
    const cards = ['hearts', 'diamonds', 'clubs', 'spades'].map(s => `${s}-${rank}`)
    out.push(...cards)
    if (!cards.every(c => hand.includes(c))) break
  }
  return out
}

function chooseDiscard(hand, n) {
  const plain = hand.filter(c => !isTrump(c) && c !== 'excuse' && !isKing(c))
  const shuffled = [...plain].sort(() => rand() - 0.5)
  if (shuffled.length >= n) return shuffled.slice(0, n)
  const trumps = hand.filter(c => isTrump(c) && !isOudler(c))
  return [...shuffled, ...trumps.slice(0, n - shuffled.length)]
}

/** One player: its socket, its latest private view, and the move it makes. */
class Player {
  constructor(acc, code) {
    this.acc = acc
    this.code = code
    this.view = null
    this.lastActedVersion = -1
    this.errors = []
    this.listeners = new Set()
  }

  connect() {
    const url = `${baseUrl.replace(/^http/, 'ws')}/game/ws?code=${encodeURIComponent(this.code)}`
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(url, { headers: { Cookie: this.acc.cookie } })
      this.ws.on('open', resolve)
      this.ws.on('error', reject)
      this.ws.on('message', (data) => {
        let msg
        try {
          msg = JSON.parse(String(data))
        } catch {
          return
        }
        if (msg.type === 'private' && msg.private) {
          if (!this.view || msg.private.version >= this.view.version) this.view = msg.private
        } else if (msg.type === 'error') {
          this.errors.push({ ...msg, sent: this.lastSent })
        }
        for (const fn of this.listeners) fn(msg)
      })
    })
  }

  send(intent) {
    const v = this.view
    this.lastSent = { intent, version: v?.version, phase: v?.phase, currentSeat: v?.currentSeat, seat: v?.seat }
    this.ws.send(JSON.stringify({ type: 'intent', intent }))
  }

  waitFor(pred, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (this.view && pred(this.view)) return resolve(this.view)
      const timer = setTimeout(() => {
        this.listeners.delete(fn)
        reject(new Error(`${this.acc.name}: timeout (phase=${this.view?.phase})`))
      }, timeoutMs)
      const fn = () => {
        if (this.view && pred(this.view)) {
          clearTimeout(timer)
          this.listeners.delete(fn)
          resolve(this.view)
        }
      }
      this.listeners.add(fn)
    })
  }

  /** Decide and send this player's move for the current state, once per version. */
  act(stats) {
    const v = this.view
    if (!v || v.version === this.lastActedVersion) return
    const me = v.seat
    const taker = v.bid?.seat

    if (v.phase === 'Cutting' && v.currentSeat === me) {
      this.lastActedVersion = v.version
      this.send({ type: 'cut', at: 4 + Math.floor(rand() * 71) })
    } else if (v.phase === 'Bidding' && v.currentSeat === me) {
      this.lastActedVersion = v.version
      if (v.hand.length !== 15) problem(`deal ${v.dealIndex}: ${this.acc.name} has ${v.hand.length} cards (15 expected)`)
      const best = Math.max(0, ...v.bidSpoken.filter(b => b.bid !== 'passe').map(b => RANK[b.bid]))
      const trumps = v.hand.filter(c => isTrump(c) || c === 'excuse').length
      const higher = BIDS.filter(b => RANK[b] > best)
      const bid = higher.length && (trumps >= 6 || rand() < 0.15) ? pick(higher.slice(0, 2)) : 'passe'
      this.send({ type: 'bid', bid })
    } else if ((v.phase === 'DogEcarta' || v.phase === 'ReadyToPlay') && taker === me && !v.calledKing) {
      this.lastActedVersion = v.version
      const options = callable(v.hand)
      const notMine = options.filter(c => !v.hand.includes(c))
      const king = pick(notMine.length ? notMine : options)
      stats.kingCalls++
      this.send({ type: 'callKing', king })
    } else if (v.phase === 'DogEcarta' && taker === me && v.calledKing) {
      this.lastActedVersion = v.version
      if (v.hand.length !== 18) problem(`taker hand after dog: ${v.hand.length} (18 expected)`)
      this.send({ type: 'discard', cards: chooseDiscard(v.hand, 3) })
    } else if ((v.phase === 'ReadyToPlay' || v.phase === 'Trick') && v.currentSeat === me) {
      if (!v.calledKing) {
        if (v.legalMoves?.length) problem(`${this.acc.name}: legal moves offered before the king call`)
        return
      }
      this.lastActedVersion = v.version
      const trumps = v.hand.filter(c => isTrump(c) || c === 'excuse')
      const shown = v.poignees?.some(p => p.seat === me)
      if (!shown && v.hand.length === 15 && trumps.length >= 8 && rand() < 0.7) {
        stats.poignees++
        this.send({ type: 'announcePoignee', tier: trumps.length >= 13 ? 13 : trumps.length >= 10 ? 10 : 8 })
        return
      }
      const moves = v.legalMoves ?? []
      if (!moves.length) {
        problem(`${this.acc.name}: no legal move at ${v.phase}, hand=${v.hand.length}`)
        return
      }
      for (const card of moves) {
        if (!v.hand.includes(card)) problem(`legal move ${card} not in hand`)
      }
      this.send({ type: 'playCard', card: pick(moves) })
    }
  }
}

async function playMatch(index, accounts, deckId) {
  console.log(`\n=== Partie ${index + 1}/${MATCHES} (5 joueurs, ${DEALS} donnes) ===`)
  const stats = { kingCalls: 0, poignees: 0, deals: [], redeals: 0 }
  const res = await api('/api/game/create', {
    method: 'POST',
    cookie: accounts[0].cookie,
    body: { playerCount: 5, endMode: 'deals', endValue: DEALS, deckId }
  })
  const { code } = await res.json()
  if (!code) throw new Error(`create: ${res.status}`)
  console.log(`  table ${code}`)

  const players = accounts.slice(0, 5 - BOTS).map(acc => new Player(acc, code))
  await players[0].connect()
  players[0].ws.send(JSON.stringify({ type: 'hello' }))
  await players[0].waitFor(v => v.seat === 0)
  for (const p of players.slice(1)) {
    await p.connect()
    p.ws.send(JSON.stringify({ type: 'hello' }))
    await new Promise(r => setTimeout(r, 150))
    p.send({ type: 'join', name: p.acc.name })
    await p.waitFor(v => typeof v.seat === 'number' && v.seats.some(s => s.name === p.acc.name))
  }
  for (let b = 0; b < BOTS; b++) {
    players[0].send({ type: 'addBot', level: ['facile', 'moyen', 'difficile'][b % 3] })
    await players[0].waitFor(v => v.seats.filter(s => s.userId && s.controlledBy === 'bot').length === b + 1)
  }
  const peek = await (await api(`/api/game/${code}`)).json()
  const humans = peek.seats.filter(s => s.userId && s.controlledBy === 'human').length
  const bots = peek.seats.filter(s => s.userId && s.controlledBy === 'bot').length
  if (humans !== 5 - BOTS || bots !== BOTS) problem(`expected ${5 - BOTS} humans + ${BOTS} bots, got ${humans} + ${bots}`)
  else console.log(`  ${humans} joueur(s) humain(s) + ${bots} bot(s) assis`)
  if (JSON.stringify(peek).includes('"hand"')) problem('public API leaks a hand')

  players[0].send({ type: 'start' })

  // Watch every state the host sees, check invariants, and let everybody act.
  const host = players[0]
  let lastPhase = null
  let scoredDeal = -1
  let playedThisDeal = new Set()
  const seenTrickKeys = new Set()
  const started = Date.now()

  return new Promise((resolve, reject) => {
    const tick = () => {
      const v = host.view
      if (!v) return
      if (v.phase !== lastPhase) {
        if (v.phase === 'Cutting' && lastPhase && lastPhase !== 'Lobby' && lastPhase !== 'Scoring' && v.redealReason) stats.redeals++
        if (v.phase === 'Bidding') playedThisDeal = new Set()
        lastPhase = v.phase
      }
      // Cards played: never twice in the same deal.
      for (const entry of v.trick ?? []) {
        const key = `${v.dealIndex}:${entry.seat}:${entry.card}`
        if (seenTrickKeys.has(key)) continue
        seenTrickKeys.add(key)
        if (playedThisDeal.has(entry.card)) problem(`deal ${v.dealIndex}: ${entry.card} played twice`)
        playedThisDeal.add(entry.card)
      }
      if (v.phase === 'Scoring' && v.dealIndex !== scoredDeal && v.lastDeltas) {
        scoredDeal = v.dealIndex
        const deltas = Object.values(v.lastDeltas)
        const sum = deltas.reduce((a, b) => a + b, 0)
        if (sum !== 0) problem(`deal ${v.dealIndex}: deltas sum ${sum}`)
        if (v.scores.reduce((a, b) => a + b, 0) !== 0) problem(`deal ${v.dealIndex}: scores do not sum to 0`)
        if (v.handCounts.some(n => n !== 0)) problem(`deal ${v.dealIndex}: cards left in hands ${v.handCounts}`)
        const tricks = v.tricksWonBySeat.reduce((a, b) => a + b, 0)
        if (tricks !== 15) problem(`deal ${v.dealIndex}: ${tricks} tricks won (15 expected)`)
        const contract = v.bid ? `${v.bid.contract} par siège ${v.bid.seat}, roi ${v.calledKing ?? '-'}` : '?'
        stats.deals.push(contract)
        console.log(`  donne ${stats.deals.length}: ${contract} → ${JSON.stringify(v.lastDeltas)} | scores ${JSON.stringify(v.scores)}`)
        // Everyone presses "Donne suivante": only the first one counts.
        for (const p of players) p.send({ type: 'continue' })
      }
      if (v.phase === 'MatchOver') {
        finish()
        return
      }
      for (const p of players) p.act(stats)
    }
    for (const p of players) p.listeners.add(tick)
    const watchdog = setInterval(() => {
      tick()
      if (Date.now() - started > 10 * 60_000) {
        clearInterval(watchdog)
        reject(new Error(`match ${code} stuck at ${host.view?.phase}`))
      }
    }, 500)

    function finish() {
      clearInterval(watchdog)
      for (const p of players) p.listeners.delete(tick)
      const v = host.view
      if (stats.deals.length !== DEALS) problem(`${stats.deals.length} deals scored, ${DEALS} expected`)
      if ((v.dealHistory ?? []).length !== DEALS) problem(`dealHistory has ${(v.dealHistory ?? []).length} entries`)
      if (v.scores.reduce((a, b) => a + b, 0) !== 0) problem('final scores do not sum to 0')
      const unexpected = players.flatMap(p => p.errors.filter(e =>
        e.error !== 'WRONG_PHASE' && !(e.error === 'NOT_SEATED' && e.sent === undefined)))
      for (const e of unexpected) problem(`server error: ${e.error} ${e.reason} after ${JSON.stringify(e.sent)}`)
      const wrongPhase = players.reduce((n, p) => n + p.errors.filter(e => e.error === 'WRONG_PHASE').length, 0)
      console.log(`  ✓ MatchOver en ${Math.round((Date.now() - started) / 1000)}s — scores finaux ${JSON.stringify(v.scores)}`)
      console.log(`    appels au roi: ${stats.kingCalls}, poignées: ${stats.poignees}, redonnes: ${stats.redeals}, refus WRONG_PHASE (continue en double): ${wrongPhase}`)
      for (const p of players) p.ws.close()
      resolve(stats)
    }
  })
}

async function main() {
  console.log(`=== Tarot 5 joueurs @ ${baseUrl} ===`)
  const accounts = []
  for (let i = 0; i < 5; i++) accounts.push(await account(i))
  console.log('5 comptes connectés')
  const deckId = await ensureDeck(accounts[0].cookie)
  for (let m = 0; m < MATCHES; m++) {
    try {
      await playMatch(m, accounts, deckId)
    } catch (e) {
      problem(e.message)
    }
  }
  console.log(problems.length ? `\n${problems.length} problème(s)` : '\nAucun problème détecté')
  process.exit(problems.length ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
