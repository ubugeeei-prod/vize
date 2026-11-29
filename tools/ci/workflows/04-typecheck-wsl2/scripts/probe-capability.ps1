# DO NOT EDIT. Generated from tools/ci/workflows/04-typecheck-wsl2/scripts/probe-capability.ps1.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
param([switch]$CaptureOnly)
$ErrorActionPreference = 'Stop'
$mode = if ($CaptureOnly) { 'capture' } else { 'windows' }
node tools/benchmarks/scripts/wsl2-capability.ts $mode $env:WSL_CAPABILITY_OUT
if ($LASTEXITCODE -ne 0) { throw 'WSL2 capability is unqualified; retained artifacts contain the refusal' }
if (!$CaptureOnly) { 'WSL2 capability proven. Typecheck, mapper, editor and performance acceptance remain HOLD.' | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append }
