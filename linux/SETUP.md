# OpenCode Unlimited for Linux (Fedora KDE)

A Linux edition of the patched OpenCode-Unlimited tool: hiddify egress, always-on
watcher, start gate and the concurrent proxy pool.

Requires: opencode and hiddify installed, node (comes with the opencode npm
install), curl.

## Install

```sh
unzip OpenCode-Unlimited-linux.zip
cd OpenCode-Unlimited-linux
node setup.js
```

`setup.js` will:

1. copy the tool to `~/.local/share/opencode-unlimited/tool`
2. link `unlimited` and `opencode-guard` into `~/.local/bin`
3. enable hiddify egress mode
4. arm the always-on watcher and add an XDG autostart entry (`~/.config/autostart`)
5. gate the opencode launcher: opencode refuses to start unless hiddify is
   running and carrying traffic (falls back to a `~/.local/bin/opencode` wrapper
   when the real launcher is not writable)

Options: `--skip-gate`, `--skip-daemon`, `--skip-hiddify`.

KDE startup: the autostart entry runs without a terminal window.

## Commands

```sh
unlimited on | off          # hiddify egress, watcher and autostart
unlimited status            # mode, watcher, hiddify api, egress, blocks, pool
unlimited hiddify on|off    # use the hiddify tunnel as egress
unlimited hiddify rotate    # switch exit nodes until an unspent block is found
unlimited hiddify check     # exit 0/1, used by the start gate
unlimited hiddify status    # api, selector, exit ip
unlimited daemon on|off     # watcher plus autostart entry
unlimited watch -f -a       # follow the opencode log, rotate on limit lines
unlimited hunt              # move to the first unspent block, no probe
unlimited hunt -Dry         # ledger, node map and candidates only
unlimited hunt -Move        # rotate even if the current block is open
unlimited block             # egress blocks seen today, which are spent
unlimited block check       # is the current address still usable
unlimited block spent       # record a refusal on the current address
unlimited proxy set socks5://host:port
unlimited proxy off
unlimited proxy pool refresh    # pull 10 free lists (http + socks5)
unlimited proxy pool harvest    # verify concurrently, keep working proxies
unlimited proxy test -Top 20    # probe the best candidates
```

## Undo

```sh
unlimited hiddify off
unlimited daemon off
# launcher: restore the original
mv ~/.npm-global/bin/opencode.unlimited-real ~/.npm-global/bin/opencode   # path depends on your npm prefix
```

or delete the `~/.local/bin/opencode` wrapper if the fallback was used.

## Notes

- hiddify runs in TUN mode, so no proxy environment is needed; the gate checks
  the Hiddify process and a real IPv4 trace.
- Node switching does not always change the visible IP when hiddify chains
  through WARP - `hiddify rotate` verifies and reports honestly.
- The hunt keys on the egress block, not the literal address: an IPv4 `/32` or an
  IPv6 `/64`. A node whose block the gateway already refused today is skipped.
  The ledger is shared with the Windows build at
  `~/.config/opencode/unlimited-egress.json` and resets at 00:00 UTC.
- `hunt` does not probe. The next real prompt confirms the route; if it is
  refused, `unlimited block spent` records it so the hunt moves on.
- Free proxies die within minutes; rerun `proxy pool harvest` when needed.
