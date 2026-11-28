param([int]$Port = 4173, [string]$Root = "dist")
$rootPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot $Root))
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving $rootPath on http://localhost:$Port/"
$mime = @{
  '.html'='text/html; charset=utf-8'; '.js'='application/javascript; charset=utf-8'
  '.css'='text/css; charset=utf-8'; '.json'='application/json; charset=utf-8'
  '.svg'='image/svg+xml'; '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'
  '.webp'='image/webp'; '.gif'='image/gif'; '.ico'='image/x-icon'
  '.woff'='font/woff'; '.woff2'='font/woff2'; '.ttf'='font/ttf'
  '.wav'='audio/wav'; '.mp3'='audio/mpeg'; '.wasm'='application/wasm'
  '.mjs'='application/javascript; charset=utf-8'; '.map'='application/json; charset=utf-8'
}
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request; $resp = $ctx.Response
    $raw = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($raw -eq '/') { $raw = '/index.html' }
    # strip query
    $qIdx = $raw.IndexOf('?'); if ($qIdx -ge 0) { $raw = $raw.Substring(0, $qIdx) }
    $file = Join-Path $rootPath ($raw.TrimStart('/'))
    if ((Test-Path $file) -and -not (Get-Item $file).PSIsContainer) {
      $ext = [System.IO.Path]::GetExtension($file).ToLower()
      $resp.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $resp.ContentLength64 = $bytes.Length
      $resp.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $resp.StatusCode = 404
      $msg = [System.Text.Encoding]::UTF8.GetBytes("Not Found: $raw")
      $resp.ContentLength64 = $msg.Length
      $resp.OutputStream.Write($msg, 0, $msg.Length)
    }
  } catch { Write-Host $_.Exception.Message }
  finally { try { $ctx.Response.OutputStream.Close() } catch {} }
}
