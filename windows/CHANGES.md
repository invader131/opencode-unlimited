# OpenCode Unlimited - patched build (working proxies + hiddify)

Forked from OpenCode-Unlimited 1.0.3. Original CLI kept as `bin/opencode-unlimited.ps1.orig`.

## Hunt correctness (1.0.3)

- `hunt` no longer probes by default. `-Probe` restores the old behaviour; the default trusts the switch and lets the next real prompt confirm it, so a hunt no longer spends the free request it was trying to save.
- The ledger is read before rotating: blocks already marked spent today are never offered again.
- Burned candidates are counted as a set of unique block keys, not as probe attempts. The old cap of 4 probes could stop while an unspent block still existed.
- `lib/hiddify.js` grew a `candidates` action that lists concrete nodes in selector order (groups/balancers excluded), and `Balancer` is now recognised as a group type.
- A node -> observed block map (`~/.config/opencode/unlimited-node-map.json`) lets later hunts skip nodes already known to give a spent block.
- If the current block is known-open, `hunt` refuses to move off it; `-Move` overrides. Unknown blocks still rotate, so a fresh day is not blocked.
- On failure the selector is restored to the node it started from instead of being left on the last dead node.
- Unrecognised probe failures are never reported as a live route; the message says "not treated as live".
- `block spent` records a refusal on the current address, so a manual retry can teach the ledger without the watcher running.
- `hunt -Dry` prints the ledger, the node map coverage and the candidate plan without touching anything.
- The watcher records the 429 on the current block before it hunts, so the auto path cannot re-propose the block that just failed.
- Console output is forced to UTF-8 so node names with emoji or `§` survive the round-trip through PowerShell.
- The failure text now reports the real state (blocks spent, 00:00 UTC reset) instead of telling you to add public proxies that cannot carry the gateway.

## Proxy pool

- `bin/opencode-unlimited.ps1`
  - 12 public proxy sources instead of 4: TheSpeedX, monosans, proxifly, hookzof, ShiftyTR, roosterkid and the ProxyScrape API, HTTP and SOCKS5.
  - All sources are merged (400 candidates kept) instead of stopping at the first list that answers.
  - Scheme-aware parsing: `socks5://host:port` entries are no longer relabeled as HTTP; socks4 entries are skipped (the bridge cannot dial them).
  - Verified pool `~/.config/opencode/unlimited-pool-verified.json` is prepended to the pool, so rotation tries proxies that actually work first.
  - `proxy test` now probes concurrently instead of one at a time.
  - New `proxy pool harvest [-Limit N] [-Concurrency N]`.
  - `on` auto-harvests when no verified proxy exists.
  - `proxy pool refresh` no longer requires a custom list URL.
- `lib/proxy-harvest.js` (new)
  - Concurrent verifier: dials each proxy (HTTP CONNECT or SOCKS5, auth supported), tunnels TLS to `cloudflare.com/cdn-cgi/trace`, reads the real exit IP/country, measures latency, keeps only proxies that carried traffic.
  - Usage: `node lib/proxy-harvest.js --pool <pool.json> --out <verified.json> [--extra url ...] [--limit N] [--concurrency N] [--timeout ms]`

## Hiddify

- `lib/hiddify.js` (new) - talks to Hiddify's Clash API (controller address and secret read from Hiddify's own config files, never printed). Actions: `status`, `next`, `use <name>`.
- `bin/opencode-unlimited.ps1`
  - `hiddify on|off` - use the running Hiddify tunnel as egress (TUN mode, no proxy env needed).
  - `hiddify rotate [-Tries N]` - switch exit nodes until the IP block moves; restores the original selector when it cannot.
  - `hiddify check` - exit code 0/1 for the start gate.
  - In hiddify mode, `on`, `hunt` and the auto-watcher rotate through Hiddify.
  - In real testing the Hiddify exit is chained through WARP, so the visible IP is Cloudflare's pool and does not follow the selected node. Disable WARP chaining inside Hiddify to make node switching effective.

## Always-on

- `daemon on|off|status` - watcher plus autostart.
- Autostart falls back to a hidden `.vbs` in the user Startup folder when the scheduled task needs admin rights.
- The watcher registers its own PID, and can be launched detached (e.g. through WMI) so it is not killed with the parent shell.

## Start gate

- `bin/opencode-guard.ps1` and `bin/opencode-guard.cmd` (new): in hiddify mode, refuses to start opencode unless (1) the Hiddify app process is running and (2) the tunnel actually carries IPv4 traffic. Exit code 1 with a red message otherwise.
- `setup.ps1` (new) patches the npm launchers on the target machine and keeps backups:
  - `%APPDATA%\npm\opencode.ps1` (backup `opencode.ps1.orig`)
  - `%APPDATA%\npm\opencode.cmd` (backup `opencode.cmd.orig`)
  - An npm update of opencode would overwrite the patch; rerun `setup.ps1` or restore from the `.orig` files.

## Fresh machine

`setup.ps1` recreates the whole setup when only opencode and hiddify are installed: it copies this tool to `%LOCALAPPDATA%\opencode-unlimited\tool`, registers PATH and the slash command, enables hiddify mode, arms the always-on watcher with hidden autostart, gates the opencode launchers and installs the shield plugin.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

See `SETUP.md` for details and the undo steps.

