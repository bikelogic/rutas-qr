[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')][string]$ProjectId,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9_-]+$')][string]$SpreadsheetId,
    [Parameter(Mandatory)][string[]]$Operators,
    [switch]$UpdateAssets
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$gcloudPath = (Get-Command gcloud -ErrorAction Stop).Source
$region = 'europe-southwest1'
$job = 'bikelogic-rutas'
$repository = 'bikelogic'
$secret = 'bikelogic-maps-key'
$runtimeName = 'bikelogic-run'
$builderName = 'bikelogic-build'
$runtimeIdentity = "$runtimeName@$ProjectId.iam.gserviceaccount.com"
$builderIdentity = "$builderName@$ProjectId.iam.gserviceaccount.com"
$privateBucket = "gs://$ProjectId-bikelogic-private"
$buildBucket = "gs://$ProjectId-bikelogic-build"
$image = "$region-docker.pkg.dev/$ProjectId/$repository/rutas:latest"

function Invoke-Gcloud {
    & $gcloudPath @args
    if ($LASTEXITCODE -ne 0) {
        throw "Google Cloud no completó la operación $($args[0..1] -join ' '). Revisa el error anterior."
    }
}

function Test-GcloudResource {
    # Windows PowerShell convierte stderr en una excepción al redirigirlo con Stop.
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $output = & $gcloudPath @args 2>&1
    if ($LASTEXITCODE -eq 0) { return $true }

    $message = $output -join [Environment]::NewLine
    if ($message -match '\b(NOT_FOUND|404)\b') { return $false }
    throw "Google Cloud no pudo comprobar el recurso ($($args[0..2] -join ' ')).`n$message"
}

function Grant-ServiceAccountUse {
    param([string]$ServiceAccount)
    Invoke-Gcloud iam service-accounts add-iam-policy-binding $ServiceAccount --project=$ProjectId `
        --member=$deployer --role=roles/iam.serviceAccountUser --quiet | Out-Null
}

$operatorsToGrant = $Operators | ForEach-Object { $_.Trim() } | Sort-Object -Unique
foreach ($email in $operatorsToGrant) {
    if ($email -notmatch '^[^\s:@]+@[^\s:@]+\.[^\s:@]+$') {
        throw 'Indica las direcciones de Google que podrán usar el botón de rutas.'
    }
}

$lookup = Join-Path $repositoryRoot 'data/Correccions.csv'
$modelFolder = Join-Path $repositoryRoot 'models/address_model4'
$modelFiles = @('config.json', 'generation_config.json', 'model.safetensors', 'spiece.model',
    'tokenizer_config.json', 'special_tokens_map.json', 'added_tokens.json') |
    ForEach-Object { Join-Path $modelFolder $_ }
foreach ($asset in @($lookup) + $modelFiles) {
    if (-not (Test-Path -LiteralPath $asset -PathType Leaf)) {
        throw "Falta el recurso local $asset."
    }
}

$deployerEmail = (Invoke-Gcloud auth list '--filter=status:ACTIVE' '--format=value(account)' | Select-Object -First 1)
if (-not $deployerEmail) { throw 'Inicia sesión con gcloud auth login antes de desplegar.' }
$deployer = if ($deployerEmail.EndsWith('.gserviceaccount.com')) { "serviceAccount:$deployerEmail" } else { "user:$deployerEmail" }

Push-Location -LiteralPath $repositoryRoot
try {
    Invoke-Gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com `
        secretmanager.googleapis.com sheets.googleapis.com storage.googleapis.com iam.googleapis.com --project=$ProjectId

    foreach ($account in @(@{Name=$runtimeName; Email=$runtimeIdentity}, @{Name=$builderName; Email=$builderIdentity})) {
        if (-not (Test-GcloudResource iam service-accounts describe $account.Email --project=$ProjectId)) {
            Invoke-Gcloud iam service-accounts create $account.Name --project=$ProjectId
        }
        Grant-ServiceAccountUse $account.Email
    }

    $projectNumber = Invoke-Gcloud projects describe $ProjectId '--format=value(projectNumber)'
    foreach ($bucket in @($privateBucket, $buildBucket)) {
        if (-not (Test-GcloudResource storage buckets describe $bucket --project=$ProjectId)) {
            Invoke-Gcloud storage buckets create $bucket --project=$ProjectId --location=$region `
                --uniform-bucket-level-access --public-access-prevention
        }
        $bucketProject = Invoke-Gcloud storage buckets describe $bucket --project=$ProjectId --raw '--format=value(projectNumber)'
        if (-not $projectNumber -or [string]$bucketProject -ne [string]$projectNumber) {
            throw "Comprueba que $bucket pertenece al proyecto $ProjectId."
        }
    }
    Invoke-Gcloud storage buckets update $privateBucket --project=$ProjectId --public-access-prevention `
        --no-versioning --clear-soft-delete `
        '--lifecycle-file=cloud/storage-lifecycle.json'
    Invoke-Gcloud storage buckets add-iam-policy-binding $privateBucket --project=$ProjectId `
        --member="serviceAccount:$runtimeIdentity" --role=roles/storage.objectUser --quiet | Out-Null
    Invoke-Gcloud storage buckets add-iam-policy-binding $buildBucket --project=$ProjectId `
        --member="serviceAccount:$builderIdentity" --role=roles/storage.objectViewer --quiet | Out-Null

    if (-not (Test-GcloudResource artifacts repositories describe $repository --project=$ProjectId --location=$region)) {
        Invoke-Gcloud artifacts repositories create $repository --repository-format=docker --location=$region --project=$ProjectId
    }
    Invoke-Gcloud artifacts repositories add-iam-policy-binding $repository --project=$ProjectId --location=$region `
        --member="serviceAccount:$builderIdentity" --role=roles/artifactregistry.writer --quiet | Out-Null
    Invoke-Gcloud projects add-iam-policy-binding $ProjectId --member="serviceAccount:$builderIdentity" `
        --role=roles/logging.logWriter --condition=None --quiet | Out-Null

    if (-not (Test-GcloudResource secrets describe $secret --project=$ProjectId)) {
        Invoke-Gcloud secrets create $secret --replication-policy=user-managed --locations=$region --project=$ProjectId
    }
    $secretVersion = Invoke-Gcloud secrets versions list $secret --project=$ProjectId '--filter=state=ENABLED' `
        '--format=value(name)' --limit=1
    if (-not $secretVersion) {
        $secureKey = Read-Host 'Introduce la clave de la API de Geocoding' -AsSecureString
        $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
        try {
            $keyText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer).Trim()
            if (-not $keyText) { throw 'La clave de Geocoding está vacía.' }
            $keyText | & $gcloudPath secrets versions add $secret --data-file=- --project=$ProjectId
            if ($LASTEXITCODE -ne 0) { throw 'Google Cloud no guardó la clave de Geocoding.' }
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
            Remove-Variable keyText -ErrorAction SilentlyContinue
        }
    }
    Invoke-Gcloud secrets add-iam-policy-binding $secret --project=$ProjectId `
        --member="serviceAccount:$runtimeIdentity" --role=roles/secretmanager.secretAccessor --quiet | Out-Null

    $copyOptions = @(if (-not $UpdateAssets) { '--no-clobber' })
    Invoke-Gcloud storage cp @copyOptions $lookup "$privateBucket/assets/data/Correccions.csv" --project=$ProjectId
    Invoke-Gcloud storage cp @copyOptions @modelFiles "$privateBucket/assets/models/address_model4/" --project=$ProjectId

    Invoke-Gcloud builds submit . --project=$ProjectId --region=$region '--config=cloud/cloudbuild.yaml' `
        --service-account="projects/$ProjectId/serviceAccounts/$builderIdentity" `
        --gcs-source-staging-dir="$buildBucket/source" --substitutions="_IMAGE=$image"
    Invoke-Gcloud run jobs deploy $job --project=$ProjectId --region=$region --image=$image `
        --service-account=$runtimeIdentity --tasks=1 --parallelism=1 --cpu=2 --memory=4Gi --task-timeout=20m --max-retries=0 `
        --set-env-vars="BIKELOGIC_SPREADSHEET_ID=$SpreadsheetId,BIKELOGIC_STORAGE_BUCKET=$($privateBucket.Substring(5))" `
        --set-secrets="BIKELOGIC_MAPS_API_KEY=${secret}:latest"

    foreach ($email in $operatorsToGrant) {
        foreach ($role in @('roles/run.invoker', 'roles/run.viewer')) {
            Invoke-Gcloud run jobs add-iam-policy-binding $job --project=$ProjectId --region=$region `
                --member="user:$email" --role=$role --quiet | Out-Null
        }
    }
    Write-Output "Comparte el Sheets con permiso de Editor a $runtimeIdentity."
    Write-Output "BIKELOGIC_CLOUD_JOB=projects/$ProjectId/locations/$region/jobs/$job"
    Write-Output "BIKELOGIC_CLOUD_SPREADSHEET_ID=$SpreadsheetId"
} finally {
    Pop-Location
}
