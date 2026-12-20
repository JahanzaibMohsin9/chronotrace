# Run from PowerShell with Node.js and npm on PATH.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot 'frontend')
if (-not (Test-Path -LiteralPath 'node_modules/next/package.json')) {
    npm ci
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
npm run dev -- --port 3000
