# LankaPOS Local Development Server (Native Windows PowerShell)
param(
    [int]$Port = 8080
)

$rootDir = $PSScriptRoot
if (-not $rootDir) { $rootDir = (Get-Location).Path }

# Check if port is already in use
$conn = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue
if ($conn) {
    Write-Host "[!] Port $Port is in use. Trying port 8081..." -ForegroundColor Yellow
    $Port = 8081
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://localhost:$Port/"
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
} catch {
    Write-Host "[X] Failed to start HTTP listener: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Make sure you run as normal user and no firewall blocks localhost."
    pause
    exit 1
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  LankaPOS Local Server is RUNNING!" -ForegroundColor Green
Write-Host "  URL: $prefix" -ForegroundColor Yellow
Write-Host "  Root: $rootDir"
Write-Host "  Press Ctrl+C in this window to stop the server." -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

# Open in default browser or Chrome
$url = "$($prefix)index_dev.html"
$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (Test-Path $chromePath) {
    Start-Process $chromePath $url
} else {
    Start-Process $url
}

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}

function Write-ServerJson {
    param($Response, [int]$StatusCode, $Data)
    $json = ($Data | ConvertTo-Json -Depth 5 -Compress)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $Response.StatusCode = $StatusCode
    $Response.ContentType = "application/json; charset=utf-8"
    $Response.ContentLength64 = $bytes.Length
    $Response.Headers.Set("Access-Control-Allow-Origin", "*")
    $Response.Headers.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $Response.Headers.Set("Access-Control-Allow-Headers", "Content-Type")
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $localPath = $request.Url.LocalPath
        if ($localPath -eq "/api/traccar-sms") {
            if ($request.HttpMethod -eq "OPTIONS") {
                $response.StatusCode = 204
                $response.Headers.Set("Access-Control-Allow-Origin", "*")
                $response.Headers.Set("Access-Control-Allow-Methods", "POST, OPTIONS")
                $response.Headers.Set("Access-Control-Allow-Headers", "Content-Type")
            } elseif ($request.HttpMethod -eq "POST") {
                try {
                    $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
                    $rawBody = $reader.ReadToEnd()
                    $payload = $rawBody | ConvertFrom-Json
                    $phone = [string]$payload.phone
                    $message = [string]$payload.message
                    $traccarUrl = if ($payload.url) { [string]$payload.url } else { "https://www.traccar.org/sms/" }
                    $traccarToken = [string]$payload.token

                    if (-not $phone -or -not $message -or -not $traccarToken) {
                        Write-ServerJson -Response $response -StatusCode 400 -Data @{ ok = $false; error = "Phone, message, and token are required" }
                    } else {
                        $bodyJson = (@{ to = $phone; message = $message } | ConvertTo-Json -Compress)
                        $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($bodyJson)
                        $headers = @{ "Authorization" = $traccarToken }
                        $resp = Invoke-WebRequest -Uri $traccarUrl -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" -Body $bodyBytes -TimeoutSec 15 -UseBasicParsing
                        Write-Host "[Traccar SMS OK] -> $phone (HTTP $($resp.StatusCode))" -ForegroundColor Green
                        Write-ServerJson -Response $response -StatusCode 200 -Data @{ ok = $true; provider = "traccar-server-relay"; status = [int]$resp.StatusCode }
                    }
                } catch {
                    $errMsg = $_.Exception.Message
                    if ($_.Exception.Response) {
                        try {
                            $sr = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                            $errBody = $sr.ReadToEnd()
                            if ($errBody) { $errMsg = "$errMsg - $errBody" }
                        } catch {}
                    }
                    Write-Host "[Traccar SMS ERR] $errMsg" -ForegroundColor Red
                    Write-ServerJson -Response $response -StatusCode 502 -Data @{ ok = $false; error = $errMsg }
                }
            } else {
                Write-ServerJson -Response $response -StatusCode 405 -Data @{ ok = $false; error = "Method not allowed" }
            }
            $response.Close()
            continue
        }

        $relPath = [System.Uri]::UnescapeDataString($localPath.TrimStart('/'))
        if ([string]::IsNullOrEmpty($relPath)) { $relPath = "index_dev.html" }
        $targetFile = Join-Path $rootDir $relPath

        if (Test-Path $targetFile -PathType Leaf) {
            try {
                $bytes = [System.IO.File]::ReadAllBytes($targetFile)
                $ext = [System.IO.Path]::GetExtension($targetFile).ToLower()
                $mime = switch ($ext) {
                    ".html" { "text/html; charset=utf-8" }
                    ".htm"  { "text/html; charset=utf-8" }
                    ".js"   { "application/javascript; charset=utf-8" }
                    ".css"  { "text/css; charset=utf-8" }
                    ".json" { "application/json; charset=utf-8" }
                    ".svg"  { "image/svg+xml" }
                    ".png"  { "image/png" }
                    ".jpg"  { "image/jpeg" }
                    ".ico"  { "image/x-icon" }
                    default { "application/octet-stream" }
                }
                $response.ContentType = $mime
                $response.ContentLength64 = $bytes.Length
                $response.Headers.Add("Access-Control-Allow-Origin", "*")
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            } catch {
                $response.StatusCode = 500
            }
        } else {
            $response.StatusCode = 404
            $errBytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $relPath")
            $response.OutputStream.Write($errBytes, 0, $errBytes.Length)
        }
        $response.Close()
    }
} finally {
    $listener.Stop()
    Write-Host "[*] LankaPOS Local Server stopped." -ForegroundColor Yellow
}

