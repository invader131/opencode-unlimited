# AGENTS.md - OpenCode Unlimited (Linux)

Guidance for agents working in this folder. Read this before changing the hunt,
the egress ledger or the Hiddify integration.

## What this is

A Node.js CLI (`bin/unlimited`) for Linux that keeps OpenCode usable on the free
tier. It rotates the egress address (Hiddify node or proxy), tracks which address
blocks the gateway has refused today, and runs a log watcher. No build step.

## Layout

- `bin/unlimited` - the CLI (Node, no dependencies).
- `bin/opencode-guard` - start gate used by the patched launcher.
- `lib/egress.js` - egress block keying and the daily ledger (portable; keep it
  byte-identical with the Windows package).
- `lib/hiddify.js` - Hiddify Clash API (`status`, `candidates`, `next`,
  `use <name>`); the only difference from Windows is config discovery.
- `lib/log-watch.js` - finds limit lines in the OpenCode log.
- `lib/proxy-harvest.js`, `proxy-health.js` - proxy verification helpers.
- `setup.js`, `SETUP.md` - installation notes.

## Non-negotiable behaviour

1. **The meter is per egress block, not per literal IP.** IPv4 is `/32`, IPv6 is
   the `/64`. Always compare with `lib/egress.js` (`key`, `check`, `same`),
   never with string equality. The old `rotate()` compared full IP strings and
   called two addresses in one `/64` a new route.
2. **No probe exists on Linux.** The next real prompt confirms the route. Do not
   add a probe that spends a free request; it would consume the quota it is
   measuring.
3. **Never offer a spent block.** `spentSet()` reads the ledger first and every
   candidate is filtered against it. The ledger resets at 00:00 UTC.
4. **Count unique blocks, not attempts.** `tried` is a set of block keys.
5. **Do not rotate off a known-open block.** `rotate()` returns early when the
   ledger knows the current block as open. `-Move` overrides. Unknown blocks may
   rotate (fresh day, first limit).
6. **Restore the selector on failure.** `rotateHiddify()` puts the original node
   back when nothing unspent is found.
7. **Hiddify groups are not exits.** `candidates` must exclude `Selector`,
   `URLTest`, `Fallback`, `LoadBalance`, `Balancer` and `Relay`.
8. **A node is only proven by its observed exit.** `mapNode()` stores
   node -> IP -> block after a real switch; later hunts skip nodes mapped to a
   spent block.
9. **Never print the Hiddify API secret.** It is read from Hiddify's config.
10. **The ledger is shared state.** `recordBlock(429, ip)` records the current
    egress address; the watcher does this before rotating on a real limit line.

## Verify a change

```bash
node --check bin/unlimited
node --check lib/hiddify.js
node --check lib/egress.js
node bin/unlimited hunt -Dry
node bin/unlimited block
node bin/unlimited status
```

`hunt -Dry` is read-only and is the safest smoke test. There is no test suite.
Do not run a real `hunt` while the current block is open unless you pass `-Move`.

## State files (never checked into git)

- `~/.config/opencode-unlimited/state.json` - mode, proxy, index.
- `~/.config/opencode-unlimited/node-map.json` - Hiddify node -> observed block.
- `~/.config/opencode-unlimited/watch.pid`, `watch.log`.
- `~/.config/autostart/opencode-unlimited-watch.desktop`.
- `~/.config/opencode/unlimited-egress.json` - the shared ledger (same schema as
  the Windows build).

## Common mistakes

- Testing a hunt by running it: it moves your live route. Use `-Dry`.
- Comparing raw IP addresses instead of `blockKey()`.
- Adding a probe "for safety" - it spends the free request.
- Marking the only live block spent with `block spent`.
- Editing `lib/egress.js` in one package only; copy it to the other package.
