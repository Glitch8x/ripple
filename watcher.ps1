while($true) {
    Write-Host "🌊 Ripple Watcher: Relaunching Server..." -ForegroundColor Cyan
    npx tsx server/src/index.ts
    Write-Host "⚠️ Warning: Server process ended. Restarting in 1 second..." -ForegroundColor Yellow
    Start-Sleep -s 1
}
