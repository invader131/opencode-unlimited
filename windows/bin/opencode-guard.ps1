# opencode-guard.ps1 - refuse to start opencode unless hiddify is running and carrying traffic
$stateFile = Join-Path $HOME ".config\opencode\unlimited.json"
$mode = ""
if (Test-Path $stateFile) {
    try { $mode = [string](Get-Content $stateFile -Raw | ConvertFrom-Json).ipMode } catch { $mode = "" }
}
if ($mode -ne "hiddify") { exit 0 }
$reason = ""
$app = Get-Process -Name "Hiddify" -ErrorAction SilentlyContinue
if (-not $app) {
    $reason = "hiddify is not running"
} else {
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        $trace = & $curl.Source -4 -s --connect-timeout 3 --max-time 6 "https://cloudflare.com/cdn-cgi/trace" 2>$null
        if (-not ($trace -match "(?m)^ip=")) { $reason = "hiddify is not carrying traffic" }
    }
}
if (-not $reason) { exit 0 }
Write-Host ""
Write-Host ("opencode refused to start: " + $reason + ".") -ForegroundColor Red
Write-Host "open hiddify first, or turn the gate off: opencode-unlimited hiddify off" -ForegroundColor Yellow
exit 1
