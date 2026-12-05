param([Parameter(Mandatory = $true)][string]$RunnerTemp)
$ErrorActionPreference = 'Stop'
$destination = Join-Path $RunnerTemp 'completion-observer-windows-driver'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'observe.ts') -Destination $destination
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'pins.json') -Destination $destination
