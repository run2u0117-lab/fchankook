@echo off
"C:\Program Files\Cloudflare\cloudflared.exe" tunnel --url http://localhost:3100 --logfile "C:\ProgramData\cloudflared\quick_tunnel.log"
