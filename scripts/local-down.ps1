$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$localDir = Join-Path $root ".local"

function Stop-TrackedProcess([string]$recordPath) {
    if (-not (Test-Path $recordPath)) { return }
    $record = Get-Content $recordPath -Raw | ConvertFrom-Json
    $rootProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($record.pid)" -ErrorAction SilentlyContinue
    if ($rootProcess) {
        $actualStart = (Get-Process -Id ([int]$record.pid)).StartTime.ToUniversalTime()
        $recordStart = [datetime]::Parse($record.started).ToUniversalTime()
        if ([math]::Abs(($actualStart - $recordStart).TotalSeconds) -gt 3) {
            $rootProcess = $null
        }
    }
    if ($rootProcess) {
        $all = @(Get-CimInstance Win32_Process)
        $descendantIds = New-Object System.Collections.Generic.List[int]
        $pending = New-Object System.Collections.Generic.Queue[int]
        $pending.Enqueue([int]$record.pid)
        while ($pending.Count -gt 0) {
            $parentId = $pending.Dequeue()
            foreach ($child in $all | Where-Object { $_.ParentProcessId -eq $parentId }) {
                $descendantIds.Add([int]$child.ProcessId)
                $pending.Enqueue([int]$child.ProcessId)
            }
        }
        $orderedDescendants = $descendantIds.ToArray()
        [array]::Reverse($orderedDescendants)
        foreach ($processId in $orderedDescendants) {
            Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
        }
        Stop-Process -Id ([int]$record.pid) -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $recordPath -Force
}

Stop-TrackedProcess (Join-Path $localDir "vite.pid.json")
Stop-TrackedProcess (Join-Path $localDir "sam-api.pid.json")

$containerName = "shaadi-dynamodb-local"
if (@(& docker ps --format "{{.Names}}") -contains $containerName) {
    & docker stop $containerName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not stop $containerName." }
} else {
    Write-Host "DynamoDB Local was not running."
}
Write-Host "Local API, frontend, and DynamoDB Local stopped. DynamoDB data remains in its Docker volume."
