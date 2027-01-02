# One-command cryptographically verified installer and updater for Nexus-IO on Windows.
# - Existing node (cluster.json or start-node.ps1 present): zero-prompt update, preserves cluster
#   membership/data/keys, upgrades launcher flags, and automatically restarts the node (and tray).
# - Fresh install (interactive): prompts to Start a New Cluster, Join an Existing Cluster
#   (by hostname or IP), or install CLI-only, with optional hidden background service and System Tray.
# Always installs into C:\nexus\nexus.exe by default (never creates extra root folders).
# Example:
#   irm https://github.com/aereaco/aerea-nexus/releases/download/beta/install.ps1 | iex

& {
    $ErrorActionPreference = "Stop"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

    $Channel    = if ($env:NEXUS_CHANNEL)         { $env:NEXUS_CHANNEL }         else { "beta" }
    $InstallDir = if ($env:NEXUS_INSTALL_DIR)     { $env:NEXUS_INSTALL_DIR }     else { "C:\nexus" }
    $BaseUrl    = if ($env:NEXUS_UPDATE_BASE_URL) { $env:NEXUS_UPDATE_BASE_URL } else { "https://github.com/aereaco/aerea-nexus/releases/download" }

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

    function Normalize-ClusterUrl([string]$Addr) {
        $a = $Addr.Trim().TrimEnd('/')
        if (-not $a) { return "" }
        if ($a -notmatch '^https?://') { $a = "https://$a" }
        if ($a -notmatch ':\d+$') { $a = "${a}:8443" }
        return $a
    }

    function Register-NexusBackgroundTask([string]$ScriptPath) {
        $TaskCmd = "Register-ScheduledTask -TaskName 'NexusIO-Node' " +
            "-Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ScriptPath`"') " +
            "-Trigger (New-ScheduledTaskTrigger -AtStartup) " +
            "-Principal (New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest) " +
            "-Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 0) -Hidden) " +
            "-Force | Out-Null; Start-ScheduledTask -TaskName 'NexusIO-Node'"
        if ($IsAdmin) {
            Invoke-Expression $TaskCmd
        } else {
            Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList "-NoProfile -Command `"$TaskCmd`""
        }
    }

    function Install-NexusTrayShortcut([string]$ExePath) {
        try {
            $WshShell = New-Object -ComObject WScript.Shell
            $WorkDir = Split-Path -Parent $ExePath
            $StartupDir = [Environment]::GetFolderPath("Startup")
            if ($StartupDir -and (Test-Path $StartupDir)) {
                $Sc = $WshShell.CreateShortcut((Join-Path $StartupDir "Aerea-Nexus.lnk"))
                $Sc.TargetPath = $ExePath
                $Sc.Arguments = "tray --start-hidden"
                $Sc.WorkingDirectory = $WorkDir
                $Sc.WindowStyle = 7
                $Sc.Description = "Aerea-Nexus Desktop App (System Tray)"
                $Sc.Save()
            }
            $StartMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) "Aerea-Nexus"
            New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
            $MenuSc = $WshShell.CreateShortcut((Join-Path $StartMenuDir "Aerea-Nexus.lnk"))
            $MenuSc.TargetPath = $ExePath
            $MenuSc.Arguments = "tray"
            $MenuSc.WorkingDirectory = $WorkDir
            $MenuSc.WindowStyle = 7
            $MenuSc.Description = "Aerea-Nexus Desktop Host"
            $MenuSc.Save()
        } catch {
            Write-Host "[nexus-install] Note: Could not create desktop shortcuts ($($_.Exception.Message))."
        }
    }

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

        $TargetExe      = Join-Path $InstallDir "nexus.exe"
        $BackupExe      = Join-Path $InstallDir "nexus.old.exe"
        $StartScript    = Join-Path $InstallDir "start-node.ps1"
        $ClusterFile    = Join-Path $InstallDir "cluster.json"
        $IsExistingNode = (Test-Path $StartScript) -or (Test-Path $ClusterFile)

        # Remember if nexus tray was running so we can cleanly relaunch it after swapping nexus.exe
        $TrayWasRunning = $false
        try {
            $CimProcs = Get-CimInstance Win32_Process -Filter "Name='nexus.exe'" -ErrorAction SilentlyContinue
            if ($CimProcs | Where-Object { $_.CommandLine -match '\btray\b' }) {
                $TrayWasRunning = $true
            }
        } catch {}

        # Stop any running NexusIO background task, Windows service, or live nexus.exe before swapping binary
        $BgTask = Get-ScheduledTask -TaskName "NexusIO-Node" -ErrorAction SilentlyContinue
        $RestartBgTask = $false
        if ($BgTask) {
            Write-Host "[nexus-install] Stopping NexusIO-Node background service task..."
            $RestartBgTask = $true
            try {
                Stop-ScheduledTask -TaskName "NexusIO-Node" -ErrorAction SilentlyContinue
            } catch {}
        }

        $Svc = Get-Service -Name "NexusIO" -ErrorAction SilentlyContinue
        $RestartSvc = $false
        if ($Svc -and $Svc.Status -ne "Stopped") {
            Write-Host "[nexus-install] Stopping NexusIO service..."
            Stop-Service -Name "NexusIO" -Force -ErrorAction SilentlyContinue
            $RestartSvc = $true
        }

        $RunningProcs = Get-Process -Name "nexus" -ErrorAction SilentlyContinue
        if ($RunningProcs) {
            Write-Host "[nexus-install] Stopping running nexus processes before binary swap..."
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
        [System.IO.File]::WriteAllText((Join-Path $InstallDir ".nexus-update-state.json"), $State, (New-Object System.Text.UTF8Encoding($false)))

        # Ensure C:\nexus is on the User PATH so `nexus` works directly in any terminal
        $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
        if (-not $UserPath) { $UserPath = "" }
        $PathParts = $UserPath -split ";" | Where-Object { $_ -and ($_.Trim() -ne "") }
        if (-not ($PathParts | Where-Object { $_.TrimEnd("\") -ieq $InstallDir.TrimEnd("\") })) {
            $NewUserPath = if ($UserPath.Trim()) { "$($UserPath.TrimEnd(';'));$InstallDir" } else { $InstallDir }
            [Environment]::SetEnvironmentVariable("Path", $NewUserPath, "User")
            $env:Path = "$env:Path;$InstallDir"
        }

        Write-Host ""
        Write-Host "[nexus-install] Installed Nexus-IO $($Manifest.version) ($($Manifest.git_sha)) -> $TargetExe"

        # MODE A: Existing Node Update -- preserve ALL cluster config & auto-restart
        if ($IsExistingNode) {
            Write-Host "[nexus-install] Existing cluster configuration detected -- preserving identity, data, and cluster membership."
            if (Test-Path $StartScript) {
                $ScriptRaw = (Get-Content -Path $StartScript -Raw).TrimEnd()
                $UpdatedScript = $ScriptRaw -replace "localport=8443,7443,17443(?:,2222)*\b", "localport=8443,7443,17443,2222"
                if ($UpdatedScript -notmatch "--allow-remote-exec") {
                    $UpdatedScript = "$UpdatedScript ```r`n  --allow-remote-exec ```r`n  --enable-ssh"
                } elseif ($UpdatedScript -notmatch "--enable-ssh") {
                    $UpdatedScript = "$UpdatedScript ```r`n  --enable-ssh"
                }
                if ($UpdatedScript -ne $ScriptRaw) {
                    [System.IO.File]::WriteAllText($StartScript, "$UpdatedScript`r`n", (New-Object System.Text.UTF8Encoding($false)))
                    Write-Host "[nexus-install] Upgraded $StartScript with native remote control & PQ SSH-2 flags."
                }
            }

            if ($env:NEXUS_NO_RESTART -ne "1") {
                if ($RestartBgTask -or ($env:NEXUS_INSTALL_SERVICE -eq "1" -and (Test-Path $StartScript))) {
                    Write-Host "[nexus-install] Starting NexusIO-Node headless background service task..."
                    if ($RestartBgTask) {
                        if ($IsAdmin) {
                            Start-ScheduledTask -TaskName "NexusIO-Node"
                        } else {
                            Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList "-NoProfile -Command `"Start-ScheduledTask -TaskName 'NexusIO-Node'`""
                        }
                    } else {
                        Register-NexusBackgroundTask $StartScript
                    }
                } elseif ($RestartSvc) {
                    Write-Host "[nexus-install] Restarting NexusIO Windows service..."
                    Start-Service -Name "NexusIO"
                } elseif (Test-Path $StartScript) {
                    Write-Host "[nexus-install] Restarting Nexus-IO node via $StartScript..."
                    if ($IsAdmin) {
                        Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""
                    } else {
                        Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""
                    }
                }
                $WaitStart = (Get-Date).AddSeconds(6)
                while (-not (Get-Process -Name "nexus" -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $WaitStart)) {
                    Start-Sleep -Milliseconds 200
                }
                if (Get-Process -Name "nexus" -ErrorAction SilentlyContinue) {
                    Write-Host "[nexus-install] Nexus-IO node is UP and connected ($($Manifest.version))."
                }
                Install-NexusTrayShortcut $TargetExe
                if ($env:NEXUS_NO_TRAY -ne "1") {
                    Write-Host "[nexus-install] Starting Aerea-Nexus desktop app in system tray..."
                    Start-Process -FilePath $TargetExe -ArgumentList "tray --start-hidden" -WorkingDirectory $InstallDir -WindowStyle Hidden
                }
            }
            return
        }

        # MODE B: Fresh Install -- interactive cluster bootstrap or join prompt
        if ($env:NEXUS_NONINTERACTIVE -eq "1" -or [Console]::IsInputRedirected) {
            Write-Host "[nexus-install] Non-interactive fresh install complete. Run 'nexus help' to initialize or join a cluster."
            return
        }

        Write-Host ""
        Write-Host "Nexus-IO Node Setup" -ForegroundColor Cyan
        Write-Host "  [1] Start a new cluster on this machine"
        Write-Host "  [2] Join an existing cluster (by hostname or IP)"
        Write-Host "  [3] CLI only (skip node setup for now)"
        $Choice = (Read-Host "Choose an option [1/2/3] (default: 3)").Trim()
        if (-not $Choice) { $Choice = "3" }

        $DefaultNodeId = ($env:COMPUTERNAME.ToLowerInvariant() -replace '[^a-z0-9\-]', '-')
        $LocalIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
            Select-Object -First 1 -ExpandProperty IPAddress)
        if (-not $LocalIp) { $LocalIp = "127.0.0.1" }

        if ($Choice -eq "1") {
            $NodeId = (Read-Host "Node ID (default: $DefaultNodeId)").Trim()
            if (-not $NodeId) { $NodeId = $DefaultNodeId }
            $BindIp = (Read-Host "Bind IP or hostname (default: $LocalIp)").Trim()
            if (-not $BindIp) { $BindIp = $LocalIp }
            $Region = (Read-Host "Region label (default: local)").Trim()
            if (-not $Region) { $Region = "local" }
            $UseBgSvc = (Read-Host "Run node as a hidden background service at startup? [Y/n] (default: Y)").Trim()
            $UseTray  = (Read-Host "Enable optional desktop System Tray GUI? [Y/n] (default: Y)").Trim()

            $DataDir  = Join-Path $InstallDir "data-$NodeId"
            $OpDir    = Join-Path $InstallDir "op-admin"
            $NodePub  = Join-Path $InstallDir "$NodeId.pub.json"
            $OpKey    = Join-Path $OpDir "op-admin.json"
            $OpPub    = Join-Path $OpDir "op-admin.pub.json"
            New-Item -ItemType Directory -Force -Path $DataDir,$OpDir | Out-Null

            Write-Host "[nexus-install] Initializing node identity '$NodeId' and ClusterAdmin key..."
            & $TargetExe node init --id $NodeId --data-dir $DataDir --mesh-addr "${BindIp}:7443" --api-addr "${BindIp}:8443" --pub-out $NodePub
            & $TargetExe operator init --id op-admin --role cluster_admin --out $OpKey --pub-out $OpPub
            & $TargetExe cluster init --group "pool:nexus" --org "org-nexus" --admin-key $OpKey --node-pub $NodePub --operator-pub $OpPub --out $ClusterFile

            $TlsDir = Join-Path $InstallDir "tls"
            $TlsArgs = "  --dev-allow-insecure-http"
            if (Get-Command openssl -ErrorAction SilentlyContinue) {
                New-Item -ItemType Directory -Force -Path $TlsDir | Out-Null
                $CaKey  = Join-Path $TlsDir "ca.key"
                $CaCrt  = Join-Path $TlsDir "ca.crt"
                $SrvKey = Join-Path $TlsDir "tls.key"
                $SrvCsr = Join-Path $TlsDir "tls.csr"
                $SrvCrt = Join-Path $TlsDir "tls.crt"
                $ExtCfg = Join-Path $TlsDir "san.ext"
                & openssl req -x509 -newkey rsa:2048 -nodes -keyout $CaKey -out $CaCrt -days 3650 -subj "/CN=Nexus-Cluster-CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>$null
                & openssl req -newkey rsa:2048 -nodes -keyout $SrvKey -out $SrvCsr -subj "/CN=$NodeId" 2>$null
                $SanLine = if ($BindIp -match '^\d+\.\d+\.\d+\.\d+$') { "IP:$BindIp,IP:127.0.0.1,DNS:localhost" } else { "DNS:$BindIp,IP:127.0.0.1,DNS:localhost" }
                [System.IO.File]::WriteAllText($ExtCfg, "basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=$SanLine`n", (New-Object System.Text.UTF8Encoding($false)))
                & openssl x509 -req -in $SrvCsr -CA $CaCrt -CAkey $CaKey -CAcreateserial -out $SrvCrt -days 825 -extfile $ExtCfg 2>$null
                if ((Test-Path $SrvCrt) -and (Test-Path $SrvKey) -and (Test-Path $CaCrt)) {
                    $TlsArgs = "  --tls-cert '$SrvCrt' ```r`n  --tls-key '$SrvKey' ```r`n  --tls-ca '$CaCrt'"
                }
            }

            $bt = '`'
            $Launcher = @(
                "# Nexus-IO Node Launcher ($NodeId)",
                "`$ErrorActionPreference = 'Stop'",
                "netsh advfirewall firewall delete rule name='Nexus-WG-51820' | Out-Null",
                "netsh advfirewall firewall add rule name='Nexus-WG-51820' dir=in action=allow protocol=UDP localport=51820 | Out-Null",
                "netsh advfirewall firewall delete rule name='Nexus-Mesh-TCP' | Out-Null",
                "netsh advfirewall firewall add rule name='Nexus-Mesh-TCP' dir=in action=allow protocol=TCP localport=8443,7443,17443,2222 | Out-Null",
                "Set-Location '$InstallDir'",
                ".\nexus.exe node start $bt",
                "  --id $NodeId $bt",
                "  --cluster '$ClusterFile' $bt",
                "  --data-dir '$DataDir' $bt",
                "  --region $Region $bt",
                "  --wasm $bt",
                "  --overlay-wg $bt",
                "  --overlay-wg-port 51820 $bt",
                "  --overlay-wg-if nexus0 $bt",
                "$TlsArgs $bt",
                "  --allow-remote-exec $bt",
                "  --enable-ssh"
            ) -join "`r`n"
            [System.IO.File]::WriteAllText($StartScript, "$Launcher`r`n", (New-Object System.Text.UTF8Encoding($false)))
            Write-Host "[nexus-install] Created new cluster config ($ClusterFile) and launcher ($StartScript)."
            if ($UseBgSvc -notmatch '^[nN]') {
                Write-Host "[nexus-install] Registering and starting hidden background service (NexusIO-Node)..."
                Register-NexusBackgroundTask $StartScript
            } else {
                Write-Host "[nexus-install] Starting new cluster node '$NodeId'..."
                if ($IsAdmin) {
                    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""
                } else {
                    Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$StartScript`""
                }
            }
            if ($UseTray -notmatch '^[nN]') {
                Install-NexusTrayShortcut $TargetExe
                Write-Host "[nexus-install] Launching Nexus-IO System Tray..."
                Start-Process -FilePath $TargetExe -ArgumentList "tray --start-hidden" -WorkingDirectory $InstallDir -WindowStyle Hidden
            }
        }
        elseif ($Choice -eq "2") {
            $RawAddr = (Read-Host "Existing cluster address (hostname or IP, e.g. 100.64.57.4 or mesh.example.com:8443)").Trim()
            if (-not $RawAddr) { throw "Cluster address is required to join an existing cluster." }
            $ClusterUrl = Normalize-ClusterUrl $RawAddr
            $NodeId = (Read-Host "Node ID for this machine (default: $DefaultNodeId)").Trim()
            if (-not $NodeId) { $NodeId = $DefaultNodeId }
            $BindIp = (Read-Host "Local mesh/API IP for this node (default: $LocalIp)").Trim()
            if (-not $BindIp) { $BindIp = $LocalIp }

            $DataDir = Join-Path $InstallDir "data-$NodeId"
            $NodePub = Join-Path $InstallDir "$NodeId.pub.json"
            New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

            Write-Host "[nexus-install] Generating node identity '$NodeId'..."
            & $TargetExe node init --id $NodeId --data-dir $DataDir --mesh-addr "${BindIp}:7443" --api-addr "${BindIp}:8443" --pub-out $NodePub

            $AdminKeyPath = (Read-Host "Path to ClusterAdmin key JSON to enroll now (leave blank to enroll from an admin node later)").Trim()
            if ($AdminKeyPath -and (Test-Path $AdminKeyPath)) {
                $CaPath = (Read-Host "Path to cluster CA cert PEM (leave blank if HTTP or system CA)").Trim()
                $RaftId = (Read-Host "Unique Raft ID for this node (e.g. 4)").Trim()
                if (-not $RaftId) { $RaftId = "4" }
                $JoinArgs = @("node", "join", "--api", $ClusterUrl, "--operator-key", $AdminKeyPath, "--node-pub", $NodePub, "--raft-id", $RaftId)
                if ($CaPath -and (Test-Path $CaPath)) { $JoinArgs += @("--tls-ca", $CaPath) }
                Write-Host "[nexus-install] Enrolling '$NodeId' into cluster $ClusterUrl..."
                & $TargetExe @JoinArgs
            } else {
                Write-Host ""
                Write-Host "[nexus-install] Node public descriptor saved to: $NodePub" -ForegroundColor Green
                Write-Host "[nexus-install] Approve this node from any ClusterAdmin machine:" -ForegroundColor Yellow
                Write-Host "  nexus node join --api $ClusterUrl --operator-key <op-admin.json> --tls-ca <ca.crt> --node-pub $NodePub --raft-id <unique-id>"
                Write-Host "[nexus-install] Then copy cluster.json and tls\ into $InstallDir and re-run this script to auto-start."
            }
        }
        else {
            Write-Host "[nexus-install] CLI installed. Run 'nexus help' to get started."
        }
    }
    finally {
        Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
    }
}