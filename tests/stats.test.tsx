import { expect, test } from 'claude-code/testing'

import { countError, currentPercent, dayLevels, fmtDay, fmtDuration, fmtModel, fmtNum, heatmapSvg } from '../hooks/register'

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

test('the band shows the 5-hour and weekly limits', async ($, on) => {
  const LIMITS = [
    { kind: 'seven_day', percentUsed: 3, resetsAt: '2026-12-04T01:00:00Z' },
    { kind: 'five_hour', percentUsed: 23.4, resetsAt: '2026-12-01T11:20:00Z' },
  ]
  on('state.get', (_, e) =>
    e.key === 'data' ? { value: { value: DATA, version: 1 } }
      : e.key === 'limits' ? { value: { value: LIMITS, version: 1 } }
        : { value: { value: undefined, version: 0 } })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^5-hour limit\s*$/ }))?.text?.trim()).toBe('5-hour limit')
  expect((await ui.find({ type: 'Text', text: /^Weekly, all models\s*$/ }))?.text?.trim()).toBe('Weekly, all models')
  expect((await ui.find({ type: 'Text', text: /23%$/ })) !== undefined).toBe(true)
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
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify(DATA), stderr: '' } }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.usage', () => ({ value: { rateLimits: [] } }))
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

test('days that used more tokens than usual are darker', () => {
  const msgs = { '2026-11-01': 50, '2026-11-02': 50, '2026-11-03': 50, '2026-11-04': 50 }
  const tokens = { '2026-11-01': 1_000, '2026-11-02': 20_000, '2026-11-03': 300_000, '2026-11-04': 4_000_000 }
  const level = dayLevels(msgs, tokens)
  // Same messages every day, so only tokens can tell them apart.
  expect([level('2026-11-01'), level('2026-11-02'), level('2026-11-03'), level('2026-11-04')]).toEqual([1, 2, 3, 4])
  expect(level('2026-11-05')).toBe(0)
})

test('without token counts the shading falls back to messages', () => {
  const level = dayLevels({ '2026-11-01': 1, '2026-11-02': 9 })
  expect(level('2026-11-02')).toBeGreaterThan(level('2026-11-01'))
})
