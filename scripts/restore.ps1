<#
  Replaces the PIMS database with a backup. Stop the PIMS app first.
  Example: .\scripts\restore.ps1 -Archive D:\pims-backup\pims-20260101-010000.archive.gz
#>
param(
  [Parameter(Mandatory)] [string] $Archive,
  [int] $Port = 27018,
  [string] $MongoRestore = 'C:\Program Files\MongoDB\Tools\100\bin\mongorestore.exe',
  [int] $AppPort = 4000,
  [switch] $Yes
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Archive)) { throw "Backup not found: $Archive" }
if (-not (Test-Path -LiteralPath $MongoRestore)) { throw "mongorestore not found: $MongoRestore. Install the MongoDB Database Tools or use -MongoRestore." }
if (Get-NetTCPConnection -State Listen -LocalPort $AppPort -ErrorAction SilentlyContinue) { throw "Something is still running on port $AppPort. Stop the PIMS service first." }

if (-not $Yes) {
  Write-Host "This REPLACES the current data on port $Port with: $Archive" -ForegroundColor Yellow
  if ((Read-Host 'Type RESTORE to continue') -cne 'RESTORE') { Write-Host 'Nothing was changed.'; exit 1 }
}
& $MongoRestore "--uri=mongodb://127.0.0.1:$Port/?replicaSet=rs0" --drop --oplogReplay --gzip "--archive=$Archive"
if ($LASTEXITCODE -ne 0) { throw "The restore failed (code $LASTEXITCODE). Do not start the app. Try again or use another backup." }
Write-Host 'Restore finished. Start the PIMS service again.'
Write-Host 'Issued transmittal PDFs are in the "transmittals" folder next to the backup. Copy missing ones back to DATA_DIR\transmittals.'
Write-Host 'Pictures of finished work are in the "work-images" folder next to the backup. Copy missing ones back to DATA_DIR\work-images.'
