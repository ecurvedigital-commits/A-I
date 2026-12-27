<#
  Makes the HTTPS certificate for the office network. No internet needed.
  Example: .\scripts\create-certificate.ps1 -Names pims-server,192.168.1.20 -Password "a long password"
  Result:  pims.pfx for the server (keep it secret) and pims-root.cer to install on every staff computer.
  The private key of the root certificate is not kept, so nobody can use it to make other certificates.
#>
param(
  [Parameter(Mandatory)] [string[]] $Names,
  [Parameter(Mandatory)] [string] $Password,
  [string] $OutDir = 'C:\pims-data\certificate',
  [int] $Years = 2
)
$ErrorActionPreference = 'Stop'
$Names = @($Names | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$pfx = Join-Path $OutDir 'pims.pfx'
$cer = Join-Path $OutDir 'pims-root.cer'
if ((Test-Path $pfx) -or (Test-Path $cer)) { throw "A certificate already exists in $OutDir. Move it away first." }
New-Item -ItemType Directory -Force $OutDir | Out-Null

$store = 'Cert:\CurrentUser\My'
$until = (Get-Date).AddYears($Years)
$root = $null; $server = $null
try {
  $root = New-SelfSignedCertificate -Subject 'CN=PIMS Office Root' -CertStoreLocation $store -KeyUsage CertSign, CRLSign -KeyLength 3072 -HashAlgorithm SHA256 -NotAfter $until -TextExtension '2.5.29.19={critical}{text}ca=1&pathlength=0'
  $san = ($Names | ForEach-Object { $ip = $null; if ([Net.IPAddress]::TryParse($_, [ref]$ip)) { "IPAddress=$_" } else { "DNS=$_" } }) -join '&'
  $server = New-SelfSignedCertificate -Subject "CN=$($Names[0])" -Signer $root -CertStoreLocation $store -KeyExportPolicy Exportable -KeyLength 2048 -HashAlgorithm SHA256 -NotAfter $until -TextExtension "2.5.29.17={text}$san", '2.5.29.37={text}1.3.6.1.5.5.7.3.1'
  Export-PfxCertificate -Cert $server -FilePath $pfx -Password (ConvertTo-SecureString $Password -AsPlainText -Force) -ChainOption EndEntityCertOnly | Out-Null
  Export-Certificate -Cert $root -FilePath $cer | Out-Null
} finally {
  # Leave nothing behind in this user's certificate store.
  foreach ($c in @($server, $root)) { if ($c) { Remove-Item "$store\$($c.Thumbprint)" -DeleteKey -ErrorAction SilentlyContinue } }
  $copy = if ($root) { "Cert:\CurrentUser\CA\$($root.Thumbprint)" }
  if ($copy -and (Test-Path $copy)) { Remove-Item $copy }
}
Write-Host "Server certificate: $pfx (valid until $($until.ToString('yyyy-MM-dd')))"
Write-Host "For staff computers: $cer"
