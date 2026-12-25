# DO NOT EDIT. Generated from tools/ci/workflows/04-typecheck-wsl2/scripts/initialize-capability.ps1.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
$ErrorActionPreference = 'Stop'
$out = Join-Path $env:RUNNER_TEMP 'vize-wsl2/capability'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$source = git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Cannot retain checkout identity' }
@{ schemaVersion = 1; status = 'UNQUALIFIED'; source = $source; performanceAcceptance = 'HOLD'; measurements = @(); reason = 'WSL2 capability probe has not completed' } | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 (Join-Path $out 'status.json')
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, TotalVisibleMemorySize | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $out 'windows-os.json')
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors, VirtualizationFirmwareEnabled | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $out 'windows-cpu.json')
$drive = [System.IO.Path]::GetPathRoot($out)
$volume = Get-Volume -DriveLetter $drive.Substring(0, 1)
@{ DriveLetter = [string]$volume.DriveLetter; FileSystem = [string]$volume.FileSystem; FileSystemType = [string]$volume.FileSystemType; Size = $volume.Size; SizeRemaining = $volume.SizeRemaining } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $out 'windows-volume.json')
"WSL_CAPABILITY_OUT=$out" | Out-File -FilePath $env:GITHUB_ENV -Append
