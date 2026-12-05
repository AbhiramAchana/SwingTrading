param([switch]$Register)
$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$python = (Get-Command python.exe -ErrorAction Stop).Source
if (-not $Register) {
    & $python (Join-Path $project 'refresh_dev.py') --scheduled
    exit $LASTEXITCODE
}
$ist = [TimeZoneInfo]::FindSystemTimeZoneById('India Standard Time')
$nowIndia = [TimeZoneInfo]::ConvertTimeFromUtc([datetime]::UtcNow, $ist)
$nextIndia = $nowIndia.Date.AddHours(17).AddMinutes(30)
if ($nextIndia -le $nowIndia) { $nextIndia = $nextIndia.AddDays(1) }
$localTime = [TimeZoneInfo]::ConvertTimeToUtc($nextIndia,$ist).ToLocalTime()
$action = New-ScheduledTaskAction -Execute $python -Argument ('"' + (Join-Path $project 'refresh_dev.py') + '" --scheduled') -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -Daily -At $localTime
Register-ScheduledTask -TaskName 'Swing Desk Dev NSE Refresh' -Action $action -Trigger $trigger -Description 'Refreshes the local Swing Desk dev snapshot at 17:30 India time. Does not deploy.'
