# OpenCode Unlimited

Patched OpenCode free-tier helper for Windows and Linux: egress block tracking,
route hunting, an always-on limit watcher, a start gate and a proxy pool.

The meter is keyed on the egress block, not the literal address: an IPv4 `/32`
or an IPv6 `/64`. The hunt skips blocks the gateway has already refused today,
restores the selector when nothing unspent is left, and never spends a probe
request by default.

## Layout

- `windows/` - PowerShell 5.1 CLI (`bin/opencode-unlimited.ps1`), Node helpers
  in `lib/`, the shield plugin and the setup docs. Start with
  `windows/README.md`.
- `linux/` - Node CLI (`bin/unlimited`) for Linux, same ledger format and the
  same hunt rules. Start with `linux/SETUP.md`.

Both packages carry an `AGENTS.md` describing the invariants that changes must
keep.

## The ledger

`~/.config/opencode/unlimited-egress.json` (shared by both builds):

- one entry per block, `spent: true` once a refusal (HTTP 429) was recorded,
- reset at 00:00 UTC,
- `hunt -Dry` / `unlimited hunt -Dry` prints it without moving anything.

## Always-on watcher

- Windows: `opencode-unlimited daemon on` (watcher now + startup entry).
- Linux: `unlimited on` or `unlimited daemon on` (watcher + XDG autostart).

## License and provenance

MIT, see `LICENSE`. The Windows build is a fork of OpenCode-Unlimited 1.0.3;
the upstream CLI is kept at `windows/bin/opencode-unlimited.ps1.orig`. See each
package's docs for details.
