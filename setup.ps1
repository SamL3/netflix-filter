<#
  Sets up and deploys Netflix Filter. Safe to run again: it keeps the existing keys and data.
    .\setup.ps1                 first run, or redeploy after changing files
    .\setup.ps1 -NewAccessKey   replace the access key (every browser will ask again)
    .\setup.ps1 -NewTmdbKey     replace the TMDB key
    .\setup.ps1 -NewLeavingKey  add or replace the optional key for Leaving soon
#>
param(
  [string]$App = 'nfs-filter',
  [string]$Group = 'rg-nfs',
  [string]$StorageLocation = 'westus3',
  [switch]$NewAccessKey,
  [switch]$NewTmdbKey,
  [switch]$NewLeavingKey
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Check($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed. See the message above." } }

$found = az staticwebapp show -n $App -g $Group --query name -o tsv
Check "Finding the Static Web App '$App' in '$Group'"
Write-Host "Found $found"

$settings = az staticwebapp appsettings list -n $App -g $Group -o json | Out-String | ConvertFrom-Json
Check 'Reading the app settings'
$tmdb = $settings.properties.TMDB_KEY
$access = $settings.properties.ACCESS_KEY
$leaving = $settings.properties.LEAVING_KEY

if (-not $tmdb -or $NewTmdbKey) {
  $secure = Read-Host 'Paste your TMDB API key or read token' -AsSecureString
  $tmdb = [System.Net.NetworkCredential]::new('', $secure).Password.Trim()
  if (-not $tmdb) { throw 'No TMDB key was entered.' }
}
if (-not $leaving -or $NewLeavingKey) {
  Write-Host 'Optional: a free key from https://developers.movieofthenight.com turns on the Leaving soon filter.'
  $secure = Read-Host 'Paste that key, or press Enter to skip' -AsSecureString
  $entered = [System.Net.NetworkCredential]::new('', $secure).Password.Trim()
  if ($entered) { $leaving = $entered } elseif (-not $leaving) { $leaving = 'none' }
}
if (-not $access -or $NewAccessKey) {
  # 20 characters from a 32-letter alphabet (100 bits)
  $alphabet = 'abcdefghijkmnpqrstuvwxyz23456789'
  $bytes = New-Object byte[] 20
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $chars = -join ($bytes | ForEach-Object { $alphabet[$_ % 32] })
  $access = (0..4 | ForEach-Object { $chars.Substring($_ * 4, 4) }) -join '-'
}

$storage = @(az storage account list -g $Group --query "[].name" -o tsv) | Where-Object { $_ -like 'nfsdata*' } | Select-Object -First 1
Check 'Listing storage accounts'
if (-not $storage) {
  $storage = 'nfsdata' + (Get-Random -Minimum 10000000 -Maximum 99999999)
  Write-Host "Creating storage account $storage"
  az storage account create -n $storage -g $Group -l $StorageLocation --sku Standard_LRS --min-tls-version TLS1_2 --allow-blob-public-access false -o none
  Check 'Creating the storage account'
}
az storage container-rm create --storage-account $storage -g $Group -n nfs -o none
Check 'Creating the storage container'
$dataKey = az storage account keys list -n $storage -g $Group --query "[0].value" -o tsv
Check 'Reading the storage key'

az staticwebapp appsettings set -n $App -g $Group --setting-names "TMDB_KEY=$tmdb" "ACCESS_KEY=$access" "LEAVING_KEY=$leaving" "DATA_ACCOUNT=$storage" "DATA_KEY=$dataKey" -o none
Check 'Saving the app settings'

$env:SWA_CLI_DEPLOYMENT_TOKEN = az staticwebapp secrets list -n $App -g $Group --query "properties.apiKey" -o tsv
Check 'Reading the deployment token'
try {
  npx --yes '@azure/static-web-apps-cli' deploy ./web --api-location ./api --api-language node --api-version 22 --env production
  Check 'Deploying'
} finally { Remove-Item Env:SWA_CLI_DEPLOYMENT_TOKEN -ErrorAction SilentlyContinue }

Write-Host ''
Write-Host 'Done. Your access key (save it in your password manager):' -ForegroundColor Green
Write-Host "  $access" -ForegroundColor Cyan
