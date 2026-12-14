param([string]$EnableMarker, [string]$Preferences)

$ErrorActionPreference = 'Stop'
$codexAlias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\chatgpt-desktop.exe'
$daemonJs = Join-Path $PSScriptRoot '..\daemon\theme_daemon.js'

$running = Get-CimInstance Win32_Process -Filter "Name = 'ChatGPT.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
if ($running -and $running.CommandLine -notmatch 'remote-debugging-port') {
    Write-Warning 'Close the active Codex window and open this optional launcher again to enable its theme.'
    return
}

if (-not $running) {
    if (-not (Test-Path -LiteralPath $codexAlias -PathType Leaf)) { throw 'Codex launcher not found.' }
    Start-Process -FilePath $codexAlias -ArgumentList '--remote-debugging-port=0'
}

if ($EnableMarker) { $env:AGY_ENABLE_MARKER = $EnableMarker }
if ($Preferences) { $env:AGY_CONFIG_PATH = $Preferences }
Start-Process -WindowStyle Hidden -FilePath 'node' -ArgumentList ('"{0}"' -f $daemonJs)
