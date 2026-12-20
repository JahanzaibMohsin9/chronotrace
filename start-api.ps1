# Run from PowerShell with Python 3.12 on PATH.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot 'backend')
if (-not (Test-Path -LiteralPath '.venv')) {
    python -m venv .venv
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
$python = if (Test-Path -LiteralPath '.venv/Scripts/python.exe') { '.venv/Scripts/python.exe' } else { '.venv/bin/python' }
if (-not (Test-Path -LiteralPath '.venv/pyvenv.cfg')) { throw 'Python environment missing' }
& $python -c 'import importlib.util as u, sys; sys.exit(any(u.find_spec(name) is None for name in sys.argv[1:]))' uvicorn fastapi dotenv z3 httpx openai pytest multipart
if ($LASTEXITCODE) {
    & $python -m pip install -r requirements.txt
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
& $python -m uvicorn app.main:app --host 127.0.0.1 --port 8010
