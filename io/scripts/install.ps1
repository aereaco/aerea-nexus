<#
.SYNOPSIS
  Cryptographically verified bootstrap installer/updater for Nexus-IO on Windows.
  Always installs into C:\nexus\nexus.exe by default (never creates extra root folders).
.EXAMPLE
  irm https://github.com/aereaco/aerea-nexus/releases/download/beta/install.ps1 | iex
#>
param(
    [string]$Channel = "beta",
    [string]$InstallDir = "C:\nexus",
    [string]$BaseUrl = "https://github.com/aereaco/aerea-nexus/releases/download"
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Target = if ([Environment]::Is64BitOperatingSystem) {
    if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "windows-aarch64" } else { "windows-x86_64" }
} else {
    throw "Nexus-IO requires 64-bit Windows."
}

$ChannelBase = "$($BaseUrl.TrimEnd('/'))/$Channel"
$ManifestUrl = "$ChannelBase/manifest.json"
$SigUrl      = "$ChannelBase/manifest.json.sig"

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$TmpDir = Join-Path $InstallDir ".update-bootstrap-$PID"
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
    $ManifestPath = Join-Path $TmpDir "manifest.json"
    $SigPath      = Join-Path $TmpDir "manifest.json.sig"

    Write-Host "[nexus-install] Fetching signed release manifest ($Channel / $Target)..."
    Invoke-WebRequest -Uri $ManifestUrl -OutFile $ManifestPath -UseBasicParsing
    Invoke-WebRequest -Uri $SigUrl -OutFile $SigPath -UseBasicParsing

    $Manifest = Get-Content $ManifestPath -Raw | ConvertFrom-Json
    if ($Manifest.schema_version -ne 1 -or $Manifest.channel -ne $Channel) {
        throw "Invalid or mismatched release manifest (schema=$($Manifest.schema_version), channel=$($Manifest.channel))."
    }

    $Artifact = $Manifest.targets.$Target
    if (-not $Artifact) {
        throw "Target '$Target' not found in release manifest ($($Manifest.version))."
    }

    $ArtifactUrl = if ($Artifact.url -and ($Artifact.url -match '^https://')) {
        $Artifact.url
    } else {
        "$ChannelBase/$($Artifact.filename)"
    }

    $StagingExe = Join-Path $InstallDir "nexus.new.exe"
    Write-Host "[nexus-install] Downloading $($Artifact.filename) ($($Manifest.version), $([math]::Round($Artifact.size_bytes / 1MB, 2)) MB)..."
    Invoke-WebRequest -Uri $ArtifactUrl -OutFile $StagingExe -UseBasicParsing

    $ActualSize = (Get-Item $StagingExe).Length
    if ($ActualSize -ne [int64]$Artifact.size_bytes) {
        Remove-Item -Force $StagingExe -ErrorAction SilentlyContinue
        throw "Size mismatch: expected $($Artifact.size_bytes) bytes, got $ActualSize bytes."
    }

    $ActualSha256 = (Get-FileHash -Path $StagingExe -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ActualSha256 -ne $Artifact.sha256.ToLowerInvariant()) {
        Remove-Item -Force $StagingExe -ErrorAction SilentlyContinue
        throw "SHA-256 mismatch: expected $($Artifact.sha256), got $ActualSha256."
    }

    # Verify pinned Ed25519 signature over raw manifest.json AND probe binary executability!
    Write-Host "[nexus-install] Verifying pinned Ed25519 manifest signature & binary integrity..."
    & $StagingExe release verify-manifest --channel $Channel --manifest $ManifestPath --sig $SigPath | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Remove-Item -Force $StagingExe -ErrorAction SilentlyContinue
        throw "Cryptographic manifest signature verification failed (exit $LASTEXITCODE)."
    }

    & $StagingExe version | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Remove-Item -Force $StagingExe -ErrorAction SilentlyContinue
        throw "Staged binary failed version probe (exit $LASTEXITCODE)."
    }

    $TargetExe = Join-Path $InstallDir "nexus.exe"
    $BackupExe = Join-Path $InstallDir "nexus.old.exe"
    if (Test-Path $TargetExe) {
        Remove-Item -Force $BackupExe -ErrorAction SilentlyContinue
        Move-Item -Force -Path $TargetExe -Destination $BackupExe
    }
    Move-Item -Force -Path $StagingExe -Destination $TargetExe
    Remove-Item -Force (Join-Path $InstallDir "nexus.exe.new") -ErrorAction SilentlyContinue

    $State = @{
        channel         = $Manifest.channel
        version         = $Manifest.version
        git_sha         = $Manifest.git_sha
        published_at_ms = $Manifest.published_at_ms
        target          = $Target
        blake3          = $Artifact.blake3
        updated_at_ms   = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    } | ConvertTo-Json
    Set-Content -Path (Join-Path $InstallDir ".nexus-update-state.json") -Value $State -Encoding UTF8

    Write-Host ""
    Write-Host "[nexus-install] Installed Nexus-IO $($Manifest.version) ($($Manifest.git_sha)) -> $TargetExe"
    Write-Host "[nexus-install] Future updates: & `"$TargetExe`" self-update"
}
finally {
    Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}
