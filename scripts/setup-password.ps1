$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$secret = Read-Host 'Choose your Garage Ledger password (no length or complexity rules)' -AsSecureString
$confirm = Read-Host 'Enter it again' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
$ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirm)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ($plain -ne [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)) { throw 'Passwords do not match.' }
  if ($plain.Length -eq 0) { throw 'Enter a password.' }
  $plain | & node --env-file-if-exists=.env scripts/set-password.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Password setup failed.' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2)
  $plain = $null
}
