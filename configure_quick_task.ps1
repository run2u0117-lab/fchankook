$ProgressPreference = 'SilentlyContinue'

$action = New-ScheduledTaskAction -Execute "C:\Program Files\Cloudflare\cloudflared.exe" -Argument "tunnel --url http://localhost:3100 --logfile C:\ProgramData\cloudflared\quick_tunnel.log" -WorkingDirectory "C:\ProgramData\cloudflared"
$triggerBoot = New-ScheduledTaskTrigger -AtStartup
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "HANTA" -LogonType Interactive -RunLevel Limited

Unregister-ScheduledTask -TaskName 'FCHankook_QuickTunnel' -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'FCHankook_QuickTunnel' -Action $action -Trigger @($triggerBoot, $triggerLogon) -Settings $settings -Principal $principal

Get-ScheduledTask -TaskName 'FCHankook_QuickTunnel'
