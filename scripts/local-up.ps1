$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$localDir = Join-Path $root ".local"
$logsDir = Join-Path $localDir "logs"
$networkName = "shaadi-local"
$containerName = "shaadi-dynamodb-local"
$volumeName = "shaadi-dynamodb-data"
$tableName = "SeatingTable"
$endpoint = "http://127.0.0.1:8000"

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null
$env:AWS_ACCESS_KEY_ID = "local"
$env:AWS_SECRET_ACCESS_KEY = "local"
$env:AWS_DEFAULT_REGION = "ap-south-1"
$env:AWS_EC2_METADATA_DISABLED = "true"
$env:AWS_MAX_ATTEMPTS = "1"
$env:NO_PROXY = "127.0.0.1,localhost"
$env:no_proxy = $env:NO_PROXY
$env:SAM_CLI_TELEMETRY = "0"

function Test-DockerResource([string]$kind, [string]$name) {
    switch ($kind) {
        "network" { $resources = @(& docker network ls --format "{{.Name}}") }
        "volume" { $resources = @(& docker volume ls --format "{{.Name}}") }
        "container" { $resources = @(& docker ps -a --format "{{.Names}}") }
        default { throw "Unsupported Docker resource type: $kind" }
    }
    if ($LASTEXITCODE -ne 0) { throw "Could not list Docker $kind resources." }
    return $resources -contains $name
}

function Wait-ForHttp([string]$url, [string]$label, [string]$logPath, [int]$processId) {
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        if (-not (Get-Process -Id $processId -ErrorAction SilentlyContinue)) {
            throw "$label stopped before becoming ready. See $logPath"
        }
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 20
            if ($response.StatusCode -eq 200) {
                Write-Host "$label is ready at $url"
                return
            }
        } catch {
            Start-Sleep -Seconds 1
        }
    }
    throw "$label did not become ready. See $logPath"
}

if (-not (Test-DockerResource "network" $networkName)) {
    & docker network create $networkName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create Docker network $networkName." }
}

if (-not (Test-DockerResource "volume" $volumeName)) {
    & docker volume create $volumeName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create Docker volume $volumeName." }
}

if (Test-DockerResource "container" $containerName) {
    $running = & docker inspect --format '{{.State.Running}}' $containerName
    if ($running -eq "true") {
        & docker stop $containerName | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Could not stop $containerName for volume preparation." }
    }
}

& docker run --rm --user 0:0 --entrypoint /bin/sh `
    -v "${volumeName}:/data" `
    amazon/dynamodb-local:latest `
    -c "chown -R 1000:1000 /data"
if ($LASTEXITCODE -ne 0) { throw "Could not prepare DynamoDB Local volume permissions." }

if (Test-DockerResource "container" $containerName) {
    & docker start $containerName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not start $containerName." }
} else {
    & docker run -d `
        --name $containerName `
        --network $networkName `
        --network-alias dynamodb-local `
        -p 8000:8000 `
        -v "${volumeName}:/home/dynamodblocal/data" `
        amazon/dynamodb-local:latest `
        -jar DynamoDBLocal.jar -sharedDb -dbPath /home/dynamodblocal/data | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not start DynamoDB Local." }
}

$ddbReady = $false
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect("127.0.0.1", 8000)
        $ddbReady = $true
    } catch {
        Start-Sleep -Seconds 1
    } finally {
        $client.Dispose()
    }
    if ($ddbReady) { break }
}
if (-not $ddbReady) { throw "DynamoDB Local did not become ready on port 8000." }

$tableList = $null
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    try {
        $tableListJson = & aws dynamodb list-tables --endpoint-url $endpoint --region ap-south-1 --cli-connect-timeout 2 --cli-read-timeout 5 --output json 2>&1
    } catch {
        $tableListJson = $null
    }
    if ($LASTEXITCODE -eq 0) {
        $tableList = $tableListJson | ConvertFrom-Json
        break
    }
    Start-Sleep -Seconds 1
}
if (-not $tableList) { throw "DynamoDB Local accepted connections but its API did not become ready." }
if ($tableList.TableNames -notcontains $tableName) {
    & aws dynamodb create-table `
        --table-name $tableName `
        --attribute-definitions AttributeName=PK,AttributeType=S AttributeName=SK,AttributeType=S `
        --key-schema AttributeName=PK,KeyType=HASH AttributeName=SK,KeyType=RANGE `
        --billing-mode PAY_PER_REQUEST `
        --endpoint-url $endpoint `
        --region ap-south-1 `
        --output json | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create DynamoDB Local table $tableName." }
}

$template = Join-Path $root "infra\template.yaml"
$buildDir = Join-Path $root ".aws-sam\build"
& sam build --use-container --template-file $template --build-dir $buildDir
if ($LASTEXITCODE -ne 0) { throw "SAM Docker build failed." }

$samCommand = (Get-Command sam.cmd -ErrorAction Stop).Source
$builtTemplate = Join-Path $buildDir "template.yaml"
$envFile = Join-Path $root "infra\local-env.json"
$samOut = Join-Path $logsDir "sam-api.out.log"
$samErr = Join-Path $logsDir "sam-api.err.log"
$samCommandLine = "`"$samCommand`" local start-api --template `"$builtTemplate`" --host 127.0.0.1 --port 3000 --docker-network $networkName --env-vars `"$envFile`""
$samProcess = Start-Process -FilePath $env:ComSpec -ArgumentList "/d /c `"$samCommandLine`"" -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardOutput $samOut -RedirectStandardError $samErr
@{ pid = $samProcess.Id; started = (Get-Process -Id $samProcess.Id).StartTime.ToUniversalTime().ToString("o") } |
    ConvertTo-Json | Set-Content -Path (Join-Path $localDir "sam-api.pid.json")
Wait-ForHttp "http://127.0.0.1:3000/health" "SAM local API" $samOut $samProcess.Id

$frontendDir = Join-Path $root "frontend"
$viteEntry = Join-Path $frontendDir "node_modules\vite\bin\vite.js"
if (-not (Test-Path $viteEntry)) { throw "Frontend dependencies are missing. Run npm install in frontend first." }
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$viteOut = Join-Path $logsDir "vite.out.log"
$viteErr = Join-Path $logsDir "vite.err.log"
$env:VITE_API_BASE_URL = "http://127.0.0.1:3000"
$viteProcess = Start-Process -FilePath $nodePath -ArgumentList "`"$viteEntry`" --host 127.0.0.1 --port 5173" -WorkingDirectory $frontendDir -PassThru -WindowStyle Hidden -RedirectStandardOutput $viteOut -RedirectStandardError $viteErr
@{ pid = $viteProcess.Id; started = (Get-Process -Id $viteProcess.Id).StartTime.ToUniversalTime().ToString("o") } |
    ConvertTo-Json | Set-Content -Path (Join-Path $localDir "vite.pid.json")
Wait-ForHttp "http://127.0.0.1:5173" "Vite frontend" $viteOut $viteProcess.Id

Write-Host ""
Write-Host "Shaadi Seating Solver is running locally."
Write-Host "Frontend: http://127.0.0.1:5173"
Write-Host "SAM API:  http://127.0.0.1:3000"
Write-Host "DynamoDB: http://127.0.0.1:8000 (persistent Docker volume: $volumeName)"
Write-Host "Stop with: npm run local:down"
