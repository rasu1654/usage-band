// Counts Claude Code usage from the session logs in <claude folder>/projects and
// prints one JSON summary. It aims to match what the /stats screen shows: each
// reply is counted once across all files (key = message.id + requestId), with
// output tokens taken from the reply's final (largest) copy.
// It keeps only counts (times, model names, token numbers, message ids), never
// message text. A cache of per-file results keeps later runs to changed files.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import process from 'node:process'

// The Claude folder: CLAUDE_CONFIG_DIR when the person moved it, else ~/.claude.
const BASE = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const ROOT = path.join(BASE, 'projects')
const CACHE = path.join(BASE, 'usage-band-cache.json')
const CACHE_VERSION = 3

const pad = n => String(n).padStart(2, '0')
const dayOf = ms => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function listFiles(dir, out = []) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) listFiles(p, out)
    else if (e.name.endsWith('.jsonl')) out.push(p)
  }
  return out
}

// One file -> its conversation messages (user/assistant, sidechain dropped in
// main files) by local day, first/last message time, and each reply's tokens.
function readFile(file, isSub) {
  const byKey = new Map()
  const days = {}
  let first = Infinity, last = -Infinity, messages = 0
  const text = fs.readFileSync(file, 'utf8')
  for (const line of text.split('\n')) {
    if (!line || !(line.includes('"type":"user"') || line.includes('"type":"assistant"'))) continue
    let o
    try { o = JSON.parse(line) } catch { continue }
    if (o.type !== 'user' && o.type !== 'assistant') continue
    if (!isSub && o.isSidechain) continue
    const ms = Date.parse(o.timestamp)
    if (Number.isNaN(ms)) continue
    if (ms < first) first = ms
    if (ms > last) last = ms
    if (!isSub) { messages++; const d = dayOf(ms); days[d] = (days[d] || 0) + 1 }
    const u = o.message && o.message.usage
    if (o.type !== 'assistant' || !u) continue
    const key = (o.message.id || '') + '|' + (o.requestId || '')
    const prev = byKey.get(key)
    if (prev) { prev[4] = Math.max(prev[4], u.output_tokens || 0); continue }
    byKey.set(key, [key, ms, o.message.model || 'unknown',
      u.input_tokens || 0, u.output_tokens || 0,
      u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0])
  }
  return { replies: [...byKey.values()], days, first, last, messages }
}

function loadCache() {
  try {
    const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'))
    if (c.version === CACHE_VERSION) return c
  } catch {}
  return { version: CACHE_VERSION, files: {} }
}

const files = listFiles(ROOT)
const cache = loadCache()
const next = { version: CACHE_VERSION, files: {} }
let reread = 0
for (const f of files) {
  let st
  try { st = fs.statSync(f) } catch { continue }
  const hit = cache.files[f]
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) { next.files[f] = hit; continue }
  try {
    const isSub = /[\\/]subagents[\\/]/.test(f)
    next.files[f] = { size: st.size, mtimeMs: st.mtimeMs, isSub, ...readFile(f, isSub) }
    reread++
  } catch {}
}
try { fs.writeFileSync(CACHE, JSON.stringify(next)) } catch {}

// Well-known public-domain works, for the "~N× more tokens than <book>" line.
// Our own rough estimates: each work's word count × 1.33 tokens per word.
const BOOKS = [['The Raven', 1500], ['The Metamorphosis', 29000], ["Alice's Adventures in Wonderland", 35000], ['Hamlet', 40000], ['The Time Machine', 43000], ['Treasure Island', 89000], ['Frankenstein', 100000], ['The Adventures of Sherlock Holmes', 140000], ['A Tale of Two Cities', 180000], ['Dracula', 213000], ['Ulysses', 352000], ['the complete works of Shakespeare', 1180000]]

const now = Date.now()
const today = dayOf(now)

function summarize(sinceMs) {
  const replies = new Map()
  const perDayMsgs = {}
  const hourStarts = new Array(24).fill(0)
  let sessions = 0, longestMs = 0, messages = 0
  for (const rec of Object.values(next.files)) {
    if (!Number.isFinite(rec.first)) continue
    for (const r of rec.replies) {
      if (r[1] < sinceMs) continue
      const prev = replies.get(r[0])
      if (!prev) replies.set(r[0], r)
      else if (r[4] > prev[4]) replies.set(r[0], [...prev.slice(0, 4), r[4], prev[5], prev[6]])
    }
    if (rec.isSub) continue
    if (rec.first >= sinceMs) {
      sessions++
      longestMs = Math.max(longestMs, rec.last - rec.first)
      hourStarts[new Date(rec.first).getHours()]++
    }
    for (const [d, n] of Object.entries(rec.days)) {
      if (Date.parse(d + 'T23:59:59.999') < sinceMs) continue
      perDayMsgs[d] = (perDayMsgs[d] || 0) + n
      messages += n
    }
  }
  const tok = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const perModel = {}, perDayTokens = {}
  for (const r of replies.values()) {
    tok.input += r[3]; tok.output += r[4]; tok.cacheRead += r[5]; tok.cacheWrite += r[6]
    const sum = r[3] + r[4] + r[5] + r[6]
    perModel[r[2]] = (perModel[r[2]] || 0) + sum
    const d = dayOf(r[1])
    perDayTokens[d] = (perDayTokens[d] || 0) + sum
  }
  const total = tok.input + tok.output + tok.cacheRead + tok.cacheWrite
  const days = Object.keys(perDayMsgs).sort()
  let longest = 0, run = 0
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && Math.round((Date.parse(days[i]) - Date.parse(days[i - 1])) / 86400000) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
  }
  // Step back one calendar day at a time (not 24 hours, which can skip a day
  // across a daylight-saving change).
  let current = 0
  for (const d = new Date(now); perDayMsgs[dayOf(d.getTime())]; d.setDate(d.getDate() - 1)) current++
  const spanDays = days.length ? Math.round((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000) + 1 : 0
  const mostActive = Object.entries(perDayMsgs).sort((a, b) => b[1] - a[1])[0]
  const models = Object.entries(perModel).sort((a, b) => b[1] - a[1]).map(([name, tokens]) => ({ name, tokens }))
  const peak = Math.max(...hourStarts)
  const io = tok.input + tok.output
  const fits = BOOKS.filter(([, n]) => io >= n)
  const book = fits.length ? fits[Math.floor(Math.random() * fits.length)] : null
  return {
    sessions, messages, activeDays: days.length, spanDays, longestSessionMs: longestMs,
    longestStreak: longest, currentStreak: current,
    mostActiveDay: mostActive ? mostActive[0] : null,
    favoriteModel: models[0] ? models[0].name : null,
    peakHour: peak > 0 ? hourStarts.indexOf(peak) : null,
    tokens: { ...tok, total }, models, perDayMsgs, perDayTokens,
    book: book ? { name: book[0], times: Math.floor(io / book[1]) } : null,
  }
}

const startOfDay = ms => Date.parse(dayOf(ms) + 'T00:00:00')
const out = {
  computedAt: now,
  filesRead: reread,
  filesTotal: files.length,
  all: summarize(-Infinity),
  d30: summarize(startOfDay(now - 29 * 86400000)),
  d7: summarize(startOfDay(now - 6 * 86400000)),
}
process.stdout.write(JSON.stringify(out))
