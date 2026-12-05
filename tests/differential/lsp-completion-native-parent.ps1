param([Parameter(Mandatory = $true)][int]$ParentProcessId)
$entry = Get-CimInstance Win32_Process -Filter "ProcessId=$ParentProcessId"; if ($entry.Name -eq "cmd.exe") { $entry = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $entry.ParentProcessId) }; $entry | Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress
