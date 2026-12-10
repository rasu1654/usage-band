import { expect, test } from 'claude-code/testing'

import { announce, countError, counterCommands, currentPercent, dayShades, fmtDay, fmtDuration, fmtModel, fmtNum, heatmapSvg, limitWarnings, resetCell, shadeColor, warnSettings, warnText } from '../hooks/register'
import type { Announced } from '../hooks/register'

const PANE = {
  plugin: 'usage-band',
  component: 'Pane',
  requestId: 'usage-band',
  props: {
    title: 'Stats',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const range = {
  sessions: 186, messages: 22402, activeDays: 115, spanDays: 174,
  longestSessionMs: 533520000, longestStreak: 12, currentStreak: 12,
  mostActiveDay: '2026-11-24', favoriteModel: 'claude-opus-5-5', peakHour: 15,
  tokens: { input: 310000, output: 9800000, cacheRead: 2300000000, cacheWrite: 94000000, total: 2404110000 },
  models: [{ name: 'claude-opus-5-5', tokens: 1.3e9 }, { name: 'claude-sonnet-5', tokens: 1.1e9 }],
  perDayMsgs: { '2026-11-24': 560, '2026-11-30': 40 },
  book: { name: 'Frankenstein', times: 101 },
}
const DATA = { computedAt: 0, all: range, d30: range, d7: range }

test('numbers, times and models are formatted as expected', () => {
  expect(fmtNum(2404110000)).toBe('2.4B')
  expect(fmtNum(1100000)).toBe('1.1M')
  expect(fmtDuration(533520000)).toBe('6d 4h')
  expect(fmtModel('claude-sonnet-5')).toBe('Sonnet 5')
  expect(fmtModel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(fmtModel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(fmtDay('2026-11-24')).toBe('Nov 24')
  expect(heatmapSvg(range.perDayMsgs).startsWith('<svg')).toBe(true)
})

test('a failed count gives a plain message with no file paths', () => {
  const missing = countError(new Error('spawn node ENOENT C:/Users/someone/.claude/plugins/x'))
  expect(missing.includes('Node.js')).toBe(true)
  expect(missing.includes('Users')).toBe(false)
  expect(countError(new Error('SyntaxError at /home/someone/.claude/x.json')).includes('home')).toBe(false)
})

test('the pane shows the stored numbers', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : { value: { value: undefined, version: 0 } }))

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^Opus 5\.5$/ }))?.text).toBe('Opus 5.5')
    expect((await ui.find({ type: 'Text', text: /^6d 4h$/ }))?.text).toBe('6d 4h')
    expect((await ui.find({ type: 'Text', text: /^115\/174$/ }))?.text).toBe('115/174')
    await ui.unmount()
  }
})

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  requestId: 'band',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 140, scroll: { offset: 0, bodyRows: 11 }, view: {} },
} as const

test('the band above the message box shows the grid and key numbers', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : { value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^2\.4B$/ }))?.text).toBe('2.4B')
  expect((await ui.find({ type: 'Text', text: /^12d$/ }))?.text).toBe('12d')
  expect(await ui.find({ type: 'Text', text: /^186$/ })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /^115\/174$/ })).toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'band-refresh' })) !== undefined).toBe(true)
  await ui.unmount()
})

// Reset times as Claude Code reports them (ISO 8601), counted from now.
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

test('the band shows the 5-hour and weekly limits', async ($, on) => {
  const LIMITS = [
    { kind: 'seven_day', percentUsed: 3, resetsAt: inHours(72) },
    { kind: 'five_hour', percentUsed: 23.4, resetsAt: inHours(2) },
  ]
  on('state.get', (_, e) =>
    e.key === 'data' ? { value: { value: DATA, version: 1 } }
      : e.key === 'limits' ? { value: { value: LIMITS, version: 1 } }
        : { value: { value: undefined, version: 0 } })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^5-hour limit\s*$/ }))?.text?.trim()).toBe('5-hour limit')
  expect((await ui.find({ type: 'Text', text: /^Weekly, all models\s*$/ }))?.text?.trim()).toBe('Weekly, all models')
  // Each limit over its own reset time, label and value like every other cell.
  expect((await ui.find({ type: 'Text', text: /^23%$/ })) !== undefined).toBe(true)
  expect((await ui.findAll({ type: 'Text', text: /^Resets$/ })).length).toBe(2)
  expect((await ui.find({ type: 'Text', text: /^(\w{3} )?\d{1,2}:\d\d [AP]M$/ })) !== undefined).toBe(true)
  // Far from both limits: no warning colour.
  expect((await ui.find({ type: 'Text', text: /^23%$/ }))?.props.color).toBe(undefined)
  await ui.unmount()
})

test('Cut hides the band', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : e.key === 'isCut' ? { value: { value: true, version: 1 } } : { value: { value: undefined, version: 0 } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^186$/ })).toBe(undefined)
  await ui.unmount()
})

test('a closed band leaves only the blue reopen icon', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : e.key === 'isCut' ? { value: { value: true, version: 1 } } : { value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Button', key: 'band-open' })) !== undefined).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^2\.4B$/ })).toBe(undefined)
  await ui.unmount()
})

test('while folding, the band shows the fold line, not the numbers', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : e.key === 'foldStep' ? { value: { value: 1, version: 1 } } : { value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Client' })) !== undefined).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^2\.4B$/ })).toBe(undefined)
  await ui.unmount()
})

test('the fold line shrinks into the centre frame by frame', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : e.key === 'foldStep' ? { value: { value: 1, version: 1 } } : { value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 1, in: 'fold' })
  const len = async () => ((await ui.find({ type: 'Text', text: /━/, in: 'fold' }))?.text ?? '').length
  await ui.advance(0)
  const first = await len()
  await ui.advance(350)
  const middle = await len()
  await ui.advance(400)
  const last = await len()
  expect(first > 90).toBe(true)
  expect(middle < first && middle > last).toBe(true)
  expect(last).toBe(1)
  await ui.unmount()
})

test('a second fold plays from the start, not from the finished first', async ($, on) => {
  let run = 1
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : e.key === 'foldStep' ? { value: { value: 1, version: 1 } } : e.key === 'foldRun' ? { value: { value: run, version: run } } : { value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 1, in: 'fold' })
  const len = async () => ((await ui.find({ type: 'Text', text: /━/, in: 'fold' }))?.text ?? '').length
  await ui.advance(800)
  expect(await len()).toBe(1)
  run = 2
  await ui.redraw()
  await ui.advance(0)
  expect((await len()) > 90).toBe(true)
  await ui.unmount()
})

test('a narrow band uses short labels and drops the grid instead of wrapping', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : { value: { value: undefined, version: 0 } }))
  const narrow = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 60 }, surface: 'desktop' })
  expect((await narrow.find({ type: 'Text', text: /^5h$/ }))?.text).toBe('5h')
  expect(await narrow.find({ type: 'Text', text: /^5-hour limit$/ })).toBe(undefined)
  expect(await narrow.find({ type: 'Svg' })).toBe(undefined)
  await narrow.unmount()
  const medium = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 100 }, surface: 'desktop' })
  expect((await medium.find({ type: 'Text', text: /^Week$/ }))?.text).toBe('Week')
  expect((await medium.find({ type: 'Svg' })) !== undefined).toBe(true)
  await medium.unmount()
})

test('↻ reloads the plugins when the mod changed on disk, and only recounts when it did not', async ($, on) => {
  let mtime = 1000
  const ran: string[] = []
  on('state.get', (_, e) => (e.key === 'data' ? { value: { value: DATA, version: 1 } } : { value: { value: undefined, version: 0 } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }))
  on('command.register', () => ({ value: { command: 'usage-band' } }))
  on('command.run', (_, e) => { ran.push(e.command); return { text: '' } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify(DATA), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { rateLimits: [], startedAt: 0, context: { window: 200000 } } }))
  on('ui.panes', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 0 }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'band-refresh' })
  expect(ran.includes('reload-plugins')).toBe(false)
  mtime = 2000
  await ui.press({ key: 'band-refresh' })
  expect(ran.includes('reload-plugins')).toBe(true)
  await ui.unmount()
})

test('with nothing counted yet it says so', async ($, on) => {
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('Loading your stats…')
  await ui.unmount()
})

test('a plan window whose reset time has passed shows 0%, not its old number', () => {
  const now = 1_800_000_000_000
  const past = String(now / 1000 - 60)
  const future = String(now / 1000 + 3600)
  expect(currentPercent({ kind: 'five_hour', percentUsed: 91, resetsAt: past }, now)).toBe(0)
  expect(currentPercent({ kind: 'five_hour', percentUsed: 5, resetsAt: future }, now)).toBe(5)
  expect(currentPercent({ kind: 'seven_day', percentUsed: 59 }, now)).toBe(59)
})

test('the heaviest day is the darkest, and each day is shaded by its own tokens', () => {
  const msgs = { '2026-11-01': 50, '2026-11-02': 50, '2026-11-03': 50, '2026-11-04': 50, '2026-11-06': 3 }
  const tokens = { '2026-11-01': 40_000, '2026-11-02': 1_000_000, '2026-11-03': 1_000_000, '2026-11-04': 4_000_000 }
  const shade = dayShades(msgs, tokens)
  // Same messages every day, so only tokens can tell them apart.
  expect(shade('2026-11-04')).toBe(1)
  expect(shade('2026-11-02')).toBe(0.5)
  // Equal days get the same shade: no ranking between them.
  expect(shade('2026-11-03')).toBe(shade('2026-11-02'))
  expect(Math.round(shade('2026-11-01')! * 100)).toBe(10)
  // No use: grey. Messages without a token count: the lightest blue.
  expect(shade('2026-11-05')).toBe(undefined)
  expect(shade('2026-11-06')).toBe(0)
  // A heavier day outside the grid doesn't make the days in it lighter.
  expect(dayShades(msgs, { ...tokens, '2026-01-01': 90_000_000 }, ['2026-11-02', '2026-11-04'])('2026-11-04')).toBe(1)
})

test('shades run from light blue to dark blue, and an unused day is grey', () => {
  expect(shadeColor(0)).toBe('#a9c8fa')
  expect(shadeColor(0.5)).toBe('#5b93f0')
  expect(shadeColor(1)).toBe('#1e4f9c')
  expect(shadeColor(undefined)).toBe('#808080')
})

test('without token counts the shading falls back to messages', () => {
  const shade = dayShades({ '2026-11-01': 1, '2026-11-02': 9 })
  expect(shade('2026-11-02')).toBe(1)
  expect(shade('2026-11-01')!).toBeLessThan(shade('2026-11-02')!)
})

// ---- Warnings before a limit ----

const ON = warnSettings({})
const fiveAt = (percentUsed: number, resetsAt = inHours(2)) => ({ kind: 'five_hour', percentUsed, resetsAt })
const weekAt = (percentUsed: number, resetsAt = inHours(72)) => ({ kind: 'seven_day', percentUsed, resetsAt })

test('crossing 80% gives an amber warning that names the limit', () => {
  expect(limitWarnings([fiveAt(79.9), weekAt(10)], ON)).toEqual([])
  const [five] = limitWarnings([fiveAt(80), weekAt(10)], ON)
  expect(five?.level).toBe('warn')
  expect(warnText(five!)).toBe('5-hour limit 80% — close to limit')
  const [week] = limitWarnings([fiveAt(10), weekAt(84.6)], ON)
  expect(week?.kind).toBe('seven_day')
  expect(warnText(week!)).toBe('Weekly limit 85% — close to limit')
})

test('crossing 95% gives the red warning, and both limits are named when both are near', () => {
  const both = limitWarnings([fiveAt(81), weekAt(96)], ON)
  expect(both.map(w => [w.kind, w.level])).toEqual([['seven_day', 'urgent'], ['five_hour', 'warn']])
  expect(warnText(both[0]!)).toBe('Weekly limit 96% — almost at limit')
})

test('a warning is raised once per threshold per window, not on every refresh', () => {
  const first = announce(limitWarnings([fiveAt(82)], ON), {})
  expect(first.fresh.map(w => w.level)).toEqual(['warn'])
  // Later refreshes in the same window, still amber: nothing new.
  const again = announce(limitWarnings([fiveAt(88)], ON), first.announced)
  expect(again.fresh).toEqual([])
  // Crossing 95% in that window is new, once.
  const red = announce(limitWarnings([fiveAt(95.5)], ON), again.announced)
  expect(red.fresh.map(w => w.level)).toEqual(['urgent'])
  expect(announce(limitWarnings([fiveAt(99)], ON), red.announced).fresh).toEqual([])
})

test('after a window resets, the warning clears and can be raised again', () => {
  const resetsAt = new Date(Date.now() + 60_000).toISOString()
  const warned = announce(limitWarnings([fiveAt(90, resetsAt)], ON), {}).announced
  // The reset time passes: the window reads 0%, the warning clears.
  const later = Date.now() + 120_000
  const cleared = announce(limitWarnings([fiveAt(90, resetsAt)], ON, later), warned)
  expect(cleared.fresh).toEqual([])
  expect(cleared.announced).toEqual({} as Announced)
  // The new window climbs past 80%: raised again.
  expect(announce(limitWarnings([fiveAt(81, inHours(5))], ON), cleared.announced).fresh.length).toBe(1)
  // A new window already past 80% when first seen is raised too.
  expect(announce(limitWarnings([fiveAt(83, inHours(5))], ON), warned).fresh.length).toBe(1)
})

test('the threshold can be changed or warnings turned off', () => {
  expect(warnSettings({})).toEqual({ isOn: true, warnAt: 80 })
  expect(limitWarnings([fiveAt(72)], warnSettings({ warn_at: 70 }))[0]?.level).toBe('warn')
  expect(limitWarnings([fiveAt(97)], warnSettings({ warnings: false }))).toEqual([])
  // A threshold past 95 leaves only the red state; nonsense falls back to 80.
  expect(warnSettings({ warn_at: 99 }).warnAt).toBe(95)
  expect(warnSettings({ warn_at: 'x' }).warnAt).toBe(80)
})

test('a reset time is its own grid cell: when the new limit comes', () => {
  const now = new Date(2026, 11, 9, 14, 0).getTime()
  const at = new Date(2026, 11, 9, 15, 20).toISOString()
  const five = { kind: 'five_hour', percentUsed: 23.4, resetsAt: at }
  expect(resetCell(five, false, now)).toEqual({ label: 'Resets', value: '3:20 PM' })
  expect(resetCell(five, true, now)).toEqual({ label: 'Reset', value: '3:20 PM' })
  const after = new Date(2026, 11, 9, 16, 0).getTime()
  expect(resetCell(five, false, after)).toEqual({ label: 'New since', value: '3:20 PM' })
  expect(resetCell(five, true, after)).toEqual({ label: 'New', value: '3:20 PM' })
  // The 5-hour reset is always within 5 hours: just the time, even past
  // midnight. The weekly one shows its weekday when it isn't today.
  expect(resetCell({ ...five, resetsAt: new Date(2026, 11, 10, 1, 30).toISOString() }, false, now)?.value).toBe('1:30 AM')
  expect(resetCell({ kind: 'seven_day', percentUsed: 3, resetsAt: new Date(2026, 11, 12, 9, 0).toISOString() }, false, now)?.value).toBe('Sat 9:00 AM')
  // No reset time, no cell.
  expect(resetCell({ kind: 'five_hour', percentUsed: 5 }, false, now)).toBe(undefined)
})

const withLimits = (list: unknown[]) => (_: unknown, e: { key: string }) =>
  e.key === 'data' ? { value: { value: DATA, version: 1 } }
    : e.key === 'limits' ? { value: { value: list, version: 1 } }
      : { value: { value: undefined, version: 0 } }

test('near a limit only its percent turns amber or red, and the reset row stays quiet', async ($, on) => {
  on('state.get', withLimits([fiveAt(84), weekAt(96)]))
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /^84%$/ }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: /^96%$/ }))?.props.color).toBe('error')
    // The reset times are grey and regular, never coloured.
    const times = await ui.findAll({ type: 'Text', text: /^(\w{3} )?\d{1,2}:\d\d [AP]M$/ })
    expect(times.length).toBe(2)
    expect(times.every(t => t.props.dimColor === true && t.props.weight === 'regular' && t.props.color === undefined)).toBe(true)
    // No dot and no extra row of words: the band stays two rows.
    expect(await ui.find({ type: 'Text', text: '●' })).toBe(undefined)
    expect(await ui.find({ type: 'Text', text: /close to limit|almost at limit/ })).toBe(undefined)
    await ui.unmount()
  }
})

test('a closed band icon takes the colour and names the limit', async ($, on) => {
  on('state.get', (_, e) => (e.key === 'isCut' ? { value: { value: true, version: 1 } } : withLimits([fiveAt(84), weekAt(96)])(_, e)))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Button', key: 'band-open' }))?.props.label).toBe('Open usage band: Weekly limit 96% — almost at limit')
  expect((await ui.find({ type: 'Text', text: '⁘' }))?.props.color).toBe('error')
  await ui.unmount()
})

test('with warnings turned off the band looks as before', { options: { warnings: false } }, async ($, on) => {
  on('state.get', withLimits([fiveAt(84), weekAt(96)]))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^84%$/ }))?.props.color).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /^96%$/ }))?.props.color).toBe(undefined)
  await ui.unmount()
})

test('the full card shows the limits, their reset times and the warning', async ($, on) => {
  on('state.get', withLimits([fiveAt(91), weekAt(12)]))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^91%$/ }))?.props.color).toBe('warning')
  expect((await ui.find({ type: 'Text', text: /^12%$/ }))?.props.color).toBe(undefined)
  expect((await ui.findAll({ type: 'Text', text: /^Resets$/ })).length).toBe(2)
  expect((await ui.find({ type: 'Text', text: '5-hour limit' })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: 'close to limit' })) !== undefined).toBe(true)
  await ui.unmount()
})

test('a closed band opens again when a limit first crosses a threshold, once per threshold', async ($, on) => {
  const store = new Map<string, unknown>()
  let cut = true
  // The test holds whether the band is closed, and lets each fold finish at
  // once (the fold's own timer is not running here).
  const cells: Record<string, { value: unknown; version: number }> = { isCut: { value: true, version: 1 }, foldStep: { value: 0, version: 1 } }
  on('state.get', (_, e, next) => { const cell = cells[e.key]; return cell ? { value: cell } : next(e) })
  on('state.set', (_, e, next) => {
    const cell = cells[e.key]
    if (!cell) return next(e)
    cell.value = e.key === 'foldStep' ? 0 : e.value
    cell.version++
    if (e.key === 'isCut') cut = e.value as boolean
    return { value: { isSet: true, version: cell.version } }
  })
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('clock.after', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  // New limit numbers from Claude Code, as each reply reports them.
  const measure = (rateLimits: unknown[]) =>
    $.session.measure({ rateLimits, changed: ['rateLimits'], context: { used: 0, total: 1, percent: 0 } } as never)
  const window = inHours(2)

  // Below 80%: the closed band stays closed.
  await measure([fiveAt(50, window)])
  expect(cut).toBe(true)
  expect(store.get('warned') ?? {}).toEqual({})

  // Past 80%: it opens again, and the 5-hour window is marked as warned.
  await measure([fiveAt(83, window)])
  expect(cut).toBe(false)
  expect((store.get('warned') as Announced).five_hour?.level).toBe('warn')

  // Closed again, same window, still amber: it stays closed.
  cut = true
  cells.isCut!.value = true
  await measure([fiveAt(89, window)])
  expect(cut).toBe(true)

  // Past 95% in that window: it opens once more.
  await measure([fiveAt(96, window)])
  expect(cut).toBe(false)
  expect((store.get('warned') as Announced).five_hour?.level).toBe('urgent')
})

// ---- Every device: each surface the band can be drawn on, at every width ----

const SURFACES = ['desktop', 'terminal', 'vscode', 'mobile'] as const
const WIDTHS = [30, 50, 79, 80, 119, 120, 200]
// A brand-new user: nothing counted yet.
const EMPTY_RANGE = {
  ...range, sessions: 0, messages: 0, activeDays: 0, spanDays: 0, longestSessionMs: 0, longestStreak: 0, currentStreak: 0,
  mostActiveDay: null, favoriteModel: null, peakHour: null,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, models: [], perDayMsgs: {}, perDayTokens: {}, book: null,
}
const EMPTY = { computedAt: 0, all: EMPTY_RANGE, d30: EMPTY_RANGE, d7: EMPTY_RANGE }
const stateOf = (cells: Record<string, unknown>) => (_: unknown, e: { key: string }) =>
  e.key in cells ? { value: { value: cells[e.key], version: 1 } } : { value: { value: undefined, version: 0 } }
const CASES: [string, Record<string, unknown>][] = [
  ['loading', {}],
  ['new user', { data: EMPTY }],
  ['open', { data: DATA, limits: [fiveAt(23), weekAt(31)] }],
  ['near limits', { data: DATA, limits: [fiveAt(84), weekAt(96)] }],
  // Older engines report the reset as epoch seconds; one already past means a new limit.
  ['reset passed', { data: DATA, limits: [{ kind: 'five_hour', percentUsed: 70, resetsAt: String(Date.now() / 1000 - 60) }, weekAt(5)] }],
  ['closed', { data: DATA, limits: [fiveAt(96)], isCut: true }],
  ['folding', { data: DATA, foldStep: 1 }],
]

for (const [name, cells] of CASES) {
  test(`the band draws on every surface and width: ${name}`, async ($, on) => {
    on('state.get', stateOf(cells))
    for (const surface of SURFACES) {
      for (const bodyColumns of WIDTHS) {
        const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface })
        const drawn = JSON.stringify(await ui.drawn())
        // Never a raw value leaking through: no NaN, undefined or Invalid Date.
        expect(/NaN|undefined|Invalid/.test(drawn)).toBe(false)
        await ui.unmount()
      }
    }
  })
}

test('the full card draws on every surface and width, for a new user and a busy one', async ($, on) => {
  let shown: unknown = EMPTY
  on('state.get', (_, e) => stateOf({ data: shown, limits: [fiveAt(84), weekAt(31)] })(_, e))
  for (const data of [EMPTY, DATA]) {
    shown = data
    for (const surface of SURFACES) {
      for (const bodyColumns of [30, 60, 100]) {
        const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface })
        expect(/NaN|undefined|Invalid/.test(JSON.stringify(await ui.drawn()))).toBe(false)
        await ui.unmount()
      }
    }
  }
})

test('a new user grid is all grey and never divides by zero', () => {
  const svg = heatmapSvg({}, 26, 13, false, {})
  expect(svg.includes('NaN')).toBe(false)
  // Every day square is the grey of a day without use.
  expect(/<rect[^>]*fill="#(?!808080)/.test(svg)).toBe(false)
})

test('without Node.js the count runs on Bun or Deno, and says so when none is installed', async ($, on) => {
  let installed = ['deno']
  const tried: string[] = []
  on('state.get', (_, e, next) => next(e))
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: 1, isLink: false } }))
  on('command.register', () => ({ value: { command: 'usage-band' } }))
  on('process.run', (_, e) => {
    const tool = e.argv[0] as string
    tried.push(tool)
    // As the engine does when a program can't start: the call rejects.
    if (!installed.includes(tool)) return { deny: `spawn ${tool} ENOENT` }
    return { value: { exitCode: 0, stdout: JSON.stringify(DATA), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // A new user's empty numbers saved from before, so the band (and ↻) is drawn.
  on('store.get', (_, e) => ({ value: e.key === 'warned' ? undefined : EMPTY }))
  on('store.set', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { rateLimits: [], startedAt: 0, context: { window: 200000 } } }))
  on('ui.panes', () => ({ value: [] }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 0 }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'band-refresh' })
  // Node and Bun missing: Deno counted, and the band shows the numbers.
  expect(tried.slice(0, 3)).toEqual(['node', 'bun', 'deno'])
  expect((await ui.find({ type: 'Text', text: /^2\.4B$/ }))?.text).toBe('2.4B')
  // None installed: the band keeps the last numbers, and the card says why.
  installed = []
  await ui.press({ key: 'band-refresh' })
  await ui.unmount()
  const card = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await card.find({ type: 'Text', text: /no Node\.js, Bun or Deno found/ })) !== undefined).toBe(true)
  await card.unmount()
  // Deno is given only what the counter needs: reading the logs, its cache, HOME.
  expect(counterCommands('c.mjs')[2]).toEqual(['deno', 'run', '--allow-read', '--allow-write', '--allow-env', '--allow-sys', 'c.mjs'])
})
