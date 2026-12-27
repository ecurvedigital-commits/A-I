<#
  Installs a separate MongoDB for PIMS as a Windows service (port 27018, this computer only).
  Run once in PowerShell "as administrator". An existing MongoDB on port 27017 is not touched.
#>
#Requires -RunAsAdministrator
param([string] $DataRoot = 'C:\pims-data\mongo', [int] $Port = 27018, [string] $ServiceName = 'PIMS-MongoDB')
$ErrorActionPreference = 'Stop'
if (Get-Service $ServiceName -ErrorAction SilentlyContinue) { throw "The service $ServiceName already exists. Nothing was changed." }
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "Port $Port is already in use. Nothing was changed." }
$mongod = Get-ChildItem 'C:\Program Files\MongoDB\Server\*\bin\mongod.exe' | Sort-Object { [version]$_.VersionInfo.FileVersionRaw } -Descending | Select-Object -First 1
if (-not $mongod) { throw 'Install MongoDB Community Server first.' }

New-Item -ItemType Directory -Force "$DataRoot\db", "$DataRoot\log" | Out-Null
$config = @"
storage:
  dbPath: $DataRoot\db
systemLog:
  destination: file
  logAppend: true
  path: $DataRoot\log\mongod.log
net:
  port: $Port
  bindIp: 127.0.0.1
replication:
  replSetName: rs0
"@
[IO.File]::WriteAllText("$DataRoot\mongod.cfg", $config)
& $mongod.FullName --config "$DataRoot\mongod.cfg" --install --serviceName $ServiceName --serviceDisplayName 'PIMS MongoDB'
if ($LASTEXITCODE -ne 0) { throw 'The MongoDB service could not be installed.' }
Set-Service $ServiceName -StartupType Automatic
Start-Service $ServiceName
$env:PIMS_MONGO_PORT = "$Port"
node (Join-Path $PSScriptRoot 'init-replica-set.mjs')
if ($LASTEXITCODE -ne 0) { throw 'The replica set could not be created.' }
