# DO NOT EDIT. Generated from tools/config/pkl/scripts/tests/differential/lsp-completion-native-parent.ps1.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
param([Parameter(Mandatory = $true)][int]$ParentProcessId)
$entry = Get-CimInstance Win32_Process -Filter "ProcessId=$ParentProcessId"; if ($entry.Name -eq "cmd.exe") { $entry = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $entry.ParentProcessId) }; $entry | Select-Object ProcessId,ExecutablePath,ParentProcessId | ConvertTo-Json -Compress
