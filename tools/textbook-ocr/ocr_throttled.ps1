#!/usr/bin/env pwsh
# 低干扰 OCR：把 OCR 进程限制在指定核心上、并降到 BelowNormal 优先级，
# 让用户可以同时上网课 / 看视频 / 打游戏而不被抢占。
#
# 用法：
#   pwsh -File ocr_throttled.ps1 -Cores 4 -Pdf "a.pdf","b.pdf"

param(
    [int]$Cores = 4,
    [string[]]$Pdf
)

$base = $PSScriptRoot
$py   = "$base\.venv\Scripts\python.exe"
$out  = "$base\页文本"
New-Item -ItemType Directory -Force -Path "$base\logs" | Out-Null
$env:PYTHONIOENCODING = "utf-8"
$env:OMP_NUM_THREADS  = "$Cores"

$mask = [IntPtr]((1 -shl $Cores) - 1)   # 例如 4 核 -> 0b1111 = 15
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = "$base\logs\ocr-throttled-$stamp.log"

"=== 低干扰 OCR 开始 $(Get-Date -Format s)  核心数 $Cores  mask $mask ===" | Out-File $log -Encoding utf8

foreach ($pdf in $Pdf) {
    if (-not (Test-Path $pdf)) {
        "跳过（不存在）: $pdf" | Out-File $log -Append -Encoding utf8
        continue
    }
    $name = Split-Path $pdf -Leaf
    "`n--- $name ---" | Out-File $log -Append -Encoding utf8

    $p = Start-Process -FilePath $py `
        -ArgumentList @("$base\ocr_pdf.py", $pdf, "--out", $out) `
        -NoNewWindow -PassThru `
        -RedirectStandardOutput "$base\logs\_stdout.tmp" `
        -RedirectStandardError  "$base\logs\_stderr.tmp"

    try {
        $p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal
        $p.ProcessorAffinity = $mask
        "  PID $($p.Id)  优先级 BelowNormal  亲和性 $mask" | Out-File $log -Append -Encoding utf8
    } catch {
        "  ⚠ 设置优先级/亲和性失败: $_" | Out-File $log -Append -Encoding utf8
    }

    $p.WaitForExit()
    Get-Content "$base\logs\_stdout.tmp" -ErrorAction SilentlyContinue | Out-File $log -Append -Encoding utf8
    Get-Content "$base\logs\_stderr.tmp" -ErrorAction SilentlyContinue |
        Where-Object { $_ -notmatch 'Warning|warn' } | Out-File $log -Append -Encoding utf8
    "  $name 结束，退出码 $($p.ExitCode)" | Out-File $log -Append -Encoding utf8
}

"`n=== 全部结束 $(Get-Date -Format s) ===" | Out-File $log -Append -Encoding utf8
Remove-Item "$base\logs\_stdout.tmp", "$base\logs\_stderr.tmp" -ErrorAction SilentlyContinue
Write-Output "完成，日志：$log"
