param([switch]$SkipInstall)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath (Join-Path $projectRoot "pano_overlays")
try {
    if (-not $SkipInstall) {
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw "Pano Overlays dependency install failed (npm ci, exit $LASTEXITCODE)." }
    }
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw "Pano Overlays tests failed (exit $LASTEXITCODE)." }

    & npm.cmd run build:panopro
    if ($LASTEXITCODE -ne 0) { throw "Pano Overlays bundle build failed (exit $LASTEXITCODE)." }
}
finally {
    Pop-Location
}
