# Usage band for Claude Code

A slim band above the message box that shows your Claude Code activity at a glance, in every session: your activity grid, total tokens, plan limits, streak, peak hour and favorite model.

![The usage band above the message box](docs/band.png)

*Pictures in this README show made-up example numbers. Your band shows your own.*

## What it shows

| Left | Right |
|---|---|
| A grid of the last 26 weeks, one square per day, shaded by how many messages you sent. Hover a square to see the date, messages and tokens for that day. | **Tokens** used all time · **5-hour limit** % · **Weekly, all models** % <br> **Streak** · **Peak hour** · **Favorite** model |

Click **Close** and the band folds into a blue line that shrinks away. A small blue ⁘ icon stays at the right, above the message box; click it and the line grows back into the band. Click **↻** under Close to recount right away; the band also refreshes by itself after your replies and every 10 minutes.

Type `/usage-band` to open the full stats card in a panel, with every number and a per-model breakdown:

![The full stats card](docs/full-card.png)

The numbers follow the same rules as Claude Code's own `/stats` screen, so the two agree. Each reply counts once, even when your logs hold several copies of it.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install usage-band --marketplace rasu1654/usage-band
```

From a shell:

```
claude plugin install usage-band --marketplace rasu1654/usage-band
```

In the Claude desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `rasu1654/usage-band`, then **Add plugin**.

Answer `y` to add the marketplace, then pick a scope. The band appears in each session after that.

## Requirements

- Claude Code with mod (hooks module) support.
- [Node.js](https://nodejs.org) on your PATH. The band runs a small Node script to count your usage.

## Privacy

Everything stays on your computer. The script reads your own session logs in `~/.claude/projects` and keeps a cache in `~/.claude/usage-band-cache.json`. Nothing is sent anywhere. The plan-limit percentages come from what Claude Code already reports after each reply.

The first count of a large history takes a few seconds. After that only changed files are read again.

## License

[MIT](LICENSE)
