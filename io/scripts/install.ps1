<#
.SYNOPSIS
  One-command cryptographically verified installer & updater for Nexus-IO on Windows.
  Handles fresh installs, in-place upgrades, service/daemon stop & automatic restart.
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

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
)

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

    # Verify pinned Ed25519 signature over raw manifest.json AND probe binary BEFORE stopping any live node!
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

    $TargetExe   = Join-Path $InstallDir "nexus.exe"
    $BackupExe   = Join-Path $InstallDir "nexus.old.exe"
    $StartScript = Join-Path $InstallDir "start-node.ps1"

    # Stop any running NexusIO Windows Service or live nexus.exe cleanly before swapping binary
    $Svc = Get-Service -Name "NexusIO" -ErrorAction SilentlyContinue
    $RestartSvc = $false
    if ($Svc -and $Svc.Status -ne "Stopped") {
        Write-Host "[nexus-install] Stopping NexusIO service..."
        Stop-Service -Name "NexusIO" -Force -ErrorAction SilentlyContinue
        $RestartSvc = $true
    }

    $RunningProcs = Get-Process -Name "nexus" -ErrorAction SilentlyContinue
    if ($RunningProcs) {
        Write-Host "[nexus-install] Stopping running nexus daemon before binary swap..."
        try {
            $RunningProcs | Stop-Process -Force -ErrorAction Stop
        } catch {
            if (-not $IsAdmin) {
                Write-Host "[nexus-install] Requesting elevation to stop elevated nexus daemon..."
                Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList "-NoProfile -Command `"Stop-Process -Name nexus -Force -ErrorAction SilentlyContinue`""
            }
        }
        $WaitUntil = (Get-Date).AddSeconds(6)
        while ((Get-Process -Name "nexus" -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $WaitUntil)) {
            Start-Sleep -Milliseconds 150
        }
    }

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

    # Ensure C:\nexus is on the User PATH so `nexus` works directly in any terminal
    $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (-not $UserPath) { $UserPath = "" }
    $PathParts = $UserPath -split ";" | Where-Object { $_ -and ($_.Trim() -ne "") }
    if (-not ($PathParts | Where-Object { $_.TrimEnd("\") -ieq $InstallDir.TrimEnd("\") })) {
        $NewUserPath = if ($UserPath.Trim()) { "$($UserPath.TrimEnd(';'));$InstallDir" } else { $InstallDir }
        [Environment]::SetEnvironmentVariable("Path", $NewUserPath, "User")
        $env:Path = "$env:Path;$InstallDir"
    }

    # If this host already has a node launcher script, upgrade it cleanly for native remote ops & PQ SSH-2
    if (Test-Path $StartScript) {
        $ScriptRaw = (Get-Content -Path $StartScript -Raw).TrimEnd()
        $UpdatedScript = $ScriptRaw -replace "localport=8443,7443,17443\b", "localport=8443,7443,17443,2222"
        if ($UpdatedScript -notmatch "--allow-remote-exec") {
            $UpdatedScript = "$UpdatedScript ```r`n  --allow-remote-exec ```r`n  --enable-ssh"
        } elseif ($UpdatedScript -notmatch "--enable-ssh") {
            $UpdatedScript = "$UpdatedScript ```r`n  --enable-ssh"
        }
        if ($UpdatedScript -ne $ScriptRaw) {
            Set-Content -Path $StartScript -Value "$UpdatedScript`r`n" -Encoding UTF8
            Write-Host "[nexus-install] Updated $StartScript with native remote control & PQ SSH-2 (--allow-remote-exec --enable-ssh)."
        }
    }

    Write-Host ""
    Write-Host "[nexus-install] Installed Nexus-IO $($Manifest.version) ($($Manifest.git_sha)) -> $TargetExe"

    # Automatic restart so manual updates require ONLY this single command!
    if ($env:NEXUS_NO_RESTART -ne "1") {
        if ($RestartSvc) {
            Write-Host "[nexus-install] Starting NexusIO service..."
            Start-Service -Name "NexusIO"
        } elseif (Test-Path $StartScript) {
            Write-Host "[nexus-install] Starting updated Nexus-IO node via $StartScript..."
            if ($IsAdmin) {
                Start-Process powershell.exe -WindowStyle Minimized -ArgumentList "-NoExit -NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
            } else {
                Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoExit -NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
            }
            $WaitStart = (Get-Date).AddSeconds(6)
            while (-not (Get-Process -Name "nexus" -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $WaitStart)) {
                Start-Sleep -Milliseconds 200
            }
            if (Get-Process -Name "nexus" -ErrorAction SilentlyContinue) {
                Write-Host "[nexus-install] Nexus-IO node is UP and running $($Manifest.version)."
            }
        } else {
            Write-Host "[nexus-install] Run 'nexus help' to get started, or 'nexus self-update' for future updates."
        }
    }
}
finally {
    Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}
