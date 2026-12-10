import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderInput } from 'claude-code'

import type { Limit, RangeKey, RangeStats, StatsData } from '../types/state'

// Usage band: your Claude Code activity, counted from your own session logs by
// scripts/count.mjs (numbers that aim to match the /stats screen), shown in a
// slim band above the message box and, on /usage-band, a full card.

const PANE = 'usage-band'
const STORE_KEY = 'last-stats'
const data = atom({ plugin: 'usage-band', key: 'data' } as const, null)
const range = atom({ plugin: 'usage-band', key: 'range' } as const, 'all')
const tab = atom({ plugin: 'usage-band', key: 'tab' } as const, 'overview')
const status = atom({ plugin: 'usage-band', key: 'status' } as const, '')
// Per session: a new session shows the band again.
const isCut = atom({ plugin: 'usage-band', key: 'isCut' } as const, false)
// The fold: 0 = still; 1 = closing; 2 = opening. foldRun numbers each fold so
// the window starts a fresh fold-line instead of reusing the finished one.
const foldStep = atom({ plugin: 'usage-band', key: 'foldStep' } as const, 0)
const foldRun = atom({ plugin: 'usage-band', key: 'foldRun' } as const, 0)
const FOLD_MS = 700
// How long past FOLD_MS to wait for the window's 'done' before ending anyway.
const FOLD_GRACE_MS = 1500
// Plan usage windows (5-hour, weekly) as the last Claude reply reported them;
// kept in the store so a new session shows them before its first reply.
const limits = atom({ plugin: 'usage-band', key: 'limits' } as const, [] as Limit[])
const LIMITS_KEY = 'last-limits'
const LIMITS_EVERY_MS = 60_000
// Warnings before a limit: the plugin's options `warnings` and `warn_at`, read
// in register. Which thresholds were already raised in which window is kept
// in the store, shared by all sessions, so each is raised once per window.
let warn: WarnSettings = { isOn: true, warnAt: 80 }
const WARNED_KEY = 'warned'

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: 'd30', label: '30d' },
  { key: 'd7', label: '7d' },
]
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Level 0 (no messages) is a mid grey drawn at 25% so it reads on light and dark.
// Empty day, then light to dark: the more tokens a day used, the darker its blue.
// The grid's blues, from the lightest day to the heaviest; a day without use is
// a faint grey.
const RAMP = ['#a9c8fa', '#5b93f0', '#1e4f9c']
const EMPTY = '#808080'

export const fmtNum = (n: number): string =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n)

export const fmtInt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export const fmtDuration = (ms: number): string => {
  const hours = Math.floor(ms / 3600000)
  const d = Math.floor(hours / 24)
  if (d > 0) return `${d}d ${hours % 24}h`
  const m = Math.floor(ms / 60000) % 60
  return hours > 0 ? `${hours}h ${m}m` : `${m}m`
}

export const fmtModel = (id: string | null): string => {
  if (!id) return '-'
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!m) return id
  const word = m[1] ?? ''
  const name = word.charAt(0).toUpperCase() + word.slice(1)
  return m[3] ? `${name} ${m[2]}.${m[3]}` : `${name} ${m[2]}`
}

export const fmtDay = (d: string | null): string => {
  if (!d) return '-'
  const [, mo = 1, da = 1] = d.split('-').map(Number)
  return `${MONTHS[mo - 1] ?? ''} ${da}`
}

const fmtHour = (hour: number | null): string =>
  hour === null ? '-' : `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`

const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// How dark a day is: 0 for the lightest blue up to 1 for the darkest, or
// undefined for a day without use. Each day is measured on its own: its tokens
// against the heaviest day in view, so the heaviest day is always the darkest
// and the quieter a day, the lighter it is. A square-root scale keeps ordinary
// days visible next to a very heavy one. Without token counts, messages are
// measured the same way. `inView` limits the heaviest day to the days drawn.
export function dayShades(perDayMsgs: Record<string, number>, perDayTokens: Record<string, number> = {}, inView?: string[]): (day: string) => number | undefined {
  const hasTokens = Object.values(perDayTokens).some(n => n > 0)
  const perDay = hasTokens ? perDayTokens : perDayMsgs
  const keys = inView ?? Object.keys(perDay)
  const max = Math.max(0, ...keys.map(k => perDay[k] ?? 0))
  return day => {
    const n = perDay[day] ?? 0
    if (n > 0 && max > 0) return Math.sqrt(n / max)
    // A day with messages but no token count still shows as used, at the lightest.
    return (perDayMsgs[day] ?? 0) > 0 ? 0 : undefined
  }
}

// The blue for a shade from dayShades: light at 0, through the middle blue, to
// dark at 1.
export function shadeColor(t: number | undefined): string {
  if (t === undefined) return EMPTY
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(x))
  const f = x - i
  const rgb = (h: string) => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16))
  const [a, b] = [rgb(RAMP[i]!), rgb(RAMP[i + 1]!)]
  return '#' + a.map((v, n) => Math.round(v + (b[n]! - v) * f).toString(16).padStart(2, '0')).join('')
}

// GitHub-style grid of the last 26 weeks; see dayShades for the shading.
export function heatmapSvg(perDay: Record<string, number>, weeks = 26, cell = 13, isBare = false, perDayTokens: Record<string, number> = {}): string {
  const gap = cell >= 12 ? 3 : cell >= 7 ? 2 : 1, left = isBare ? 0 : 30, top = isBare ? 0 : 16
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setDate(today.getDate() - today.getDay() - (weeks - 1) * 7)
  const inView: string[] = []
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) inView.push(dayKey(d))
  const shadeOf = dayShades(perDay, perDayTokens, inView)
  const parts: string[] = []
  let lastMonth = -1
  const d = new Date(start)
  for (let w = 0; w < weeks; w++) {
    for (let r = 0; r < 7; r++) {
      if (d > today) break
      if (!isBare && r === 0 && d.getMonth() !== lastMonth) {
        lastMonth = d.getMonth()
        parts.push(`<text x="${left + w * (cell + gap)}" y="11" font-size="10" fill="#9a9a9a">${MONTHS[lastMonth]}</text>`)
      }
      const k = dayKey(d)
      const n = perDay[k] ?? 0
      parts.push(`<rect x="${left + w * (cell + gap)}" y="${top + r * (cell + gap)}" width="${cell}" height="${cell}" rx="2" fill="${shadeColor(shadeOf(k))}"${shadeOf(k) === undefined ? ' fill-opacity="0.25"' : ''}><title>${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}: ${fmtInt(n)} ${n === 1 ? 'message' : 'messages'}, ${fmtNum(perDayTokens[k] ?? 0)} tokens</title></rect>`)
      d.setDate(d.getDate() + 1)
    }
  }
  for (const [r, label] of isBare ? [] : ([[1, 'Mon'], [3, 'Wed'], [5, 'Fri']] as const)) {
    parts.push(`<text x="0" y="${top + r * (cell + gap) + 10}" font-size="10" fill="#9a9a9a">${label}</text>`)
  }
  const width = left + weeks * (cell + gap)
  const height = top + 7 * (cell + gap) - gap
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif">${parts.join('')}</svg>`
}

// Runs the counter and stores the result; a second call while one runs waits on it.
let running: Promise<void> | null = null
let lastRun = 0
const REFRESH_GAP_MS = 60_000      // after a reply, at most once a minute
const REFRESH_EVERY_MS = 10 * 60_000 // and every 10 minutes while the session is open

// Counts again unless a count finished within the last minute.
async function refreshSoon($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (running || now - lastRun < REFRESH_GAP_MS) return
  lastRun = now
  await refresh($)
}

// Whether an error says the program itself couldn't be started (not installed).
const isMissing = (text: string) => /ENOENT|not found|not recognized|cannot start|spawn/i.test(text)

// A short message for a failed count, with no file paths from the error.
export function countError(err: unknown): string {
  const text = String(err)
  if (isMissing(text)) {
    return "Couldn't count: no Node.js, Bun or Deno found. Install Node.js from nodejs.org, then press ↻."
  }
  if (/timed? ?out/i.test(text)) return "Couldn't count: it took too long. Press ↻ to try again."
  return "Couldn't count your usage. Press ↻ to try again."
}

// The mod's own files, as size and last-change time, so ↻ can tell when a newer
// version of the mod is on disk than the one this session loaded.
const CODE_FILES = ['hooks/register.tsx', 'hooks/fold-line.tsx', 'scripts/count.mjs', '.claude-plugin/plugin.json']
let loadedFingerprint: string | undefined

async function codeFingerprint($: EngineInterface): Promise<string | undefined> {
  try {
    const parts = await Promise.all(CODE_FILES.map(async f => {
      const st = await $.fs.stat(`${$.plugin.root}/${f}`)
      return `${f}:${st.size}:${st.mtimeMs}`
    }))
    return parts.join('|')
  } catch {
    return undefined
  }
}

// ↻: when the mod's files changed since this session loaded them, reload the
// plugins (as /reload-plugins does) so this session runs the new version;
// otherwise just count again.
async function refreshOrReload($: EngineInterface): Promise<void> {
  const now = await codeFingerprint($)
  if (loadedFingerprint !== undefined && now !== undefined && now !== loadedFingerprint) {
    try {
      // The reload redraws the band with the new version; no status is needed.
      await $.command.run({ command: 'reload-plugins' })
      return
    } catch {
      // A host that can't reload: fall back to counting again.
    }
  }
  await Promise.all([refresh($), syncLimits($)])
}

// Sets the band's status line; never throws, so a failed write can't break a count.
async function setStatus($: EngineInterface, text: () => string): Promise<void> {
  try {
    await update($, status, text)
  } catch {
    // The status is cosmetic; the next count sets it again.
  }
}

// The ways to run the counter, in order: Node.js where it's installed, else Bun
// or Deno, which run the same script. Claude Code itself can't run it, so a
// machine needs one of the three.
export const counterCommands = (script: string): string[][] => [
  ['node', script],
  ['bun', script],
  ['deno', 'run', '--allow-read', '--allow-write', '--allow-env', '--allow-sys', script],
]

// Runs the counter with the first runtime that's installed. A runtime that is
// missing is skipped; any other failure is the counter's own and is reported.
async function runCounter($: EngineInterface, script: string) {
  let missing: unknown = new Error('not found')
  for (const argv of counterCommands(script)) {
    try {
      const r = await $.process.run(argv, { timeoutMs: 600000 })
      if (r.exitCode === 127 || (r.exitCode !== 0 && isMissing(r.stderr) && !r.stdout)) {
        missing = new Error(r.stderr || 'not found')
        continue
      }
      return r
    } catch (err) {
      if (!isMissing(String(err))) throw err
      missing = err
    }
  }
  throw missing
}

function refresh($: EngineInterface): Promise<void> {
  if (running) return running
  running = (async () => {
    try {
      await setStatus($, () => 'Counting…')
      const script = `${$.plugin.root}/scripts/count.mjs`
      const r = await runCounter($, script)
      if (r.exitCode !== 0) throw new Error(r.stderr.slice(0, 200) || `exit ${r.exitCode}`)
      const fresh = JSON.parse(r.stdout) as StatsData
      await update($, data, () => fresh)
      await $.store.set(STORE_KEY, fresh)
      await setStatus($, () => '')
    } catch (err) {
      await setStatus($, () => countError(err))
    } finally {
      running = null
    }
  })()
  return running
}

// The card itself: the activity grid first, then the details in small tiles.
async function drawCard($: EngineInterface, e: RenderInput<'Pane'>) {
  const elements = $.ui.resolve(e)
  const { Box, Text, Button } = elements
  const Svg = 'Svg' in elements ? elements.Svg : undefined
  const all = await read($, data)
  const which = await read($, range)
  const view = await read($, tab)
  const note = await read($, status)

  if (!all) {
    return (
      <Box flexDirection="column" padding={1}>
        <Text dimColor>{note || 'Loading your stats…'}</Text>
      </Box>
    )
  }
  const s: RangeStats = all[which]
  // Theme colours, so the card reads in both light and dark mode.
  const LINE = 'subtle'
  const tile = (label: string, value: string) => (
    <Box key={`tile-${label}`} flexDirection="column" flexGrow={1} minWidth={112} borderStyle="round" borderColor={LINE} paddingX={1}>
      <Text dimColor size="caption">{label}</Text>
      <Text weight="bold" tabular>{value}</Text>
    </Box>
  )
  const line = (label: string, value: string, isBold = false) => (
    <Box flexDirection="row" justifyContent="space-between" paddingY={0.25}>
      <Text dimColor={!isBold} weight={isBold ? 'semibold' : 'regular'}>{label}</Text>
      <Text tabular weight={isBold ? 'semibold' : 'regular'}>{value}</Text>
    </Box>
  )
  const chip = (key: string, label: string, isOn: boolean, press: () => unknown) => (
    <Button key={key} label={isOn ? `● ${label}` : label} onPress={press} />
  )
  const pct = (n: number) => (s.tokens.total ? (n / s.tokens.total) * 100 : 0)
  // Plan limits: each window's percent and when its new limit comes, amber or
  // red near the limit, with the warning spelled out.
  const plan = await read($, limits)
  const warnings = limitWarnings(plan, warn)
  const windows = (['five_hour', 'seven_day'] as const).flatMap(kind => {
    const l = plan.find(p => p.kind === kind)
    return l ? [{ l, label: kind === 'five_hour' ? '5-hour limit' : 'Weekly, all models' }] : []
  })
  const limitsBlock = windows.length > 0 && (
    <Box key="card-limits" flexDirection="column" borderStyle="single" borderColor={LINE} paddingX={1}>
      {windows.flatMap(({ l, label }) => {
        // Each limit, then its reset time on a line of its own, both in the
        // card's label → value style.
        const reset = resetCell(l, false)
        const color = warnColor(warnings.find(w => w.kind === l.kind)?.level)
        return [
          <Box key={`limit-${l.kind}`} flexDirection="row" justifyContent="space-between" paddingY={0.25}>
            <Text dimColor>{label}</Text>
            <Text tabular color={color} weight={color ? 'semibold' : 'regular'}>{`${Math.round(currentPercent(l))}%`}</Text>
          </Box>,
          ...(reset ? [
            <Box key={`reset-${l.kind}`} flexDirection="row" justifyContent="space-between" paddingY={0.25}>
              <Text dimColor>{`${reset.label}`}</Text>
              <Text tabular>{reset.value}</Text>
            </Box>,
          ] : []),
        ]
      })}
      {warnings.map(w => (
        <Box key={`warning-${w.kind}`} flexDirection="row" gap="xs" paddingY={0.25}>
          <Text size="footnote" color={warnColor(w.level)}>●</Text>
          <Text size="footnote" dimColor>{`${w.name} limit`}</Text>
          <Text size="footnote" weight="semibold">{w.level === 'urgent' ? 'almost at limit' : 'close to limit'}</Text>
        </Box>
      ))}
    </Box>
  )

  // The pinned widget: a glance that stays put while the chat scrolls.
  if (e.component === 'Pane' && e.props.placement === 'widget') {
    return (
      <Box flexDirection="column" gap="xs" padding={1}>
        {Svg && <Svg source={heatmapSvg(s.perDayMsgs, 26, 13, false, s.perDayTokens)} alt={`Activity over the last 26 weeks: ${s.activeDays} active days`} isInteractive />}
        <Box flexDirection="row" flexWrap="wrap" gap="xs">
          {tile('Sessions', fmtInt(s.sessions))}
          {tile('Total tokens', fmtNum(s.tokens.total))}
          {tile('Active days', `${s.activeDays}/${s.spanDays}`)}
          {tile('Streak', `${s.currentStreak}d`)}
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap="sm" padding={1} borderStyle="round" borderColor={LINE}>
      {Svg && <Svg source={heatmapSvg(s.perDayMsgs, 26, 13, false, s.perDayTokens)} alt={`Activity over the last 26 weeks: ${s.activeDays} active days`} isInteractive />}
      <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap" gap="xs">
        <Box flexDirection="row" gap="xs">
          {chip('tab-overview', 'Overview', view === 'overview', () => update($, tab, () => 'overview'))}
          {chip('tab-models', 'Models', view === 'models', () => update($, tab, () => 'models'))}
        </Box>
        <Box flexDirection="row" gap="xs">
          {RANGES.map(r => chip(`range-${r.key}`, r.key === 'all' ? 'All' : r.label, which === r.key, () => update($, range, () => r.key)))}
        </Box>
      </Box>

      {view === 'overview' ? (
        <Box flexDirection="column" gap="sm">
          {limitsBlock}
          <Box flexDirection="row" flexWrap="wrap" gap="xs">
            {tile('Sessions', fmtInt(s.sessions))}
            {tile('Messages', fmtInt(s.messages))}
            {tile('Total tokens', fmtNum(s.tokens.total))}
            {tile('Active days', `${s.activeDays}/${s.spanDays}`)}
          </Box>
          <Box flexDirection="row" flexWrap="wrap" gap="xs">
            {tile('Current streak', `${s.currentStreak}d`)}
            {tile('Longest streak', `${s.longestStreak}d`)}
            {tile('Peak hour', fmtHour(s.peakHour))}
            {tile('Favorite model', fmtModel(s.favoriteModel))}
          </Box>
          <Box flexDirection="row" flexWrap="wrap" gap="xs">
            {tile('Longest session', fmtDuration(s.longestSessionMs))}
            {tile('Most active day', fmtDay(s.mostActiveDay))}
          </Box>
          <Box flexDirection="column" borderStyle="single" borderColor={LINE} paddingX={1}>
            {line('Input', fmtNum(s.tokens.input))}
            {line('Output', fmtNum(s.tokens.output))}
            {line('Cache read', fmtNum(s.tokens.cacheRead))}
            {line('Cache write', fmtNum(s.tokens.cacheWrite))}
            {line('Total', fmtNum(s.tokens.total), true)}
          </Box>
          {s.book && (
            <Text dimColor size="footnote">
              You've used ~{fmtInt(s.book.times)}× more tokens than {s.book.name}.
            </Text>
          )}
        </Box>
      ) : (
        <Box flexDirection="column" gap="xs">
          {s.models.length === 0 && <Text dimColor>No model usage in this range.</Text>}
          {s.models.slice(0, 12).map(m => (
            <Box key={`model-${m.name}`} flexDirection="column" borderStyle="round" borderColor={LINE} paddingX={1}>
              <Box flexDirection="row" justifyContent="space-between">
                <Text weight="semibold">{fmtModel(m.name)}</Text>
                <Text tabular dimColor>{fmtNum(m.tokens)} · {pct(m.tokens).toFixed(1)}%</Text>
              </Box>
            </Box>
          ))}
        </Box>
      )}

      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text dimColor size="caption">
          {note || `Updated ${fmtHour(new Date(all.computedAt).getHours()).replace(' ', ':' + pad(new Date(all.computedAt).getMinutes()) + ' ')}`}
        </Text>
        <Button key="refresh" label="Refresh" onPress={() => void refresh($)} />
      </Box>
    </Box>
  )
}

// The band once closed: a small square of four blue dots at the far right that
// reopens it; amber or red instead of blue while a limit is near.
async function drawIcon($: EngineInterface, e: RenderInput<'AbovePrompt'>) {
  const { Box, Button, Text } = $.ui.resolve(e)
  const near = limitWarnings(await read($, limits), warn)[0]
  return (
    <Box flexDirection="row" width="100%" justifyContent="flex-end">
      {/* ⁘ (four-dot punctuation): four dots in a diamond, one character, drawn
          at title size so the dots read clearly. */}
      <Button key="band-open" label={near ? `Open usage band: ${warnText(near)}` : 'Open usage band'} plain onPress={() => openBand($)}>
        <Text color={warnColor(near?.level) ?? '#5b93f0'} size="title">⁘</Text>
      </Button>
    </Box>
  )
}


// The band above the message box: one slim row as wide as the box. Left half,
// the activity grid; right half, the key numbers. Cut hides it for this session.
// Labels for the band, long when there is room and short when there isn't.
const LONG_LABELS = { tokens: 'Tokens', five: '5-hour limit', week: 'Weekly, all models', streak: 'Streak', peak: 'Peak hour', favorite: 'Favorite' }
const SHORT_LABELS = { tokens: 'Tokens', five: '5h', week: 'Week', streak: 'Streak', peak: 'Peak', favorite: 'Model' }

// How the band fits its width in character cells: long labels from 120
// cells, the grid from 80; below that, short labels and numbers only.
export function bandLayout(columns: number): { isShort: boolean; showGrid: boolean } {
  return { isShort: columns < 120, showGrid: columns >= 80 }
}

async function drawBand($: EngineInterface, e: RenderInput<'AbovePrompt'>) {
  const elements = $.ui.resolve(e)
  const { Box, Text, Button } = elements
  const Svg = 'Svg' in elements ? elements.Svg : undefined
  const all = await read($, data)
  const which = await read($, range)
  const note = await read($, status)
  const cut = <Button key="band-close" label="Close" role="dismiss" plain dimColor onPress={() => closeBand($)} />
  if (!all) {
    return (
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text dimColor size="footnote">{note || 'Stats: counting…'}</Text>
        {cut}
      </Box>
    )
  }
  const s: RangeStats = all[which]
  const plan = await read($, limits)
  const five = plan.find(l => l.kind === 'five_hour')
  const week = plan.find(l => l.kind === 'seven_day')
  // The band fits the space it has: long labels when wide, short ones when
  // narrower, and no grid when narrow, so nothing wraps or scatters.
  const fit = bandLayout(e.props.bodyColumns)
  const L = fit.isShort ? SHORT_LABELS : LONG_LABELS
  // Four equal columns, one topic each, two rows: activity, the 5-hour limit
  // over its reset time, the weekly limit over its reset time, then peak hour
  // over favorite model. Every cell is a dim label and a bold value, except
  // the reset times, which are grey and regular so the numbers come first.
  // The columns share the width equally with a gap between them, so both rows
  // line up and no cell runs into the next. A value that can't fit is cut with
  // an ellipsis instead of wrapping.
  // Near a limit, only its percent takes the colour: amber, or red near 100%.
  const warnings = limitWarnings(plan, warn)
  const levelOf = (kind: string) => warnings.find(w => w.kind === kind)?.level
  const cell = (key: string, label: string, value: string, opts: { color?: string; isQuiet?: boolean } = {}) => (
    <Box key={`band-${key}`} width={0} flexGrow={1} flexDirection="row" gap="xs" alignItems="center">
      <Text size="footnote" dimColor wrap="truncate-end">{label}</Text>
      <Text size="footnote" weight={opts.isQuiet ? 'regular' : 'semibold'} dimColor={opts.isQuiet} tabular wrap="truncate-end" color={opts.color}>{value}</Text>
    </Box>
  )
  const pctOf = (l: Limit | undefined) => (l ? `${Math.round(currentPercent(l))}%` : '-')
  const limitCell = (key: string, label: string, l: Limit | undefined, kind: string) =>
    cell(key, label, pctOf(l), { color: warnColor(levelOf(kind)) })
  const resetOf = (key: string, l: Limit | undefined) => {
    const r = l ? resetCell(l, fit.isShort) : undefined
    return cell(key, r ? r.label : fit.isShort ? 'Reset' : 'Resets', r ? r.value : '-', { isQuiet: true })
  }
  return (
    <Box flexDirection="row" width="100%" alignItems="center" gap="sm">
      {Svg && fit.showGrid && (
        <Svg
          source={heatmapSvg(s.perDayMsgs, 26, 6, true, s.perDayTokens)}
          alt={`Activity over the last 26 weeks: ${s.activeDays} active days`}
          width={181}
          height={48}
          isInteractive
        />
      )}
      <Box flexDirection="column" flexGrow={1} gap="xs">
        <Box flexDirection="row" width="100%" columnGap="lg">
          {cell('tokens', L.tokens, fmtNum(s.tokens.total))}
          {limitCell('five', L.five, five, 'five_hour')}
          {limitCell('week', L.week, week, 'seven_day')}
          {cell('peak', L.peak, fmtHour(s.peakHour))}
        </Box>
        <Box flexDirection="row" width="100%" columnGap="lg">
          {cell('streak', L.streak, `${s.currentStreak}d`)}
          {resetOf('five-reset', five)}
          {resetOf('week-reset', week)}
          {cell('favorite', L.favorite, fmtModel(s.favoriteModel))}
        </Box>
      </Box>
      <Box alignSelf="flex-start" flexDirection="column" alignItems="flex-end" gap="sm">
        {cut}
        <Button
          key="band-refresh"
          label={note ? '…' : '↻'}
          plain
          dimColor
          onPress={() => void refreshOrReload($)}
        />
      </Box>
    </Box>
  )
}

// resetsAt is an ISO 8601 time (older saves held unix epoch seconds); a window
// whose reset time has passed is empty again, so it shows 0% instead of the
// last number it was seen at.
export function resetMs(l: Limit): number | undefined {
  if (!l.resetsAt) return undefined
  const n = Number(l.resetsAt)
  if (Number.isFinite(n)) return n > 0 ? n * 1000 : undefined
  const ms = Date.parse(l.resetsAt)
  return Number.isNaN(ms) ? undefined : ms
}
export function currentPercent(l: Limit, now = Date.now()): number {
  const at = resetMs(l)
  return at !== undefined && at <= now ? 0 : l.percentUsed
}

type SavedLimits = { savedAt: number; list: Limit[] }

async function saveLimits($: EngineInterface, list: readonly Limit[]): Promise<void> {
  const kept = list.filter(l => l.kind === 'five_hour' || l.kind === 'seven_day').map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt }))
  if (kept.length === 0) return
  await update($, limits, () => kept)
  await $.store.set(LIMITS_KEY, { savedAt: Date.now(), list: kept } satisfies SavedLimits)
}

// The numbers any session saved most recently (sessions share the store), so
// a quiet session picks up what a busy one just learned.
async function loadLimits($: EngineInterface): Promise<void> {
  const saved = (await $.store.get(LIMITS_KEY)) as SavedLimits | Limit[] | undefined
  const list = Array.isArray(saved) ? saved : saved && Array.isArray(saved.list) ? saved.list : undefined
  if (list && list.length > 0) await update($, limits, () => list)
}

// Ask the app for the latest plan windows; fall back to the shared store.
// Runs every minute, so a window that resets clears its warning in time.
async function syncLimits($: EngineInterface): Promise<void> {
  try {
    const u = await $.session.usage()
    if (u.rateLimits.length > 0) {
      await saveLimits($, u.rateLimits)
      await checkWarnings($)
      return
    }
  } catch {
    // No usage from the app right now; use what another session saved.
  }
  await loadLimits($)
  await checkWarnings($)
}

// Raises a warning once per threshold per window: a closed band opens again
// when a limit first crosses a threshold, and not again for that threshold
// until its window resets or drops back below it. The band itself shows the
// warning whenever a limit is past a threshold.
async function checkWarnings($: EngineInterface): Promise<void> {
  try {
    const before = ((await $.store.get(WARNED_KEY)) ?? {}) as Announced
    const { fresh, announced } = announce(limitWarnings(await read($, limits), warn), before)
    if (JSON.stringify(announced) !== JSON.stringify(before)) await $.store.set(WARNED_KEY, announced)
    if (fresh.length > 0 && (await read($, isCut))) await openBand($)
  } catch {
    // A warning is a courtesy; a failed check must not break the limits.
  }
}

// A reset time as a clock time, with the weekday when it isn't today: "3:20 PM",
// "Tue 9:00 AM".
export const fmtClock = (ms: number, now = Date.now(), withDay = true): string => {
  const d = new Date(ms)
  const time = `${d.getHours() % 12 === 0 ? 12 : d.getHours() % 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`
  return !withDay || d.toDateString() === new Date(now).toDateString() ? time : `${DAYS[d.getDay()]} ${time}`
}

// A limit's reset as a grid cell: "Resets" + "3:20 PM" while the window
// counts, "New since" + "3:20 PM" once it has reset (short: "Reset", "New").
// A 5-hour window always resets within 5 hours, so it never needs a weekday.
export function resetCell(l: Limit, isShort: boolean, now = Date.now()): { label: string; value: string } | undefined {
  const at = resetMs(l)
  if (at === undefined) return undefined
  const isPast = at <= now
  return { label: isPast ? (isShort ? 'New' : 'New since') : (isShort ? 'Reset' : 'Resets'), value: fmtClock(at, now, l.kind !== 'five_hour') }
}

// ---- Warnings before a limit is reached ----
// At the warning threshold (80% unless changed in the plugin's options) a
// window turns amber with "close to limit"; at 95% it turns red with "almost at
// limit". Only the percentages Claude Code reports are used.

export const URGENT_AT = 95
export type WarnLevel = 'warn' | 'urgent'
export type WarnSettings = { isOn: boolean; warnAt: number }
export type LimitWarning = { kind: string; name: string; level: WarnLevel; percent: number; resetsAt?: number }
// Which level each window was last warned at, and in which window (its reset
// time), so a warning is raised once per threshold per window.
export type Announced = Record<string, { level: WarnLevel; window: number | null }>

export const DEFAULT_WARN: WarnSettings = { isOn: true, warnAt: 80 }
const LIMIT_NAMES: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' }

// The plugin's options as settings: an unusable threshold falls back to 80,
// and one at or above 95 leaves only the red state.
export function warnSettings(options: Readonly<Record<string, unknown>> = {}): WarnSettings {
  const raw = Number(options.warn_at)
  const warnAt = Number.isFinite(raw) && raw >= 1 && raw <= 100 ? raw : DEFAULT_WARN.warnAt
  return { isOn: options.warnings !== false, warnAt: Math.min(warnAt, URGENT_AT) }
}

export function warnLevel(percent: number, s: WarnSettings): WarnLevel | undefined {
  if (!s.isOn) return undefined
  return percent >= URGENT_AT ? 'urgent' : percent >= s.warnAt ? 'warn' : undefined
}

// The windows at or past a threshold right now, the most used first.
export function limitWarnings(list: readonly Limit[], s: WarnSettings, now = Date.now()): LimitWarning[] {
  const out: LimitWarning[] = []
  for (const l of list) {
    const name = LIMIT_NAMES[l.kind]
    if (!name) continue
    const percent = currentPercent(l, now)
    const level = warnLevel(percent, s)
    if (level) out.push({ kind: l.kind, name, level, percent, resetsAt: resetMs(l) })
  }
  return out.sort((a, b) => b.percent - a.percent)
}

export const warnText = (w: LimitWarning): string =>
  `${w.name} limit ${Math.round(w.percent)}% — ${w.level === 'urgent' ? 'almost at limit' : 'close to limit'}`

// The colour of a window's percent: amber past the threshold, red near 100%.
export const warnColor = (level: WarnLevel | undefined): 'warning' | 'error' | undefined =>
  level === 'urgent' ? 'error' : level === 'warn' ? 'warning' : undefined

const RANK: Record<WarnLevel, number> = { warn: 1, urgent: 2 }
// Two reset times a minute apart are the same window (the app can round them).
const sameWindow = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) < 60_000)

// Compares the warnings now with those already raised: a window that crossed a
// higher threshold, or a new window past one, is fresh; a window that dropped
// back below a threshold (or reset) is forgotten, so it can warn again later.
export function announce(warnings: readonly LimitWarning[], before: Announced): { fresh: LimitWarning[]; announced: Announced } {
  const announced: Announced = {}
  const fresh: LimitWarning[] = []
  for (const w of warnings) {
    const window = w.resetsAt ?? null
    const prev = before[w.kind]
    const isSame = prev !== undefined && sameWindow(prev.window, window)
    if (!isSame || RANK[w.level] > RANK[prev.level]) fresh.push(w)
    announced[w.kind] = { level: w.level, window }
  }
  return { fresh, announced }
}

// Close: the band becomes a blue line that shrinks into its centre (drawn by
// the window, see fold-line.tsx), then the ⁘ icon. Open: the line grows back.
async function closeBand($: EngineInterface): Promise<void> {
  if ((await read($, foldStep)) > 0) return
  await update($, foldRun, n => n + 1)
  await update($, foldStep, () => 1)
  const run = await read($, foldRun)
  $.clock.after(FOLD_MS + FOLD_GRACE_MS, () => void finishFold($, run).catch(() => {}))
}

async function openBand($: EngineInterface): Promise<void> {
  if ((await read($, foldStep)) > 0) return
  await update($, foldRun, n => n + 1)
  await update($, foldStep, () => 2)
  await update($, isCut, () => false)
  const run = await read($, foldRun)
  $.clock.after(FOLD_MS + FOLD_GRACE_MS, () => void finishFold($, run).catch(() => {}))
}

// Ends a fold once the window says its line finished (or the fallback timer
// fires): closing leaves the ⁘ icon, opening leaves the band. A stale run, from
// a fold already replaced, is ignored.
async function finishFold($: EngineInterface, run: number): Promise<void> {
  if ((await read($, foldRun)) !== run) return
  const step = await read($, foldStep)
  if (step === 1) await update($, isCut, () => true)
  if (step > 0) await update($, foldStep, () => 0)
}

async function drawFold($: EngineInterface, e: RenderInput<'AbovePrompt'>, step: number) {
  const elements = $.ui.resolve(e)
  const { Box, Text } = elements
  const run = await read($, foldRun)
  // Only the desktop app and the terminal draw a Client; VS Code and the mobile
  // apps refuse a tree with one, so they show a still line until the fold's
  // timer swaps in the icon or the band.
  if ((e.surface === 'desktop' || e.surface === 'terminal') && 'Client' in elements) {
    // The Client written plainly, as h("Client", { module }) with a fixed
    // module path, so the directory's checks can read which module it loads.
    const line = h('Client', { key: 'fold', module: './fold-line.tsx', props: { isClosing: step === 1, ms: FOLD_MS, run }, width: '100%' })
    return (
      <Box flexDirection="row" width="100%">
        {line}
      </Box>
    )
  }
  return <Text color="#5b93f0">━</Text>
}

export const register: Register = (on, options) => {
  warn = warnSettings(options)
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'usage-band', description: 'Show the usage band again and open the full usage card' })
    const saved = (await $.store.get(STORE_KEY)) as StatsData | undefined
    if (saved && saved.all) await update($, data, () => saved)
    await loadLimits($)
    void syncLimits($)
    // This desktop app draws no floating widgets (a widget request lands in the
    // right-hand dock), so no pane opens by itself; /usage-band shows the card.
    if ((await $.ui.panes()).some(p => p.id === PANE)) void $.ui.close({ id: PANE })
    loadedFingerprint = await codeFingerprint($)
    void refresh($)
    $.clock.every(REFRESH_EVERY_MS, () => void refreshSoon($))
    // Limits are cheap to read: check every minute, so a reset or another
    // session's newer numbers show up without a reply here.
    $.clock.every(LIMITS_EVERY_MS, () => void syncLimits($))
    return started
  })

  on('command.run', { command: 'usage-band' }, async $ => {
    await openBand($)
    await $.ui.open({ id: PANE, title: 'Usage' })
    void refresh($)
    return { text: 'Usage band shown, and the full card opened in a panel.' }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    void refreshSoon($)
    return done
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      await saveLimits($, e.rateLimits)
      await checkWarnings($)
    }
    return next(e)
  })

  on('ui.message', async ($, e) => {
    const data = e.data as { done?: unknown } | null
    if (e.element === 'fold' && data && typeof data.done === 'number') await finishFold($, data.done)
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const step = await read($, foldStep)
    if (step > 0) return drawFold($, e, step)
    if (await read($, isCut)) return drawIcon($, e)
    return drawBand($, e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => drawCard($, e))
}
