# Usage band for Claude Code

A slim band above the message box that shows your Claude Code activity at a glance, in every session: your activity grid, total tokens, plan limits, streak, peak hour and favorite model.

![The usage band above the message box](docs/band.png)

*Pictures in this README show made-up example numbers. Your band shows your own.*

## What it shows

| Left | Right |
|---|---|
| A grid of the last 26 weeks, one square per day: the more tokens you used that day compared with your usual day, the darker its blue. Hover a square to see the date, messages and tokens for that day. | **Tokens** used all time · **5-hour limit** % · **Weekly, all models** % <br> **Streak** · **Peak hour** · **Favorite** model |

Click **Close** and the band folds into a blue line that shrinks away. A small blue ⁘ icon stays at the right, above the message box; click it and the line grows back into the band. Click **↻** under Close to recount right away. If the band's files were updated since the session started (say, after `claude plugin update`), ↻ also reloads the plugins so the session you're working in picks up the new version, with no new session needed. The band also refreshes its numbers by itself after your replies and every 10 minutes.

Type `/usage-band` to open the full stats card in a panel, with every number and a per-model breakdown:

![The full stats card](docs/full-card.png)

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

- Claude Code with mod (hooks module) support.
- [Node.js](https://nodejs.org) on your PATH. The band runs a small Node script to count your usage.

## What runs and why

The band runs **one program: Node.js**, as `node <plugin folder>/scripts/count.mjs`. Nothing else is started, and no package is installed or downloaded.

- **Why Node:** a mod can't read thousands of log files quickly by itself. The script does the counting and prints one small summary back to the band.
- **When it runs:** when a session starts, after Claude's replies (at most once a minute), every 10 minutes while a session is open, and when you press **↻**.
- **What it sends:** nothing, anywhere. It makes no network requests. Its only output is the summary it prints to the band and the cache file described below.

What the band hooks in Claude Code, and why:

| Hook | What it does |
|---|---|
| Session start | Loads the last counts, starts a count, sets the 10-minute refresh, and notes the band's file times so ↻ can spot an update. |
| `/usage-band` command | Shows the band again and opens the full card in a panel. |
| Turn complete | Recounts after Claude replies (at most once a minute). It doesn't read or change the reply. |
| Session measure | Reads the 5-hour and weekly plan-limit percentages Claude Code already reports. |
| Drawing above the message box | Draws the band. It doesn't change anything else on screen. |
| Messages from its own fold line | The fold animation tells the band when it has finished. |

## Privacy

Everything stays on your computer. Nothing is sent anywhere: the band makes no network requests.

- **What it reads:** your own Claude Code session logs in `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects` if you moved your Claude folder).
- **What it keeps:** only counts, never what you or Claude wrote. For each reply: its time, the model's name, the token numbers and the message's id. For each log file: its path, size and last-change time, so later counts skip files that haven't changed. These go into one cache file, `~/.claude/usage-band-cache.json`. File paths include your project folder names, so the cache stays on your computer and is never shared. Delete it any time; the band rebuilds it.
- **What runs:** one small Node script, `scripts/count.mjs`, started by the band on your computer. It reads the files above and writes only that cache file.
- **Plan limits:** the 5-hour and weekly percentages come from what Claude Code already reports. The band checks them every minute, picks up newer numbers from your other sessions, and shows 0% once a window has reset.

The first count of a large history takes a few seconds. After that only changed files are read again.

## License

[MIT](LICENSE)
