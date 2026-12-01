import type { ClientModule } from 'claude-code'

// The fold, drawn inside the app window itself: a blue line across the band
// that shrinks into its centre (closing) or grows out of it (opening). It runs
// on the window's own frame clock, so every frame is drawn; a redraw from the
// hooks module travels to the window and back, and fast frames got merged.
//
// Each fold carries a run number, so a new fold restarts the line even when the
// window hands back the finished one. When the line finishes it posts
// { done: run }, and only then does the hooks module swap the band or the icon,
// so a fold is never cut short (the window starts drawing it a little late).
//
// The line is monospace `━`, one per column, and never wraps (truncate-end): in the normal
// font each `━` is wider than a column, and a full row of them wrapped to two.

type Props = { isClosing: boolean; ms: number; run: number }
type State = { run: number; progress: number }

const FRAME_MS = 16

// The timer of the fold now playing, so a new fold stops the old one.
let stopCurrent: (() => void) | undefined

const FoldLine: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  if (surface.state === undefined || surface.state.run !== props.run) {
    stopCurrent?.()
    let elapsed = 0
    const run = props.run
    surface.setState({ run, progress: 0 })
    const stop = surface.every(FRAME_MS, () => {
      elapsed += FRAME_MS
      const progress = Math.min(1, elapsed / props.ms)
      surface.setState({ run, progress })
      if (progress >= 1) {
        stop()
        surface.post({ done: run })
      }
    })
    stopCurrent = stop
  }
  const t = surface.state !== undefined && surface.state.run === props.run ? surface.state.progress : 0
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
  const share = props.isClosing ? 1 - eased : eased
  const cells = Math.max(1, Math.round(Math.max(surface.columns, 1) * share))
  return (
    <Box flexDirection="row" width="100%" justifyContent="center">
      <Text color="#5b93f0" mono wrap="truncate-end">{'━'.repeat(cells)}</Text>
    </Box>
  )
}

export default FoldLine
