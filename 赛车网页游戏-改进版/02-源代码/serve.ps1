# Minimal zero-dependency static file server for the race game.
# Used when Python is not installed. Serves the folder of this script.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootFull = [System.IO.Path]::GetFullPath($root)
$hasIndex = Test-Path -LiteralPath (Join-Path $rootFull 'index.html') -PathType Leaf

# 找不到 index.html 时返回的提示页（例如直接在压缩包里双击运行）
$helpHtml = @'
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>游戏文件不完整</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:#11151f;color:#e8edf7;font:16px/1.8 "Microsoft YaHei",system-ui,sans-serif;padding:24px}
  .box{max-width:660px;background:#1a2130;border:1px solid #2b3648;border-radius:14px;padding:28px 32px}
  h1{margin:0 0 14px;font-size:22px;color:#ff7a5c}
  ol{padding-left:22px} li{margin:6px 0}
  code{background:#0d1220;padding:2px 6px;border-radius:4px;color:#7fd7ff}
  .tip{margin-top:18px;padding:12px 14px;background:#0d1220;border-left:3px solid #3d8bfd;
       border-radius:6px;font-size:14px;color:#a9b7cc}
</style>
</head>
<body>
<div class="box">
  <h1>找不到游戏文件 index.html</h1>
  <p>服务器已经启动，但它所在的文件夹里没有 <code>index.html</code>，所以进不了游戏。</p>
  <p>最常见的原因：<b>直接在压缩包里双击运行了 serve.ps1 / start-game.bat</b>。
     压缩软件只把被双击的那一个文件解压到了临时目录，游戏的其他文件都不在那里。</p>
  <ol>
    <li>关闭这个网页和黑色的服务器窗口；</li>
    <li>用压缩软件把 <code>赛车-源代码.zip</code> <b>完整解压</b>到一个文件夹；</li>
    <li>打开解压出来的文件夹（里面能看到 index.html、src、vendor 等）；</li>
    <li>再双击其中的 <code>start-game.bat</code>。</li>
  </ol>
  <div class="tip">不想解压也行：压缩包里的「赛车-单机版.html」可以直接双击打开，
       不需要服务器，也不需要任何环境。</div>
</div>
</body>
</html>
'@

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.gif'  = 'image/gif'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.mp3'  = 'audio/mpeg'
  '.wav'  = 'audio/wav'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
  '.txt'  = 'text/plain; charset=utf-8'
}

function Send-Response($stream, [int]$code, [string]$status, [string]$ctype, [byte[]]$body) {
  if ($null -eq $body) { $body = New-Object byte[] 0 }
  $head = "HTTP/1.1 $code $status`r`n" +
          "Content-Type: $ctype`r`n" +
          "Content-Length: $($body.Length)`r`n" +
          "Cache-Control: no-store, no-cache, must-revalidate`r`n" +
          "Pragma: no-cache`r`n" +
          "Connection: close`r`n" +
          "Access-Control-Allow-Origin: *`r`n`r`n"
  $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
  $stream.Write($hb, 0, $hb.Length)
  if ($body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}

$listener = $null
$port = 0
foreach ($p in 8123, 8124, 8125, 8126) {
  try {
    $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $p)
    $l.Start()
    $listener = $l
    $port = $p
    break
  } catch { }
}
if ($null -eq $listener) {
  Write-Host "ERROR: no free port (8123-8126). Close other game servers and retry."
  Read-Host "Press Enter to exit"
  exit 1
}

if (-not $hasIndex) {
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor Red
  Write-Host "  WARNING: index.html NOT found in this folder!" -ForegroundColor Red
  Write-Host "  Folder: $rootFull" -ForegroundColor Yellow
  Write-Host "  You are probably running the files from inside the ZIP" -ForegroundColor Yellow
  Write-Host "  archive. Please EXTRACT the whole archive to a folder" -ForegroundColor Yellow
  Write-Host "  first, then run start-game.bat there." -ForegroundColor Yellow
  Write-Host "============================================================" -ForegroundColor Red
  Write-Host ""
}

$url = "http://127.0.0.1:$port/"
Write-Host ""
Write-Host "Race game is running:" -ForegroundColor Green
Write-Host "  $url" -ForegroundColor Cyan
$lanIp = $null
try {
  $sock = New-Object System.Net.Sockets.Socket([System.Net.Sockets.AddressFamily]::InterNetwork, [System.Net.Sockets.SocketType]::Dgram, [System.Net.Sockets.ProtocolType]::Udp)
  $sock.Connect('8.8.8.8', 80)
  $lanIp = $sock.LocalEndPoint.Address.ToString()
  $sock.Close()
} catch { }
if ($lanIp) {
  Write-Host "  LAN: http://${lanIp}:$port/  (for other PCs / phones)" -ForegroundColor Cyan
}
Write-Host "Keep this window open. Press Ctrl+C to stop."
Write-Host ""
Start-Process $url

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $client.ReceiveTimeout = 8000
    $client.SendTimeout = 8000
    $stream = $client.GetStream()

    # ---- read request headers ----
    $buf = New-Object byte[] 8192
    $sb = New-Object System.Text.StringBuilder
    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline) {
      $n = $stream.Read($buf, 0, $buf.Length)
      if ($n -le 0) { break }
      [void]$sb.Append([System.Text.Encoding]::ASCII.GetString($buf, 0, $n))
      if ($sb.ToString().Contains("`r`n`r`n")) { break }
    }
    $raw = $sb.ToString()
    if ([string]::IsNullOrWhiteSpace($raw)) { $client.Close(); continue }

    $first = ($raw -split "`r`n")[0]
    $parts = $first -split ' '
    if ($parts.Length -lt 2) { $client.Close(); continue }
    $method = $parts[0].ToUpper()
    $reqUrl = $parts[1]

    if ($method -ne 'GET' -and $method -ne 'HEAD') {
      Send-Response $stream 405 'Method Not Allowed' 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('Method Not Allowed'))
      $client.Close(); continue
    }

    $path = $reqUrl.Split('?')[0]
    $path = [System.Uri]::UnescapeDataString($path)
    if ($path -eq '' -or $path -eq '/') { $path = '/index.html' }

    $rel = $path.TrimStart('/').Replace('/', '\')
    $full = $null
    try { $full = [System.IO.Path]::GetFullPath((Join-Path $rootFull $rel)) } catch { $full = $null }

    $inside = $false
    if ($full) {
      $inside = ($full.Equals($rootFull, [StringComparison]::OrdinalIgnoreCase)) -or
                ($full.StartsWith($rootFull + '\', [StringComparison]::OrdinalIgnoreCase))
    }

    if (-not $inside) {
      Send-Response $stream 403 'Forbidden' 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('403 Forbidden'))
      $client.Close(); continue
    }

    if (Test-Path -LiteralPath $full -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $ctype = $mime[$ext]
      if (-not $ctype) { $ctype = 'application/octet-stream' }
      if ($method -eq 'HEAD') {
        Send-Response $stream 200 'OK' $ctype (New-Object byte[] 0)
      } else {
        Send-Response $stream 200 'OK' $ctype $bytes
      }
    } else {
      if (-not $hasIndex) {
        # 文件夹不完整：给出中文提示页，而不是空白目录/404
        $msg = [System.Text.Encoding]::UTF8.GetBytes($helpHtml)
        Send-Response $stream 200 'OK' 'text/html; charset=utf-8' $msg
      } else {
        $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $path")
        Send-Response $stream 404 'Not Found' 'text/plain; charset=utf-8' $msg
      }
    }
  } catch {
    # ignore broken connections
  } finally {
    try { $client.Close() } catch { }
  }
}
