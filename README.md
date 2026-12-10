# Usage band for Claude Code

A slim band above the message box that shows your Claude Code activity at a glance, in every session: your activity grid, total tokens, plan limits, streak, peak hour and favorite model.

![The usage band above the message box](docs/band.png)

*Pictures in this README show made-up example numbers. Your band shows your own.*

## What it shows

| Left | Right |
|---|---|
| A grid of the last 26 weeks, one square per day, shaded by that day's own tokens: your heaviest day in the grid is the darkest blue, and the fewer tokens a day used, the lighter it is. Hover a square to see the date, messages and tokens for that day. | Four columns, two rows: **Tokens** over **Streak** · **5-hour limit** % over when it resets · **Weekly, all models** % over when it resets · **Peak hour** over **Favorite** model |

Each limit's reset time, in grey under it, says when your new limit comes: **Resets 3:20 PM** while the window counts, then **New since 3:20 PM** once it has reset. The 5-hour limit always resets within five hours, so it shows just the time; the weekly one adds the weekday, as in **Resets Sat 9:00 AM**.

Click **Close** and the band folds into a blue line that shrinks away. A small blue ⁘ icon stays at the right, above the message box; click it and the line grows back into the band. Click **↻** under Close to recount right away. If the band's files were updated since the session started (say, after `claude plugin update`), ↻ also reloads the plugins so the session you're working in picks up the new version, with no new session needed. The band also refreshes its numbers by itself after your replies and every 10 minutes.

Type `/usage-band` to open the full stats card in a panel, with every number and a per-model breakdown:

![The full stats card](docs/full-card.png)

The card also lists both plan limits, each with its reset time on its own line, and any warning below them.

## Warnings

The band warns you before you reach a limit, inside the band itself: no popup, no sound.

| When | What you see |
|---|---|
| A limit reaches **80%** | That limit's % turns **amber**: **5-hour limit 84%** |
| A limit reaches **95%** | Its % turns **red**: **Weekly, all models 96%** |
| Both limits are near | Each one takes its own colour |
| The band is closed | The ⁘ icon turns amber or red, and its tooltip names the limit (`Weekly limit 96% — almost at limit`). The first time a limit crosses 80% (and again at 95%), the band opens once so you see it |

The band stays two rows, and nothing but the percent changes colour. The `/usage-band` card spells the warning out, for example **● 5-hour limit almost at limit**.

Each warning is raised once per threshold in each window. After the window resets, or if usage drops back below the threshold, the warning clears and can come back next time. Like the percentages, the warnings use only the plan-limit numbers Claude Code already reports.

**Change the threshold or turn warnings off:** the plugin has two settings, `Limit warnings` (on or off) and `Warning threshold (%)` (default 80). Change them in Claude Code's config menu (`/config`, under usage-band), or in `~/.claude/settings.json`:

```json
"pluginConfigs": {
  "usage-band": { "options": { "warnings": true, "warn_at": 70 } }
}
```

The red state always starts at 95%. A threshold of 95 or more leaves only the red state.

The numbers aim to match what Claude Code's `/stats` screen shows. Each reply counts once, even when your logs hold several copies of it. The "more tokens than" books are well-known public-domain works, sized by our own rough estimate (word count × 1.33).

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

## Turn it off for a while

- **For this session only:** click **Close**. The band folds into a small ⁘ icon; click the icon to bring it back. The next session shows the band again.
- **For a while, in every session:** disable the plugin. It stays installed, and your counts are kept.
  - In a Claude Code terminal session: `/plugin disable usage-band`
  - From a shell: `claude plugin disable usage-band`
  - In the Claude desktop app: click **+** next to the prompt box, then **Plugins**, and switch usage-band off.

  To turn it back on: `/plugin enable usage-band` or `claude plugin enable usage-band`.
- **For good:** `claude plugin uninstall usage-band`. To leave nothing behind, also delete `~/.claude/usage-band-cache.json`.

## Requirements

- Claude Code with mod (hooks module) support, on Windows, macOS or Linux.
- [Node.js](https://nodejs.org) on your PATH, or else [Bun](https://bun.sh) or [Deno](https://deno.com). The band runs a small script to count your usage, with the first of the three it finds.

It draws in the Claude desktop app, the terminal, VS Code and the mobile apps, in light or dark mode and at any window width: in a narrow window the labels shorten, and below 80 columns the grid steps aside for the numbers. VS Code and the mobile apps close the band without the fold animation.

## What runs and why

The band runs **one program**, as `node <plugin folder>/scripts/count.mjs`. Without Node.js it uses `bun` instead, or `deno run` with only read, write, environment and system-info permissions. Nothing else is started, and no package is installed or downloaded.

- **Why a script:** a mod can't read thousands of log files quickly by itself. The script does the counting and prints one small summary back to the band.
- **When it runs:** when a session starts, after Claude's replies (at most once a minute), every 10 minutes while a session is open, and when you press **↻**.
- **What it sends:** nothing, anywhere. It makes no network requests. Its only output is the summary it prints to the band and the cache file described below.

What the band hooks in Claude Code, and why:

| Hook | What it does |
|---|---|
| Session start | Loads the last counts, starts a count, sets the 10-minute refresh, and notes the band's file times so ↻ can spot an update. |
| `/usage-band` command | Shows the band again and opens the full card in a panel. |
| Turn complete | Recounts after Claude replies (at most once a minute). It doesn't read or change the reply. |
| Session measure | Reads the 5-hour and weekly plan-limit percentages and reset times Claude Code already reports, and checks them against the warning threshold. |
| Drawing above the message box | Draws the band. It doesn't change anything else on screen. |
| Messages from its own fold line | The fold animation tells the band when it has finished. |

## Privacy

Everything stays on your computer. Nothing is sent anywhere: the band makes no network requests.

- **What it reads:** your own Claude Code session logs in `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects` if you moved your Claude folder).
- **What it keeps:** only counts, never what you or Claude wrote. For each reply: its time, the model's name, the token numbers and the message's id. For each log file: its path, size and last-change time, so later counts skip files that haven't changed. These go into one cache file, `~/.claude/usage-band-cache.json`. File paths include your project folder names, so the cache stays on your computer and is never shared. Delete it any time; the band rebuilds it.
- **What runs:** one small script, `scripts/count.mjs` (on Node.js, Bun or Deno), started by the band on your computer. It reads the files above and writes only that cache file.
- **Plan limits:** the 5-hour and weekly percentages and reset times come from what Claude Code already reports. The band checks them every minute, picks up newer numbers from your other sessions, and shows 0% once a window has reset. To raise each warning only once, it also keeps which threshold each window was last warned at (a level and a reset time, nothing else), in Claude Code's own plugin storage.

The first count of a large history takes a few seconds. After that only changed files are read again.

## License

[MIT](LICENSE)
