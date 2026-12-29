<#
.SYNOPSIS
  MATRIX — يشغّل الخادم المحلي ثم نفق https مؤقت (cloudflared، وإن لم يصل: localhost.run عبر ssh)،
  ينتظر /api/health محلياً وعبر النفق، ثم يطبع عنوان https وأمر eas env:set جاهزاً للنسخ.
  مع -Web (T1): يبني واجهة mobile/ للويب (expo export --platform web) ويقدّمها الخادم نفسه،
  فيفتح أنس رابط https واحداً من Safari على الآيفون (الصفحة و/api على نفس الأصل).
  إغلاقه (Ctrl+C أو إغلاق النافذة) يوقف العمليتين اللتين شغّلهما فقط.

.DESCRIPTION
  تجربة أنس بأمر واحد على Windows:
      powershell -ExecutionPolicy Bypass -File scripts\preview-server.ps1
  المتطلبات: Python يملك fastapi/uvicorn وملفات backend (python -m pip install -r backend\requirements.txt عند الحاجة)،
  وملف .env في جذر المشروع، وأحد النفقين: cloudflared (winget install --id Cloudflare.cloudflared)
  أو ssh (مدمج في Windows 10/11 — يُستخدم مع localhost.run بلا حساب).
  لا يثبّت السكربت أي شيء، ولا يطبع أي مفتاح أو قيمة من .env.

.PARAMETER Web
  (T1 — تجربة الآيفون من Safari) يبني واجهة mobile/ للويب ويقدّمها من الخادم نفسه (FRONTEND_DIST_DIR).
  يُزيل mobile/.env.local (وما شابهه) مؤقتاً أثناء البناء كي لا يُدمَج EXPO_PUBLIC_API_URL قديم، ثم يعيدها.

.PARAMETER CloudflaredPath
  مسار cloudflared.exe يدوياً إن لم يكن على PATH (اختياري).

.PARAMETER ExitAfterSeconds
  للتجربة الآلية فقط: 0 = ينتظر Ctrl+C (الافتراضي). >0 = يتوقف تلقائياً بعد N ثانية من الجاهزية.
#>
param(
    [switch]$Web,
    [string]$CloudflaredPath = "",
    [int]$ExitAfterSeconds = 0
)

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$ScriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot   = Split-Path -Parent $ScriptDir
$BackendDir = Join-Path $RepoRoot 'backend'
$MobileDir  = Join-Path $RepoRoot 'mobile'
$EnvFile    = Join-Path $RepoRoot '.env'
# S2-fix: run_api.py always binds 8110, so there is no -Port parameter (it could not change it).
$Port = 8110

function Say([string]$Text) { Write-Host $Text }
function Warn([string]$Text) { Write-Host ("[تنبيه] " + $Text) -ForegroundColor Yellow }
function Fail([string]$Text) {
    Write-Host ""
    Write-Host ("[خطأ] " + $Text) -ForegroundColor Red
    Write-Host ""
}

# فحص سريع عبر curl.exe (حدّ زمني صارم حتى لو فشل DNS) — وإن غاب curl نستخدم Invoke-WebRequest.
function Test-Health([string]$Url, [int]$TimeoutSec = 5) {
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        $code = & curl.exe -s -m $TimeoutSec -o NUL -w "%{http_code}" $Url 2>$null
        $clean = ("" + $code).Trim()
        if ($LASTEXITCODE -eq 0 -and $clean -eq '200') { return $true }
        return $false
    }
    try {
        $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
        if ($r.StatusCode -eq 200) { return $true }
    } catch { }
    return $false
}

function Find-Url([string]$Pattern, [string[]]$Files) {
    $txt = ''
    foreach ($f in $Files) {
        try { if (Test-Path $f) { $txt += (Get-Content $f -Raw -ErrorAction SilentlyContinue) } } catch { }
    }
    $m = [regex]::Match($txt, $Pattern)
    if ($m.Success) { return $m.Value }
    return $null
}

$backendProc = $null
$tunnelProc = $null
$exitCode = 0
$logDir = Join-Path $env:TEMP ("matrix-preview-" + $PID)
$backendOut = Join-Path $logDir 'backend-out.log'
$backendErr = Join-Path $logDir 'backend-err.log'
$tunnelOut = Join-Path $logDir 'tunnel-out.log'
$tunnelErr = Join-Path $logDir 'tunnel-err.log'
$webOut = Join-Path $env:TEMP 'matrix-mobile-web'   # T1: build web mobile here (outside the repo)
$envLocalBaks = @()
$savedApiUrlEnv = $null
$hadApiUrlEnv = $false

try {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null

    if ($Web) { Say "MATRIX — تجربة الآيفون من Safari: واجهة mobile/ + الخادم + نفق https" }
    else { Say "MATRIX — تجربة أندرويد: الخادم + نفق https" }
    Say "------------------------------------------------------------"
    Say "تنبيه خصوصية: كل حركة هذه التجربة (ومنها كلمة المرور) تمر عبر نفق طرف ثالث (cloudflared أو localhost.run)."
    Say "استخدم حسابًا تجريبيًا وكلمة مرور غير مستعملة في أي مكان آخر، ولا ترسل بيانات حقيقية حسّاسة."

    # 1) المنفذ مشغول؟
    $portBusy = $false
    try {
        $listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        if ($listeners) { $portBusy = $true }
    } catch { }
    if (-not $portBusy) {
        try {
            $ns = netstat -ano | Select-String -Pattern (":" + $Port + "\s+.*LISTENING")
            if ($ns) { $portBusy = $true }
        } catch { }
    }
    if ($portBusy) {
        Fail ("المنفذ " + $Port + " مشغول — هناك خادم آخر يعمل عليه (أو تشغيل سابق للسكربت). أغلق ذلك الخادم أولاً (أو أغلق نافذته) ثم أعد المحاولة. لم يُوقف السكربت أي عملية.")
        exit 1
    }

    # 2) أدوات النفق: cloudflared (مفضّل) أو ssh (بديل localhost.run)
    $cloudflared = $null
    if ($CloudflaredPath -and (Test-Path $CloudflaredPath)) {
        $cloudflared = $CloudflaredPath
    } else {
        $cf = Get-Command cloudflared -ErrorAction SilentlyContinue
        if ($cf -and $cf.Source) { $cloudflared = $cf.Source }
    }
    $sshExe = $null
    $ssh = Get-Command ssh -ErrorAction SilentlyContinue
    if ($ssh -and $ssh.Source) { $sshExe = $ssh.Source }

    if (-not $cloudflared -and -not $sshExe) {
        Fail "لا أجد cloudflared ولا ssh لفتح نفق https. ثبّت cloudflared مرة واحدة:  winget install --id Cloudflare.cloudflared  ثم أعد فتح PowerShell وأعد تشغيل السكربت."
        exit 1
    }
    if (-not $cloudflared) {
        Warn "cloudflared غير مثبّت — سأستخدم البديل المدمج: localhost.run عبر ssh (بلا حساب). لتثبيت cloudflared: winget install --id Cloudflare.cloudflared"
    }

    # 3) البيئة: .env + Python يملك fastapi/uvicorn وملفات الخادم
    if (-not (Test-Path $EnvFile)) {
        Fail ("البيئة ناقصة: لا يوجد ملف .env في جذر المشروع (" + $EnvFile + "). انسخ .env.example إلى .env وأضف المفاتيح (Twelve Data…)، ثم أعد المحاولة.")
        exit 1
    }
    $pyCandidates = @()
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pyCmd -and $pyCmd.Source) { $pyCandidates += $pyCmd.Source }
    $venvPy = Join-Path $BackendDir 'venv\Scripts\python.exe'
    if (Test-Path $venvPy) { $pyCandidates += $venvPy }
    $pythonExe = $null
    foreach ($cand in $pyCandidates) {
        try {
            Push-Location $BackendDir
            & $cand -c "import fastapi, uvicorn, main" *> $null
            $ok = ($LASTEXITCODE -eq 0)
            Pop-Location
            if ($ok) { $pythonExe = $cand; break }
        } catch {
            try { Pop-Location } catch { }
        }
    }
    if (-not $pythonExe) {
        Fail ("البيئة ناقصة: لا أجد Python يشغّل الخادم (fastapi/uvicorn/ملفات backend). ثبّت المتطلبات:  cd backend ; python -m pip install -r requirements.txt  ثم أعد المحاولة.")
        exit 1
    }
    Say ("[1/4] البيئة جاهزة — Python: " + $pythonExe)
    if ($cloudflared) { Say ("      cloudflared: " + $cloudflared) } else { Say ("      ssh: " + $sshExe) }

    if ($Web) {
        # T1: ابنِ واجهة mobile/ للويب وقدّمها من الخادم نفسه — رابط https واحد من Safari.
        Say "[ويب] بناء واجهة mobile/ للهاتف (npx expo export --platform web) ..."
        $npxCmd = Get-Command npx.cmd -ErrorAction SilentlyContinue
        if (-not $npxCmd) {
            Fail "البيئة ناقصة: npx غير موجود (ثبّت Node.js 20+ ثم أعد المحاولة)."
            exit 1
        }
        if (-not (Test-Path (Join-Path $MobileDir 'node_modules'))) {
            Fail "البيئة ناقصة: mobile/node_modules غير موجودة. نفّذ:  cd mobile ; npm ci  ثم أعد المحاولة."
            exit 1
        }
        if (Test-Path $webOut) { Remove-Item $webOut -Recurse -Force -ErrorAction SilentlyContinue }
        # لا تُدمج EXPO_PUBLIC_API_URL قديماً في حزمة الويب: أزل ملفات .env مؤقتاً (تُعاد في finally).
        foreach ($ef in @('.env.local', '.env', '.env.production')) {
            $srcE = Join-Path $MobileDir $ef
            if (Test-Path $srcE) {
                $bakE = $srcE + '.t1bak'
                try { Move-Item $srcE $bakE -Force; $envLocalBaks += @{ Src = $srcE; Bak = $bakE } } catch { }
            }
        }
        if (Test-Path Env:EXPO_PUBLIC_API_URL) {
            $savedApiUrlEnv = $env:EXPO_PUBLIC_API_URL; $hadApiUrlEnv = $true
            Remove-Item Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
        }
        $env:EXPO_NO_TELEMETRY = '1'
        $webExit = 1
        try {
            Push-Location $MobileDir
            & $npxCmd.Source expo export --platform web --output-dir $webOut 2>&1 | Out-File -FilePath (Join-Path $logDir 'web-export.log') -Encoding utf8
            $webExit = $LASTEXITCODE
            Pop-Location
        } catch {
            $webExit = 1
            try { Pop-Location } catch { }
        }
        foreach ($b in $envLocalBaks) { try { if (Test-Path $b.Bak) { Move-Item $b.Bak $b.Src -Force } } catch { } }
        $envLocalBaks = @()
        if ($hadApiUrlEnv) { $env:EXPO_PUBLIC_API_URL = $savedApiUrlEnv; $hadApiUrlEnv = $false }
        if ($webExit -ne 0 -or -not (Test-Path (Join-Path $webOut 'index.html'))) {
            Fail ("فشل بناء واجهة mobile/ للويب (exit=" + $webExit + "). راجع السجل: " + (Join-Path $logDir 'web-export.log'))
            exit 1
        }
        Say "      واجهة الهاتف جاهزة — سيقدّمها الخادم من: $webOut"
        $env:FRONTEND_DIST_DIR = $webOut
    }

    # 4) شغّل الخادم المحلي (تابع لهذه النافذة؛ نوقفه نحن فقط عند الخروج)
    $env:PYTHONUNBUFFERED = '1'
    $backendProc = Start-Process -FilePath $pythonExe -ArgumentList @('run_api.py') -WorkingDirectory $BackendDir -PassThru -NoNewWindow -RedirectStandardOutput $backendOut -RedirectStandardError $backendErr
    Say ("[2/4] تشغيل الخادم على http://127.0.0.1:" + $Port + " ...")
    $localOk = $false
    for ($i = 0; $i -lt 60; $i++) {
        if ($backendProc.HasExited) { break }
        if (Test-Health ("http://127.0.0.1:" + $Port + "/api/health") 2) { $localOk = $true; break }
        Start-Sleep -Milliseconds 1000
    }
    if (-not $localOk) {
        Fail ("الخادم لم يستجب على http://127.0.0.1:" + $Port + "/api/health خلال 60 ثانية. راجع سجل الخادم: " + $backendOut + " و " + $backendErr)
        exit 1
    }
    Say "      /api/health محلياً: ok"

    # 5) النفق: cloudflared أولاً (إن وُجد)، وإن لم يصل الرابط → البديل localhost.run عبر ssh
    $url = $null
    $tunnelKind = ''
    if ($cloudflared) {
        Say "[3/4] فتح نفق https مؤقت (cloudflared) ..."
        Remove-Item $tunnelOut, $tunnelErr -ErrorAction SilentlyContinue
        $tunnelProc = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel', '--no-autoupdate', '--url', ("http://127.0.0.1:" + $Port)) -WorkingDirectory $RepoRoot -PassThru -NoNewWindow -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr
        $cfUrl = $null
        for ($i = 0; $i -lt 40; $i++) {
            if ($tunnelProc.HasExited) { break }
            $cfUrl = Find-Url 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' @($tunnelErr, $tunnelOut)
            if ($cfUrl) { break }
            Start-Sleep -Milliseconds 1000
        }
        if ($cfUrl) {
            Say ("      رابط cloudflared: " + $cfUrl)
            $cfOk = $false
            for ($i = 0; $i -lt 10; $i++) {
                if ($tunnelProc.HasExited) { break }
                if (Test-Health ($cfUrl + "/api/health") 5) { $cfOk = $true; break }
                Start-Sleep -Milliseconds 1000
            }
            if ($cfOk) { $url = $cfUrl; $tunnelKind = 'cloudflared' }
        }
        if (-not $tunnelKind) {
            Warn "نفق cloudflared لم يصل عبر رابطه (غالبًا DNS الخاص بـtrycloudflare غير منشور الآن). أجرب البديل: localhost.run عبر ssh ..."
            if ($tunnelProc -and -not $tunnelProc.HasExited) { try { Stop-Process -Id $tunnelProc.Id -Force -ErrorAction SilentlyContinue } catch { } }
            $tunnelProc = $null; $url = $null
        }
    }
    if (-not $tunnelKind) {
        if (-not $sshExe) {
            Fail ("تعذّر فتح نفق https: cloudflared لم يصل، وssh غير متوفر للبديل. ثبّت cloudflared:  winget install --id Cloudflare.cloudflared  ثم أعد المحاولة. سجل cloudflared: " + $tunnelErr)
            exit 1
        }
        Say "[3/4] فتح نفق https مؤقت (localhost.run عبر ssh) ..."
        Remove-Item $tunnelOut, $tunnelErr -ErrorAction SilentlyContinue
        $tunnelProc = Start-Process -FilePath $sshExe -ArgumentList @('-T', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=NUL', '-o', 'ServerAliveInterval=15', '-o', 'ConnectTimeout=15', '-o', 'BatchMode=yes', '-R', ("80:127.0.0.1:" + $Port), 'nokey@localhost.run') -WorkingDirectory $RepoRoot -PassThru -NoNewWindow -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr
        $sshUrl = $null
        for ($i = 0; $i -lt 50; $i++) {
            if ($tunnelProc.HasExited) { break }
            $sshUrl = Find-Url 'https://[a-zA-Z0-9.-]+\.lhr\.life' @($tunnelOut, $tunnelErr)
            if ($sshUrl) { break }
            Start-Sleep -Milliseconds 1000
        }
        if ($sshUrl) {
            Say ("      رابط localhost.run: " + $sshUrl)
            $sshOk = $false
            for ($i = 0; $i -lt 20; $i++) {
                if ($tunnelProc.HasExited) { break }
                if (Test-Health ($sshUrl + "/api/health") 8) { $sshOk = $true; break }
                Start-Sleep -Milliseconds 1200
            }
            if ($sshOk) { $url = $sshUrl; $tunnelKind = 'localhost.run' }
        }
        if (-not $tunnelKind) {
            Fail ("لم أستطع فتح نفق https يعمل (cloudflared وlocalhost.run كلاهما فشلا). راجع السجلات: " + $tunnelErr + " — أو ثبّت cloudflared: winget install --id Cloudflare.cloudflared ثم أعد المحاولة.")
            exit 1
        }
    }
    Say "      /api/health عبر النفق: ok"
    Say "[4/4] جاهز."
    Say ""
    Say "============================================================"
    if ($Web) { Say " MATRIX — جاهز للتجربة من Safari (واجهة الهاتف)" }
    else { Say " MATRIX — الخادم ونفق https جاهزان للتجربة" }
    Say "============================================================"
    Say ("  الخادم المحلي : http://127.0.0.1:" + $Port + "   (/api/health: ok)")
    Say ("  رابط https     : " + $url + "   (/api/health: ok)   [نفق: " + $tunnelKind + "]")
    Say ""
    if ($Web) {
        Say "  افتح هذا الرابط من Safari على الآيفون (أو أي متصفح):"
        Say ("       " + $url)
        Say ""
        Say "  الصفحة (واجهة mobile web) يقدّمها الخادم نفسه، وطلبات /api تذهب لنفس الأصل https."
        Say "  لا حاجة لـEXPO_PUBLIC_API_URL ولا لإعادة بناء — التجربة من المتصفح مباشرة."
        Say "  للتسجيل: تبويب «حساب» ← «تسجيل» ← اسم/إيميل/كلمة مرور تجريبية."
    } else {
        Say "  1) في نافذة PowerShell أخرى — اضبط عنوان الخادم لبناء preview:"
        Say ("       cd """ + $MobileDir + """")
        Say ("       npx eas-cli@latest env:set preview --name EXPO_PUBLIC_API_URL --value """ + $url + """ --visibility plaintext")
        Say ""
        Say "  2) ثم ابنِ نسخة preview لأندرويد:"
        Say "       npx eas-cli@latest build --platform android --profile preview"
        Say ""
    }
    Say "  اترك هذه النافذة مفتوحة ما دمت تجرّب على الهاتف."
    Say "  Ctrl+C (أو إغلاق النافذة) يوقف الخادم والنفق اللذين شغّلهما هذا السكربت فقط."
    Say "  رابط النفق مؤقت ويتغيّر كل تشغيل — للإطلاق نحتاج خادم https دائم."
    Say "============================================================"
    Say ""

    # 6) ابقَ حتى Ctrl+C (أو ExitAfterSeconds للتجربة الآلية)
    $elapsed = 0
    while ($true) {
        Start-Sleep -Milliseconds 800
        $elapsed += 0.8
        if ($backendProc.HasExited) { Fail ("توقّف الخادم المحلي فجأة (رمز الخروج " + $backendProc.ExitCode + "). راجع: " + $backendErr); $exitCode = 1; break }
        if ($tunnelProc.HasExited) { Fail ("توقّف النفق فجأة. راجع: " + $tunnelErr); $exitCode = 1; break }
        if ($ExitAfterSeconds -gt 0 -and $elapsed -ge $ExitAfterSeconds) { break }
    }
}
finally {
    foreach ($b in $envLocalBaks) { try { if (Test-Path $b.Bak) { Move-Item $b.Bak $b.Src -Force } } catch { } }
    if ($hadApiUrlEnv) { try { $env:EXPO_PUBLIC_API_URL = $savedApiUrlEnv } catch { } }
    # يوقف فقط العمليتين اللتين شغّلهما هذا السكربت (بالـPID) — لا يقتل cloudflared/ssh/python آخرين.
    if ($tunnelProc -and -not $tunnelProc.HasExited) {
        try { Stop-Process -Id $tunnelProc.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
    if ($backendProc -and -not $backendProc.HasExited) {
        try { Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
    if ($backendProc -or $tunnelProc) { Say "تم إيقاف الخادم والنفق اللذين شغّلهما هذا السكربت." }
}
exit $exitCode
