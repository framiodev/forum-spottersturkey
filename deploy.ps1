<#
.SYNOPSIS
    Ücretsiz yerel FTP deploy scripti (GitHub Actions yerine).
.EXAMPLE
    .\deploy.ps1                   # Son deploy'dan bu yana değişen dosyaları gönderir
    .\deploy.ps1 -Since HEAD~2     # Belirtilen commit'ten bu yana değişenleri gönderir
    .\deploy.ps1 -DryRun           # Yüklemeden hangi dosyaların gideceğini gösterir
#>
param(
    [string]$Since = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$envFile   = Join-Path $PSScriptRoot '.env.deploy'
$stateFile = Join-Path $PSScriptRoot '.env.deploy.last'

if (-not (Test-Path $envFile)) {
    @"
FTP_SERVER=ftp.ornek.com
FTP_USERNAME=kullanici
FTP_PASSWORD=sifre
FTP_REMOTE_DIR=/public_html
"@ | Set-Content -Path $envFile -Encoding UTF8
    Write-Host "'.env.deploy' sablonu olusturuldu. Lutfen FTP bilgilerinizi doldurup scripti tekrar calistirin." -ForegroundColor Yellow
    exit 1
}

# .env.deploy oku
$cfg = @{}
Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
        $idx = $line.IndexOf('=')
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $cfg[$k] = $v
    }
}

foreach ($req in @('FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD')) {
    if (-not $cfg[$req] -or $cfg[$req] -in @('ftp.ornek.com', 'kullanici', 'sifre')) {
        Write-Host "HATA: .env.deploy icinde $req eksik veya varsayilan degerde." -ForegroundColor Red
        exit 1
    }
}

$ftpServer = $cfg['FTP_SERVER']
$ftpUser   = $cfg['FTP_USERNAME']
$ftpPass   = $cfg['FTP_PASSWORD']
$remoteDir = if ($cfg['FTP_REMOTE_DIR']) { $cfg['FTP_REMOTE_DIR'].TrimEnd('/') } else { '' }
if ($remoteDir -and -not $remoteDir.StartsWith('/')) { $remoteDir = '/' + $remoteDir }

$headSha = (git rev-parse HEAD).Trim()

if (-not $Since) {
    if (Test-Path $stateFile) {
        $Since = (Get-Content $stateFile -Raw).Trim()
    } else {
        $Since = 'HEAD~1'
    }
}

if ($Since -eq $headSha) {
    Write-Host "Zaten guncel (HEAD: $($headSha.Substring(0,8))). Yeni degisiklik yok." -ForegroundColor Green
    exit 0
}

Write-Host "Degisen dosyalar hesaplaniyor: $Since -> $($headSha.Substring(0,8))" -ForegroundColor Cyan
$changed = git diff --name-only --diff-filter=ACMRT $Since $headSha

$excludePattern = '^(\.git|\.github/|_kurulum/|deploy\.ps1$|config\.php$|storage/|assets/(forum|admin)\.(js|css)|assets/rev-manifest\.json$)|(^|/)(firebase-auth|service_account)\.json$|(^|/)node_modules/'
$files = @($changed | Where-Object { $_ -and ($_ -notmatch $excludePattern) -and (Test-Path (Join-Path $PSScriptRoot $_) -PathType Leaf) })

if ($files.Count -eq 0) {
    Write-Host "Yuklenecek dosya yok." -ForegroundColor Green
    if (-not $DryRun) { $headSha | Set-Content -Path $stateFile -NoNewline }
    exit 0
}

Write-Host "Yuklenecek dosya sayisi: $($files.Count)" -ForegroundColor Cyan

function Upload-One([string]$srcRel, [string]$dstRel) {
    $encoded = $dstRel -replace ' ', '%20'
    if ($DryRun) {
        Write-Host "  [DRY-RUN] -> $dstRel" -ForegroundColor DarkGray
        return $true
    }
    Write-Host "  -> $dstRel"
    $url = "ftp://$ftpServer$remoteDir/$encoded"
    & curl.exe -sS --ftp-create-dirs --retry 5 --retry-all-errors --retry-delay 5 --connect-timeout 30 `
        -T (Join-Path $PSScriptRoot $srcRel) $url `
        --user "${ftpUser}:${ftpPass}"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  HATA: $dstRel yuklenemedi!" -ForegroundColor Red
        return $false
    }
    return $true
}

$failed = $false
foreach ($f in $files) {
    if (-not (Upload-One $f $f)) { $failed = $true }
    if ($f.StartsWith('packages/upload-exif/')) {
        $mirror = 'vendor/framio/upload-exif/' + $f.Substring('packages/upload-exif/'.Length)
        if (-not (Upload-One $f $mirror)) { $failed = $true }
    } elseif ($f.StartsWith('packages/framio-dev/custom-homepage/')) {
        $mirror = 'vendor/framio/custom-homepage/' + $f.Substring('packages/framio-dev/custom-homepage/'.Length)
        if (-not (Upload-One $f $mirror)) { $failed = $true }
    } elseif ($f.StartsWith('packages/framio-dev/social-share/')) {
        $mirror = 'vendor/framio/social-share/' + $f.Substring('packages/framio-dev/social-share/'.Length)
        if (-not (Upload-One $f $mirror)) { $failed = $true }
    }
}

if ($failed) {
    Write-Host "Bazi dosyalar yuklenemedi! Son commit kaydedilmedi." -ForegroundColor Red
    exit 1
}

if (-not $DryRun) {
    $headSha | Set-Content -Path $stateFile -NoNewline
    Write-Host "Deploy tamamlandi! Son commit: $($headSha.Substring(0,8))" -ForegroundColor Green
} else {
    Write-Host "Dry-run tamamlandi." -ForegroundColor Yellow
}
