export type RangeKey = 'all' | 'd30' | 'd7'

export type RangeStats = {
  sessions: number
  messages: number
  activeDays: number
  spanDays: number
  longestSessionMs: number
  longestStreak: number
  currentStreak: number
  mostActiveDay: string | null
  favoriteModel: string | null
  peakHour: number | null
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number }
  models: { name: string; tokens: number }[]
  perDayMsgs: Record<string, number>
  perDayTokens?: Record<string, number>
  book: { name: string; times: number } | null
}

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

export type StatsData = {
  computedAt: number
  all: RangeStats
  d30: RangeStats
  d7: RangeStats
}

declare module 'claude-code' {
  interface PluginState {
    'usage-band': {
      data: StatsData | null
      range: RangeKey
      tab: 'overview' | 'models'
      status: string
      isCut: boolean
      foldStep: number
      foldRun: number
      limits: Limit[]
    }
  }
}
