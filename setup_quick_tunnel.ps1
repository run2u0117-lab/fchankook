$ProgressPreference = 'SilentlyContinue'

Write-Host "1. Checking and stopping any previous cloudflared processes..."
Stop-ScheduledTask -TaskName 'FCHankook_QuickTunnel' -ErrorAction SilentlyContinue
Stop-Process -Name cloudflared -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

$logFile = "C:\ProgramData\cloudflared\quick_tunnel.log"
$urlFile = "C:\ProgramData\cloudflared\current_url.txt"
$webUrlFile = "C:\Users\HANTA\project\fchankook_app\public\tunnel_url.txt"

if (Test-Path $logFile) {
    Remove-Item -Force $logFile -ErrorAction SilentlyContinue
}

Write-Host "2. Registering Scheduled Task 'FCHankook_QuickTunnel'..."
$action = New-ScheduledTaskAction -Execute "C:\Program Files\Cloudflare\cloudflared.exe" -Argument "tunnel --url http://localhost:3100 --logfile C:\ProgramData\cloudflared\quick_tunnel.log" -WorkingDirectory "C:\ProgramData\cloudflared"
$triggerBoot = New-ScheduledTaskTrigger -AtStartup
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

Unregister-ScheduledTask -TaskName 'FCHankook_QuickTunnel' -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'FCHankook_QuickTunnel' -Action $action -Trigger @($triggerBoot, $triggerLogon) -Settings $settings -Principal $principal

Write-Host "3. Starting Scheduled Task..."
Start-ScheduledTask -TaskName 'FCHankook_QuickTunnel'

Write-Host "4. Waiting for Quick Tunnel URL..."
$tunnelUrl = ""
for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $logFile) {
        $content = Get-Content $logFile -Raw -ErrorAction SilentlyContinue
        if ($content -match 'https://[a-zA-Z0-9\.\-]+\.trycloudflare\.com') {
            $tunnelUrl = $matches[0]
            break
        }
    }
}

if ($tunnelUrl) {
    Set-Content -Path $urlFile -Value $tunnelUrl -Encoding UTF8
    Set-Content -Path $webUrlFile -Value $tunnelUrl -Encoding UTF8
    Write-Host "SUCCESS: Quick Tunnel is LIVE!"
    Write-Host "URL: $tunnelUrl"
} else {
    Write-Host "ERROR: Failed to obtain Quick Tunnel URL within 25 seconds."
    if (Test-Path $logFile) {
        Get-Content $logFile -Tail 20
    }
}
