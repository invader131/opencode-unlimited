# AGENTS.md - OpenCode Unlimited (Windows)

Guidance for agents working in this folder. Read this before changing the hunt,
the egress ledger or the Hiddify integration.

## What this is

A Windows PowerShell 5.1 CLI (`bin/opencode-unlimited.ps1`) that keeps OpenCode
usable on the free tier. It rotates the egress address (Hiddify node, proxy or
WARP), tracks which address blocks the gateway has refused today, and clears
stored "free limit" rows.

Node helpers in `lib/` do the work PowerShell is bad at; the CLI calls them with
`Invoke-NodeHelper` and parses their JSON.

## Layout

- `bin/opencode-unlimited.ps1` - the CLI. `bin/opencode-unlimited.ps1.orig` is
  the upstream copy, never edit it.
- `lib/egress.js` - egress block keying and the daily ledger.
- `lib/hiddify.js` - speaks to Hiddify's Clash API (`status`, `candidates`,
  `next`, `use <name>`).
- `lib/log-watch.js` - finds limit lines in `opencode.log`.
- `lib/identity.js`, `session-reid.js`, `db-tools.js`, `model-switch.js`,
  `proxy-*.js`, `oc-info.js` - supporting helpers.
- `plugins/unlimited-shield.js` - request/response shield.

## Non-negotiable behaviour

1. **The meter is per egress block, not per literal IP.** IPv4 is `/32`, IPv6 is
   the `/64`. Always compare with `lib/egress.js` (`key`, `check`, `same`),
   never with string equality.
2. **`hunt` does not probe by default.** The next real prompt confirms the route.
   `-Probe` is the explicit opt-in and spends one free request per candidate.
   Do not make probing the default again: the probe consumed the quota it was
   supposed to protect.
3. **Never offer a spent block.** Load the ledger first
   (`Get-SpentBlockSet`) and skip anything already marked spent today.
   The ledger resets at 00:00 UTC.
4. **Count unique blocks, not attempts.** Burn tracking is a set of block keys;
   an early "stop after N probes" cap hid a usable block in the past.
5. **Do not rotate off a known-open block.** `Invoke-Hunt` returns early when the
   ledger knows the current block as open. `-Move` overrides. Unknown blocks are
   allowed to rotate (fresh day, first limit).
6. **Restore the selector on failure.** `Invoke-Hunt` puts the original Hiddify
   node back when no unspent block is found.
7. **Unknown probe results are not a live route.** Only an explicit success is
   reported as usable.
8. **Hiddify node names contain emoji and `§` signs.** `Invoke-NodeHelper`
   forces UTF-8 so `use <name>` matches exactly. Do not normalise, trim or
   re-encode selector names.
9. **Never print the Hiddify API secret.** `lib/hiddify.js` reads it from
   Hiddify's own config; keep it that way.
10. **The ledger is shared state.** `Add-EgressRecord` records the *current*
    egress IP. Record a 429 before rotating after a real failure, so the block
    that just died is not offered again.

## Verify a change

```powershell
$p = "bin\opencode-unlimited.ps1"
$tokens = $null; $errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $p), [ref]$tokens, [ref]$errors)
if ($errors.Count) { $errors | ForEach-Object { "line $($_.Extent.StartLineNumber): $($_.Message)" } } else { "PS syntax OK" }

Get-ChildItem lib -Filter *.js | ForEach-Object { node --check $_.FullName }

powershell -NoProfile -ExecutionPolicy Bypass -File bin\opencode-unlimited.ps1 hunt -Dry
powershell -NoProfile -ExecutionPolicy Bypass -File bin\opencode-unlimited.ps1 status
```

`hunt -Dry` is read-only and is the safest smoke test. There is no test suite.
Do not run a real `hunt` while the current block is open unless you pass `-Move`.

## State files (never checked into git)

- `~/.config/opencode/unlimited.json` - mode, proxy, counters.
- `~/.config/opencode/unlimited-egress.json` - today's blocks and refusals.
- `~/.config/opencode/unlimited-node-map.json` - Hiddify node -> observed block.
- `~/.config/opencode/unlimited-watch.json` - watcher log offset.
- `~/.config/opencode/unlimited-rotate.json` - rotation gate timestamps.

## Common mistakes

- Testing a hunt by running it: it moves your live route. Use `-Dry`.
- Marking a block spent with `block spent` while it is the only live exit.
- Editing `lib/egress.js` keying (IPv6 `/64` shortening) without running the
  `hunt -Dry` ledger display, which is where a regression shows up first.
- Adding a public HTTP proxy list back into the advice text. Those proxies
  cannot carry the AI gateway; a real pool means real exits.
