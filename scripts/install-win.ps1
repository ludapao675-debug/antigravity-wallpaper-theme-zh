#requires -Version 7.0
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('antigravity')]
    [string]$Target = 'antigravity',

    [Alias('NoStartup')]
    [switch]$NoShortcut,

    [switch]$RestoreLegacyShortcuts,
    [string]$ProfileDirectory = $env:USERPROFILE,
    [string]$AntigravityPath = (Join-Path $env:LOCALAPPDATA 'Programs/antigravity/Antigravity.exe')
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$profileRoot = [IO.Path]::GetFullPath($ProfileDirectory)
$daemon = Join-Path $repo 'daemon/theme_daemon.js'
$payload = Join-Path $repo 'dist/theme_payload.js'
$pluginName = 'antigravity-custom-theme-plugin'
$sidecarId = "$pluginName/theme-engine"
$configPath = Join-Path $profileRoot '.gemini/config/config.json'
$pluginRoot = Join-Path $profileRoot ".gemini/config/plugins/$pluginName"
$sidecarPath = Join-Path $pluginRoot 'sidecars/theme-engine/sidecar.json'
$manifestPath = Join-Path $pluginRoot 'plugin.json'
$marker = Join-Path $pluginRoot '.workshop-enabled.json'
$preferences = Join-Path $profileRoot ".gemini/antigravity/sidecar_data/$sidecarId/data/theme_config.json"

function Read-JsonObject([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return @{} }
    $value = Get-Content -LiteralPath $Path -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable -ErrorAction Stop
    if ($value -isnot [System.Collections.IDictionary]) { throw "Expected a JSON object in $Path" }
    return $value
}

$changes = [System.Collections.Generic.List[object]]::new()
function Remember-File([string]$Path) {
    if ([IO.Directory]::Exists($Path)) { throw "A directory occupies the file path $Path" }
    $bytes = $null
    if ([IO.File]::Exists($Path)) { $bytes = [IO.File]::ReadAllBytes($Path) }
    $changes.Add(@{ path = $Path; bytes = $bytes })
}

function Write-AtomicBytes([string]$Path, [byte[]]$Bytes) {
    $parent = Split-Path -Parent $Path
    [void][IO.Directory]::CreateDirectory($parent)
    $temp = Join-Path $parent ('.workshop-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllBytes($temp, $Bytes)
        [IO.File]::Move($temp, $Path, $true)
    } finally {
        [IO.File]::Delete($temp)
    }
}

function Write-JsonObject([string]$Path, $Value) {
    $json = ($Value | ConvertTo-Json -Depth 64) + [Environment]::NewLine
    Remember-File $Path
    Write-AtomicBytes $Path ([Text.Encoding]::UTF8.GetBytes($json))
}

$node = Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1
$nodeVersion = & $node.Source -p 'process.versions.node.split(".")[0]'
if ($LASTEXITCODE -ne 0 -or [int]$nodeVersion -lt 22) { throw 'Node.js 22 or newer is required.' }
if (-not (Test-Path -LiteralPath $daemon -PathType Leaf)) { throw "Theme daemon missing: $daemon" }
if (-not $NoShortcut -or $RestoreLegacyShortcuts) {
    if (-not (Test-Path -LiteralPath $AntigravityPath -PathType Leaf)) {
        throw 'Antigravity was not found. Set -AntigravityPath to its installed executable.'
    }
    $info = (Get-Item -LiteralPath $AntigravityPath).VersionInfo
    $version = $null
    if ($info.ProductName -ne 'Antigravity' -or
        -not [version]::TryParse($info.FileVersion, [ref]$version) -or $version -lt [version]'2.36.0') {
        throw 'Select a Windows Antigravity 2.36.0 or newer executable.'
    }
    if ($version.ToString(3) -notin @('2.36.0','2.40.0','2.42.0')) {
        Write-Warning "This build targets Antigravity 2.36.0, 2.40.0 and 2.42.0. Your $version host may have a different interface."
    }
}
if (-not (Test-Path -LiteralPath $payload -PathType Leaf)) {
    throw 'Build dist/theme_payload.js with python scripts/build_payload.py or use the Windows release ZIP.'
}
& $node.Source --check $payload
if ($LASTEXITCODE -ne 0) { throw 'The built theme script did not pass its syntax check.' }

$config = Read-JsonObject $configPath
if ($config['sidecars'] -and $config['sidecars'] -isnot [System.Collections.IDictionary]) {
    throw 'Expected sidecars to be a JSON object in the Antigravity configuration.'
}
$previous = Read-JsonObject $sidecarPath
$previousMarker = Read-JsonObject $marker
$legacyDaemon = @($previous['args'])[0]
$legacyConfig = Join-Path $repo 'theme_config.json'
if ($legacyDaemon -and [IO.Path]::IsPathFullyQualified($legacyDaemon) -and
    [IO.Path]::GetFileName($legacyDaemon) -eq 'theme_daemon.js' -and
    [IO.Path]::GetFileName((Split-Path -Parent $legacyDaemon)) -eq 'daemon') {
    $legacyRoot = Split-Path -Parent (Split-Path -Parent $legacyDaemon)
    $legacyConfig = Join-Path $legacyRoot 'theme_config.json'
}
if ($legacyRoot -and -not $previousMarker['owner'] -and -not $PSBoundParameters.ContainsKey('ProfileDirectory')) {
    $legacyScript = Join-Path $legacyRoot 'silent-start.vbs'
    $taskService = Get-Command schtasks.exe -CommandType Application -ErrorAction SilentlyContinue
    $legacyAutoStart = $false
    if ($taskService) {
        $details = & $taskService.Source /Query /TN 'AntigravityCodexCustomTheme' /XML 2>$null | Out-String
        $legacyAutoStart = $LASTEXITCODE -eq 0 -and
            [Net.WebUtility]::HtmlDecode($details).Contains($legacyScript, [StringComparison]::OrdinalIgnoreCase)
    }
    $startup = [Environment]::GetFolderPath('Startup')
    foreach ($name in @('AntigravityCustomTheme.lnk', 'CodexCustomTheme.lnk')) {
        $legacyShortcut = Join-Path $startup $name
        if (Test-Path -LiteralPath $legacyShortcut -PathType Leaf) {
            $oldLink = (New-Object -ComObject WScript.Shell).CreateShortcut($legacyShortcut)
            if ($oldLink.Arguments.Trim().Trim('"') -eq $legacyScript) { $legacyAutoStart = $true }
        }
    }
    if ($legacyAutoStart) {
        throw 'A prior theme auto-start still points to the old installation. Disable that old startup entry or scheduled task, then retry.'
    }
}
if (-not $PSCmdlet.ShouldProcess($profileRoot, "Register Theme Workshop for $Target")) { return }

try {
    if (-not (Test-Path -LiteralPath $preferences -PathType Leaf) -and
        (Test-Path -LiteralPath $legacyConfig -PathType Leaf)) {
        Write-JsonObject $preferences (Read-JsonObject $legacyConfig)
    }
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $preferences))

    $roaming = if ($PSBoundParameters.ContainsKey('ProfileDirectory') -or -not $env:APPDATA) {
        Join-Path $profileRoot 'AppData/Roaming'
    } else { $env:APPDATA }
    $programs = Join-Path $roaming 'Microsoft/Windows/Start Menu/Programs'

    $shell = if (-not $NoShortcut -or $RestoreLegacyShortcuts) { New-Object -ComObject WScript.Shell }
    if ($RestoreLegacyShortcuts) {
        if (-not $legacyRoot -and $previousMarker['owner'] -ne 'ludapao-theme-workshop') {
            throw 'No previous Theme Workshop registration was found.'
        }
        $standardLinks = @(
            (Join-Path $programs 'Antigravity.lnk'),
            (Join-Path $roaming 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar/Antigravity.lnk'),
            (Join-Path $profileRoot 'Desktop/Antigravity.lnk')
        )
        foreach ($link in $standardLinks) {
            if (-not (Test-Path -LiteralPath $link -PathType Leaf)) { continue }
            $old = $shell.CreateShortcut($link)
            if (-not $old.TargetPath -or
                [IO.Path]::GetFullPath($old.TargetPath) -ne [IO.Path]::GetFullPath($AntigravityPath) -or
                $old.Arguments -notmatch '^--remote-debugging-port=0(?:\s+|$)') { continue }
            $remaining = $old.Arguments -replace '^--remote-debugging-port=0(?:\s+|$)', ''
            if ($remaining -match 'remote-debugging-port') { continue }
            Remember-File $link
            $old.Arguments = $remaining
            $old.Save()
        }
    }

    $launcherNames = @()
    if (-not $NoShortcut) {
        [void][IO.Directory]::CreateDirectory($programs)
        $name = 'Theme Workshop - Antigravity.lnk'
        $shortcutPath = Join-Path $programs $name
        if ((Test-Path -LiteralPath $shortcutPath -PathType Leaf) -and $name -notin @($previousMarker['launchers'])) {
            throw "A shortcut already occupies $shortcutPath"
        }
        Remember-File $shortcutPath
        $shortcut = $shell.CreateShortcut($shortcutPath)
        $shortcut.TargetPath = [IO.Path]::GetFullPath($AntigravityPath)
        $shortcut.Arguments = '--remote-debugging-port=0 --remote-debugging-address=127.0.0.1'
        $shortcut.WorkingDirectory = Split-Path -Parent $AntigravityPath
        $shortcut.Description = 'Start Antigravity with Theme Workshop'
        $icon = Join-Path $repo 'assets/workshop.ico'
        if (Test-Path -LiteralPath $icon -PathType Leaf) { $shortcut.IconLocation = "$icon,0" }
        $shortcut.Save()
        $launcherNames += $name
    }

    $oldLaunchers = @($previousMarker['launchers']) | Where-Object {
        $_ -in @('Theme Workshop - Antigravity.lnk', 'Theme Workshop - Codex.lnk')
    }
    Write-JsonObject (Join-Path $repo '.install-targets.json') @{ targets = @($Target) }
    Write-JsonObject $manifestPath @{
        name = $pluginName
        description = '陆大炮主题工坊 · 动态壁纸、个性配色和专注模式'
    }
    Write-JsonObject $sidecarPath @{
        command = $node.Source
        args = @($daemon)
        restart_policy = 'on-failure'
        display_name = '陆大炮主题工坊'
        description = '本机主题及壁纸服务'
        env = @{ AGY_CONFIG_PATH = $preferences; AGY_ENABLE_MARKER = $marker }
    }
    if (-not $config['sidecars']) { $config['sidecars'] = @{} }
    if (-not ($config['sidecars'][$sidecarId] -is [System.Collections.IDictionary])) {
        $config['sidecars'][$sidecarId] = @{}
    }
    $config['sidecars'][$sidecarId]['enabled'] = $true
    Write-JsonObject $configPath $config
    Write-JsonObject $marker @{
        owner = 'ludapao-theme-workshop'
        daemon = $daemon
        launchers = @($launcherNames + $oldLaunchers | Select-Object -Unique)
    }
} catch {
    for ($i = $changes.Count - 1; $i -ge 0; $i--) {
        $prior = $changes[$i]
        try {
            if ($null -eq $prior.bytes) { [IO.File]::Delete($prior.path) }
            else { Write-AtomicBytes $prior.path $prior.bytes }
        } catch { Write-Warning "Could not restore $($prior.path): $($_.Exception.Message)" }
    }
    throw
}
Write-Host 'Theme Workshop registered. Start it from the Theme Workshop shortcut after closing any open host window.'
