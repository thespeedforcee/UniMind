$ErrorActionPreference = "Stop"

Set-Location (Split-Path -Parent $PSScriptRoot)
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$backendBuildRequirements = "..\backend\requirements-build.txt"
$backendEntryPoint = Join-Path $repoRoot "backend\desktop_entry.py"

python -m pip install -r $backendBuildRequirements
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

python -m PyInstaller --clean --noconfirm --onefile --name UniMindBackend `
  --distpath backend-dist --workpath build\pyinstaller --specpath build\pyinstaller --paths $repoRoot `
  --collect-all fpdf --collect-all pypdf $backendEntryPoint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx electron-builder --win nsis --publish never
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
