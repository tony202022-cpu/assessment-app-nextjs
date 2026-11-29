param([Parameter(Mandatory)][string]$Stack, [switch]$PrintOnly, [switch]$CreditOnly, [switch]$DraftOnly, [switch]$ExpiryOnly, [switch]$VisibilityOnly, [switch]$FactoryOnly)
$ErrorActionPreference = 'Stop'
$Stack = (Resolve-Path -LiteralPath $Stack).Path
if (Test-Path (Join-Path $Stack 'supabase/.temp/project-ref')) { throw 'The stack is linked.' }
if (Get-ChildItem -Force -File .env* | Where-Object Name -ne '.env.example') {
  throw 'Unexpected application environment file.'
}
$status = npx.cmd --yes supabase@2.81.3 --workdir $Stack status -o json 2>$null | ConvertFrom-Json
$api = [uri]$status.API_URL
if ($api.Host -notin @('127.0.0.1','localhost') -or $api.Port -ne 54321) { throw 'Unexpected local API.' }
if (-not $status.SERVICE_ROLE_KEY -or -not $status.ANON_KEY) { throw 'Local keys unavailable.' }
if (Test-NetConnection 127.0.0.1 -Port 3000 -InformationLevel Quiet -WarningAction SilentlyContinue) {
  throw 'Port 3000 already in use.'
}
$env:SUPABASE_URL = 'http://127.0.0.1:54321'
$env:NEXT_PUBLIC_SUPABASE_URL = $env:SUPABASE_URL
$env:SUPABASE_SERVICE_ROLE_KEY = $status.SERVICE_ROLE_KEY
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY = $status.ANON_KEY
$env:ADMIN_ACTIVATION_SECRET = [guid]::NewGuid().ToString('N')
$env:ADMIN_ACTION_ACTOR_ID = 'phase2-browser-fixture'
$env:ADMIN_ACTION_CAPABILITIES = 'assessment-access.company.issue,assessment-access.individual.issue,credits.add,credits.remove,credits.restore,reports.read'
$env:REPORT_EMAIL_LOCAL_TEST = '1'
if (-not $env:PHASE2_BROWSER_PATH) {
  $env:PHASE2_BROWSER_PATH = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
}
$next = node -p "require.resolve('next/dist/bin/next')"
if ($LASTEXITCODE -or -not $next) { throw 'Next.js is unavailable.' }
$command = if ($FactoryOnly) { 'dev' } else { 'start' }
if ($FactoryOnly) { $env:FACTORY_E2E_LOCAL = '1' }
$server = Start-Process node -ArgumentList ('"' + $next + '"'),$command,'--hostname','127.0.0.1','--port','3000' -WindowStyle Hidden -PassThru
try {
  $ready = $false
  for ($i=0; $i -lt 25; $i++) {
    try {
      $null = Invoke-WebRequest 'http://127.0.0.1:3000/api/health' -TimeoutSec 3
      $ready = $true
      break
    } catch { Start-Sleep -Seconds 1 }
  }
  if (-not $ready) { throw 'Local app not ready. Build with loopback Supabase settings first.' }
  if ($FactoryOnly) {
    node tests/e2e/factory-browser-acceptance.mjs
  } elseif ($VisibilityOnly) {
    node tests/e2e/administration-visibility-acceptance.mjs
  } elseif ($ExpiryOnly) {
    node tests/e2e/administration-expiry-acceptance.mjs
  } elseif ($DraftOnly) {
    node tests/e2e/administration-draft-boundary.mjs
  } elseif ($CreditOnly) {
    node tests/e2e/administration-credit-acceptance.mjs
  } elseif ($PrintOnly) {
    node tests/e2e/phase2-print-routes.mjs
  } else {
    node tests/integration/phase2-report-email.mjs
    if ($LASTEXITCODE) { throw 'Mailpit test failed.' }
    node tests/e2e/phase2-existing-company.mjs
  }
  if ($LASTEXITCODE) { throw 'Browser test failed.' }
} finally {
  if (-not $server.HasExited) { Stop-Process -Id $server.Id }
}
