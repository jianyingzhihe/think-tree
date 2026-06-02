$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$hostName = "127.0.0.1"
$port = 8890
$defaultFileName = "progress.md"
$desktopProgressFile = Join-Path (Join-Path $HOME "Desktop") $defaultFileName
$openUrl = "http://$hostName`:$port/?path=$([uri]::EscapeDataString($desktopProgressFile))"
$healthUrl = "http://$hostName`:$port/api/health"
$Host.UI.RawUI.WindowTitle = "Think Tree Service"

function Test-ThinkTreeReady {
    try {
        $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Invoke-PythonCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string] $Executable,
        [string[]] $PrefixArgs = @(),
        [string[]] $Args = @()
    )

    & $Executable @PrefixArgs @Args
}

function Test-PythonCandidate {
    param(
        [Parameter(Mandatory = $true)]
        [string] $Executable,
        [string[]] $PrefixArgs = @()
    )

    try {
        Invoke-PythonCommand -Executable $Executable -PrefixArgs $PrefixArgs -Args @("-c", "import fastapi, uvicorn; print('ok')") *> $null
        return $true
    } catch {
        return $false
    }
}

function Get-PythonCommand {
    $venvPython = Join-Path $projectRoot ".venv\Scripts\python.exe"
    $candidates = @()

    if (Test-Path $venvPython) {
        $candidates += [pscustomobject]@{
            Executable = $venvPython
            PrefixArgs = @()
        }
    }

    $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if ($pythonCommand) {
        $candidates += [pscustomobject]@{
            Executable = $pythonCommand.Source
            PrefixArgs = @()
        }
    }

    $pyCommand = Get-Command py -ErrorAction SilentlyContinue
    if ($pyCommand) {
        $candidates += [pscustomobject]@{
            Executable = $pyCommand.Source
            PrefixArgs = @("-3")
        }
    }

    foreach ($candidate in $candidates) {
        if (Test-PythonCandidate -Executable $candidate.Executable -PrefixArgs $candidate.PrefixArgs) {
            return $candidate
        }
    }

    throw "No usable Python runtime found. Tried .venv, python, and py -3."
}

$pythonCommand = Get-PythonCommand

if (Test-ThinkTreeReady) {
    Write-Host "Service is already running. Opening browser..." -ForegroundColor Yellow
    Start-Process $openUrl
    return
}

$helperCommand = @"
Start-Sleep -Milliseconds 800
for (`$i = 0; `$i -lt 30; `$i++) {
    try {
        `$response = Invoke-WebRequest -Uri '$healthUrl' -UseBasicParsing -TimeoutSec 2
        if (`$response.StatusCode -eq 200) {
            Start-Process '$openUrl'
            exit 0
        }
    } catch {
    }
    Start-Sleep -Milliseconds 500
}
"@

Start-Process powershell `
    -ArgumentList @("-NoProfile", "-WindowStyle", "Hidden", "-Command", $helperCommand) `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden

Write-Host ""
Write-Host "Starting Think Tree..." -ForegroundColor Green
Write-Host "The browser will open automatically when ready." -ForegroundColor Green
Write-Host "Close this window to stop the service." -ForegroundColor Cyan
Write-Host "Python: $($pythonCommand.Executable) $($pythonCommand.PrefixArgs -join ' ')" -ForegroundColor DarkGray
Write-Host ""

Set-Location $projectRoot
Invoke-PythonCommand -Executable $pythonCommand.Executable -PrefixArgs $pythonCommand.PrefixArgs -Args @(
    "-m",
    "uvicorn",
    "app:app",
    "--host",
    $hostName,
    "--port",
    "$port"
)
