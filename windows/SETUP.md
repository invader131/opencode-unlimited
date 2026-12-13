# Setup on a fresh machine

Prerequisites: opencode and hiddify installed (node comes with the opencode npm install).

1. Extract the zip anywhere.
2. Open PowerShell in the extracted `OpenCode-Unlimited-1.0.3` folder.
3. Run:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

That script will:

- copy the tool to `%LOCALAPPDATA%\opencode-unlimited\tool`
- register it on PATH and install the `/opencode-unlimited` slash command
- switch egress mode to hiddify
- start the always-on watcher and add a hidden autostart entry (Startup folder, no admin needed)
- gate the opencode launchers: opencode refuses to start unless hiddify is running and carrying traffic
- install the shield plugin

Options: `-SkipGate` leaves the opencode launchers untouched, `-SkipPlugin` skips the plugin.

## Undo

```powershell
opencode-unlimited hiddify off
opencode-unlimited daemon off
```

Restore the launchers from `%APPDATA%\npm\opencode.ps1.orig` and `opencode.cmd.orig`.

## Notes

- The gate only applies while mode is `hiddify`; `hiddify off` disables it.
- An npm update of opencode overwrites the launcher patch; rerun `setup.ps1` afterwards.
- Free proxy pool: `proxy pool refresh` then `proxy pool harvest` (the hiddify route does not need it).
