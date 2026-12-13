#requires -version 5.1
<#
  One-shot setup for a fresh machine that only has opencode and hiddify.

  Does, in order:
    1. copies this tool to %LOCALAPPDATA%\opencode-unlimited\tool
    2. registers PATH and the slash command (install.ps1)
    3. enables hiddify egress mode
    4. arms the always-on watcher plus autostart at logon
    5. gates the opencode launchers: opencode refuses to start unless
       hiddify is running and its tunnel carries traffic
#>
[CmdletBinding()]
param(
    [switch]$SkipPlugin,
    [switch]$SkipGate
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA "opencode-unlimited\tool"
$bin = Join-Path $dest "bin"
$cli = Join-Path $bin "opencode-unlimited.ps1"
$guard = Join-Path $bin "opencode-guard.cmd"
$npmDir = Join-Path $env:APPDATA "npm"

function Ok($t) { Write-Host "  [+] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!] $t" -ForegroundColor Yellow }
function Info($t) { Write-Host "      $t" -ForegroundColor DarkGray }

Write-Host "==> opencode-unlimited setup"
Write-Host ""

Write-Host "==> prerequisites"
$oc = Get-Command opencode -ErrorAction SilentlyContinue
if ($oc) { Ok ("opencode : " + $oc.Source) } else { Warn "opencode is not on PATH, install it first" }
$hiddifyExe = @(
    "C:\Program Files\Hiddify\Hiddify.exe",
    "C:\Program Files (x86)\Hiddify\Hiddify.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($hiddifyExe) { Ok "hiddify  : installed" } else { Warn "Hiddify is not installed yet, install and start it first" }
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) { Ok ("node     : " + ((& $node.Source --version) -join "").Trim()) } else { Warn "node is missing: proxy verification and hiddify node switching need it" }

Write-Host ""
Write-Host "==> [1/5] install the tool"
$source = (Resolve-Path $root).Path
$target = ""
if (Test-Path $dest) { $target = (Resolve-Path $dest).Path }
if ($source -ne $target) {
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Get-ChildItem $source -Force | Where-Object { $_.Name -ne "setup.ps1" } | Copy-Item -Destination $dest -Recurse -Force
    Ok ("copied to " + $dest)
} else {
    Ok "already running from the install location"
}

Write-Host ""
Write-Host "==> [2/5] PATH and slash command"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dest "install.ps1")
if ($LASTEXITCODE -ne 0) { Warn "install.ps1 reported an error" }

Write-Host ""
Write-Host "==> [3/5] hiddify egress mode"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $cli hiddify on

Write-Host ""
Write-Host "==> [4/5] always on"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $cli daemon on

Write-Host ""
Write-Host "==> [5/5] start gate"
if ($SkipGate) {
    Info "skipped, -SkipGate was passed"
} else {
    $ps1 = Join-Path $npmDir "opencode.ps1"
    if (Test-Path $ps1) {
        $text = [System.IO.File]::ReadAllText($ps1)
        if ($text -match "opencode-guard") {
            Info "opencode.ps1 already gated"
        } else {
            if (-not (Test-Path ($ps1 + ".orig"))) { Copy-Item $ps1 ($ps1 + ".orig") }
            $anchor = '$basedir=Split-Path $MyInvocation.MyCommand.Definition -Parent'
            $inject = @(
                '$guardCmd = Get-Command opencode-guard.cmd -ErrorAction SilentlyContinue',
                "if (-not `$guardCmd -and (Test-Path `"$guard`")) { `$guardCmd = Get-Item `"$guard`" }",
                'if ($guardCmd) { & $guardCmd.Source; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }'
            ) -join "`r`n"
            if ($text.Contains($anchor)) {
                [System.IO.File]::WriteAllText($ps1, $text.Replace($anchor, $anchor + "`r`n" + $inject))
                Ok "opencode.ps1 gated (backup: opencode.ps1.orig)"
            } else {
                Warn "anchor line not found in opencode.ps1, gate not applied"
            }
        }
    } else {
        Warn ("no opencode.ps1 in " + $npmDir + ", the gate was not applied to the ps1 launcher")
    }
    $cmd = Join-Path $npmDir "opencode.cmd"
    if (Test-Path $cmd) {
        $text = [System.IO.File]::ReadAllText($cmd)
        if ($text -match "opencode-guard") {
            Info "opencode.cmd already gated"
        } else {
            if (-not (Test-Path ($cmd + ".orig"))) { Copy-Item $cmd ($cmd + ".orig") }
            $anchor = "CALL :find_dp0"
            $inject = @(
                "SET GUARD=$guard",
                'IF NOT EXIST "%GUARD%" SET GUARD=opencode-guard.cmd',
                'CALL "%GUARD%"',
                'IF ERRORLEVEL 1 EXIT /b %errorlevel%'
            ) -join "`r`n"
            $at = $text.IndexOf($anchor)
            if ($at -ge 0) {
                $after = $at + $anchor.Length
                [System.IO.File]::WriteAllText($cmd, $text.Substring(0, $after) + "`r`n" + $inject + $text.Substring($after))
                Ok "opencode.cmd gated (backup: opencode.cmd.orig)"
            } else {
                Warn "anchor line not found in opencode.cmd, gate not applied"
            }
        }
    } else {
        Warn ("no opencode.cmd in " + $npmDir + ", the gate was not applied to the cmd launcher")
    }
}

if (-not $SkipPlugin) {
    Write-Host ""
    Write-Host "==> bonus: shield plugin"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $cli plugin install
}

Write-Host ""
Write-Host "  done." -ForegroundColor Cyan
Info "check : opencode-unlimited status"
Info "gate  : opencode refuses to start unless hiddify runs and carries traffic"
Info "undo  : opencode-unlimited hiddify off ; opencode-unlimited daemon off"
Info "       restore the launchers from opencode.ps1.orig / opencode.cmd.orig"
