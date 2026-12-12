# LankaPOS Dialog / USB Dongle SMS Bridge
# Listens on http://localhost:8787/ so GitHub Pages (https://) or localhost can send SMS via a plugged-in Dialog Dongle
param(
    [int]$Port = 8787
)

$ErrorActionPreference = 'Stop'
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}

function Send-ViaTraccarGateway {
    param(
        [string]$Url,
        [string]$Token,
        [string]$Phone,
        [string]$Message
    )
    if (-not $Url) { $Url = "https://www.traccar.org/sms/" }
    if (-not $Token) { throw "Traccar Cloud Token is required" }
    if (-not $Phone -or -not $Message) { throw "Phone and message are required" }

    $bodyJson = (@{ to = $Phone; message = $Message } | ConvertTo-Json -Compress)
    $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($bodyJson)
    $headers = @{ "Authorization" = $Token }

    try {
        $resp = Invoke-WebRequest -Uri $Url -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" -Body $bodyBytes -TimeoutSec 15 -UseBasicParsing
        return @{ ok = $true; provider = "traccar"; detail = "Sent via Traccar SMS Gateway ($Url)" }
    } catch {
        $errMsg = $_.Exception.Message
        if ($_.Exception.Response) {
            try {
                $sr = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                $errBody = $sr.ReadToEnd()
                if ($errBody) { $errMsg = "$errMsg - $errBody" }
            } catch {}
        }
        throw "Traccar SMS Gateway error: $errMsg"
    }
}

function Write-JsonResponse {
    param(
        $Response,
        [int]$StatusCode,
        $Data
    )
    $json = ($Data | ConvertTo-Json -Depth 6 -Compress)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $Response.StatusCode = $StatusCode
    $Response.ContentType = "application/json; charset=utf-8"
    $Response.ContentLength64 = $bytes.Length
    $Response.Headers.Set("Access-Control-Allow-Origin", "*")
    $Response.Headers.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $Response.Headers.Set("Access-Control-Allow-Headers", "Content-Type, Access-Control-Request-Private-Network")
    $Response.Headers.Set("Access-Control-Allow-Private-Network", "true")
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Escape-Xml {
    param([string]$Text)
    if (-not $Text) { return "" }
    return $Text.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace('"', "&quot;").Replace("'", "&apos;")
}

function Send-ViaHuaweiHiLink {
    param(
        [string]$Ip,
        [string]$Phone,
        [string]$Message
    )
    if (-not $Ip) { $Ip = "192.168.8.1" }
    $baseUrl = "http://$Ip"

    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $sesInfo = $null
    $tokInfo = $null

    # 1. Fetch SesTokInfo (standard Huawei/Dialog HiLink)
    try {
        $tokResp = Invoke-WebRequest -Uri "$baseUrl/api/webserver/SesTokInfo" -WebSession $session -TimeoutSec 6 -UseBasicParsing
        [xml]$tokXml = $tokResp.Content
        $sesInfo = $tokXml.response.SesInfo
        $tokInfo = $tokXml.response.TokInfo
    } catch {
        # Fallback for older HiLink firmware: /api/webserver/token + home cookie
        try {
            $null = Invoke-WebRequest -Uri "$baseUrl/html/index.html" -WebSession $session -TimeoutSec 6 -UseBasicParsing
            $tokResp2 = Invoke-WebRequest -Uri "$baseUrl/api/webserver/token" -WebSession $session -TimeoutSec 6 -UseBasicParsing
            [xml]$tokXml2 = $tokResp2.Content
            $tokInfo = $tokXml2.response.token
        } catch {
            throw "Dialog HiLink dongle not reachable at $baseUrl ($($_.Exception.Message))"
        }
    }

    $headers = @{
        "Content-Type" = "application/x-www-form-urlencoded; charset=UTF-8"
        "X-Requested-With" = "XMLHttpRequest"
    }
    if ($tokInfo) { $headers["__RequestVerificationToken"] = $tokInfo }

    $dateNow = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $escapedPhone = Escape-Xml $Phone
    $escapedMsg = Escape-Xml $Message
    $msgLen = $Message.Length

    $xmlBody = "<?xml version=`"1.0`" encoding=`"UTF-8`"?><request><Index>-1</Index><Phones><Phone>$escapedPhone</Phone></Phones><Sca></Sca><Content>$escapedMsg</Content><Length>$msgLen</Length><Reserved>1</Reserved><Date>$dateNow</Date></request>"
    $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($xmlBody)

    if ($sesInfo) {
        $headers["Cookie"] = $sesInfo
        $sendResp = Invoke-WebRequest -Uri "$baseUrl/api/sms/send-sms" -Method Post -Headers $headers -Body $bodyBytes -TimeoutSec 12 -UseBasicParsing
    } else {
        $sendResp = Invoke-WebRequest -Uri "$baseUrl/api/sms/send-sms" -Method Post -WebSession $session -Headers $headers -Body $bodyBytes -TimeoutSec 12 -UseBasicParsing
    }
    $content = $sendResp.Content
    if ($content -match "<response>\s*OK\s*</response>") {
        return @{ ok = $true; provider = "hilink"; detail = "Sent via Dialog HiLink ($Ip)" }
    } elseif ($content -match "<code>(\d+)</code>") {
        $errCode = $Matches[1]
        throw "HiLink error code $errCode (Check SIM, signal, or dongle admin login at http://$Ip)"
    } else {
        throw "Unexpected HiLink response: $content"
    }
}

function Get-ActiveGatewayIps {
    $ips = @()
    try {
        $out = ipconfig 2>$null
        foreach ($line in $out) {
            if ($line -match 'Default Gateway[^\:]*:\s*([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)') {
                $gw = $Matches[1].Trim()
                if ($gw -and $gw -ne "0.0.0.0" -and ($ips -notcontains $gw)) {
                    $ips += $gw
                }
            }
        }
    } catch {}
    return $ips
}

function Resolve-ZteIp {
    param([string]$PreferredIp)
    $candidates = @()
    if ($PreferredIp) { $candidates += $PreferredIp }
    foreach ($gw in (Get-ActiveGatewayIps)) {
        if ($candidates -notcontains $gw) { $candidates += $gw }
    }
    foreach ($ip in @("192.168.0.1", "192.168.1.1", "192.168.100.1", "192.168.32.1", "192.168.225.1")) {
        if ($candidates -notcontains $ip) { $candidates += $ip }
    }
    foreach ($ip in $candidates) {
        try {
            $r = Invoke-WebRequest -Uri "http://$ip/goform/goform_get_cmd_process?cmd=network_type" -Headers @{ "Referer" = "http://$ip/index.html" } -TimeoutSec 2 -UseBasicParsing
            if ($r.StatusCode -eq 200) { return $ip }
        } catch {}
    }
    return $null
}

function Send-ViaZteDongle {
    param(
        [string]$Ip,
        [string]$Password,
        [string]$Phone,
        [string]$Message
    )
    if (-not $Ip) { $Ip = "192.168.0.1" }
    if (-not $Password) { $Password = "admin" }
    $baseUrl = "http://$Ip"

    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $headers = @{
        "Referer" = "$baseUrl/index.html"
        "Origin" = $baseUrl
        "X-Requested-With" = "XMLHttpRequest"
    }

    # 1. Authenticate (MF832 / ZTE GoAhead requires LOGIN with base64 or plain password)
    $b64Pass = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($Password))
    $loginOk = $false
    foreach ($pwdVal in @($b64Pass, $Password)) {
        try {
            $loginResp = Invoke-WebRequest -Uri "$baseUrl/goform/goform_set_cmd_process" -Method Post -WebSession $session -Headers $headers -Body @{
                isTest = "false"
                goformId = "LOGIN"
                password = $pwdVal
            } -TimeoutSec 6 -UseBasicParsing
            if ($loginResp.Content -match '"result"\s*:\s*"(0|3|success)"') {
                $loginOk = $true
                break
            }
        } catch {}
    }

    $smsTime = (Get-Date).ToString("yy;MM;dd;HH;mm;ss;+22")
    $bytes = [System.Text.Encoding]::BigEndianUnicode.GetBytes($Message)
    $hexMsg = ($bytes | ForEach-Object { $_.ToString("X2") }) -join ""
    $encodeType = if ($Message -match "[^\x00-\x7F]") { "UNICODE" } else { "GSM7_default" }

    $postParams = @{
        isTest = "false"
        goformId = "SEND_SMS"
        notCallback = "true"
        Number = $Phone
        sms_time = $smsTime
        MessageBody = $hexMsg
        ID = "-1"
        encode_type = $encodeType
    }

    $resp = Invoke-WebRequest -Uri "$baseUrl/goform/goform_set_cmd_process" -Method Post -WebSession $session -Headers $headers -Body $postParams -TimeoutSec 12 -UseBasicParsing
    if ($resp.Content -match '"result"\s*:\s*"success"') {
        return @{ ok = $true; provider = "zte"; detail = "Sent via MF832 / ZTE Dongle ($Ip)" }
    } elseif ($resp.Content -match '"result"\s*:\s*"failure"' -and -not $loginOk) {
        throw "MF832 login failed at $baseUrl (check Dongle Admin Password in Settings)"
    } else {
        throw "MF832 / ZTE Dongle error: $($resp.Content)"
    }
}

function Send-ViaComPort {
    param(
        [string]$ComPort,
        [int]$BaudRate = 115200,
        [string]$Phone,
        [string]$Message
    )
    $ports = [System.IO.Ports.SerialPort]::GetPortNames()
    if (-not $ComPort) {
        if ($ports.Count -eq 0) {
            throw "No COM ports detected on this laptop."
        }
        $ComPort = $ports[0]
    }
    if ($ports -notcontains $ComPort) {
        throw "COM port '$ComPort' not found. Available: $($ports -join ', ')"
    }

    $sp = New-Object System.IO.Ports.SerialPort($ComPort, $BaudRate, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
    $sp.ReadTimeout = 5000
    $sp.WriteTimeout = 5000
    $sp.NewLine = "`r`n"

    try {
        $sp.Open()
        Start-Sleep -Milliseconds 150
        $sp.DiscardInBuffer()

        $sp.Write("AT`r")
        Start-Sleep -Milliseconds 300
        $atResp = $sp.ReadExisting()
        if ($atResp -notmatch "OK") {
            throw "Modem on $ComPort did not respond with OK ($atResp)"
        }

        $sp.Write("AT+CMGF=1`r")
        Start-Sleep -Milliseconds 300
        $cmgfResp = $sp.ReadExisting()
        if ($cmgfResp -notmatch "OK") {
            throw "AT+CMGF=1 failed on $ComPort ($cmgfResp)"
        }

        $isUnicode = ($Message -match "[^\x00-\x7F]")
        if ($isUnicode) {
            $sp.Write("AT+CSCS=`"UCS2`"`r")
            Start-Sleep -Milliseconds 250
            $null = $sp.ReadExisting()
            $phoneHex = ([System.Text.Encoding]::BigEndianUnicode.GetBytes($Phone) | ForEach-Object { $_.ToString("X2") }) -join ""
            $msgHex = ([System.Text.Encoding]::BigEndianUnicode.GetBytes($Message) | ForEach-Object { $_.ToString("X2") }) -join ""
            $sp.Write("AT+CSMP=17,167,0,8`r")
            Start-Sleep -Milliseconds 200
            $null = $sp.ReadExisting()
            $sp.Write("AT+CMGS=`"$phoneHex`"`r")
            Start-Sleep -Milliseconds 400
            $prompt = $sp.ReadExisting()
            if ($prompt -notmatch ">") {
                throw "Modem did not enter SMS input mode ($prompt)"
            }
            $sp.Write($msgHex + [char]26)
        } else {
            $sp.Write("AT+CSCS=`"GSM`"`r")
            Start-Sleep -Milliseconds 200
            $null = $sp.ReadExisting()
            $sp.Write("AT+CMGS=`"$Phone`"`r")
            Start-Sleep -Milliseconds 400
            $prompt = $sp.ReadExisting()
            if ($prompt -notmatch ">") {
                throw "Modem did not enter SMS input mode ($prompt)"
            }
            $sp.Write($Message + [char]26)
        }

        # Wait up to 8 seconds for +CMGS or OK
        $finalOut = ""
        for ($i = 0; $i -lt 16; $i++) {
            Start-Sleep -Milliseconds 500
            $finalOut += $sp.ReadExisting()
            if ($finalOut -match "OK|\+CMGS:") { break }
            if ($finalOut -match "ERROR") {
                throw "Modem returned ERROR: $finalOut"
            }
        }
        if ($finalOut -notmatch "OK|\+CMGS:") {
            throw "Timed out waiting for modem SMS confirmation ($finalOut)"
        }

        return @{ ok = $true; provider = "com"; detail = "Sent via $ComPort" }
    } finally {
        if ($sp.IsOpen) { $sp.Close() }
        $sp.Dispose()
    }
}

function Test-DongleStatus {
    param([string]$DongleType, [string]$Ip, [string]$ComPort)
    $comPorts = @([System.IO.Ports.SerialPort]::GetPortNames())
    $gateways = @(Get-ActiveGatewayIps)
    $hilinkOk = $false
    $zteOk = $false
    $jioWebOk = $false
    $detectedIp = ""

    # 1. Check ZTE / MF832 first if type is 'zte' or scan common IPs + active gateways
    if ($DongleType -eq "zte") {
        $zteDetectedIp = Resolve-ZteIp -PreferredIp $Ip
        if ($zteDetectedIp) {
            $zteOk = $true
            $detectedIp = $zteDetectedIp
        }
    } else {
        $hiCandidates = @()
        if ($Ip) { $hiCandidates += $Ip }
        foreach ($gw in $gateways) { if ($hiCandidates -notcontains $gw) { $hiCandidates += $gw } }
        if ($hiCandidates -notcontains "192.168.8.1") { $hiCandidates += "192.168.8.1" }

        foreach ($checkIp in $hiCandidates) {
            try {
                $r = Invoke-WebRequest -Uri "http://$checkIp/api/webserver/SesTokInfo" -TimeoutSec 2 -UseBasicParsing
                if ($r.Content -match "SesInfo|TokInfo|response") {
                    $hilinkOk = $true
                    $detectedIp = $checkIp
                    break
                }
            } catch {}
        }

        if (-not $hilinkOk) {
            $zteDetectedIp = Resolve-ZteIp -PreferredIp $(if ($Ip -and $Ip -ne "192.168.8.1") { $Ip } else { "192.168.0.1" })
            if ($zteDetectedIp) {
                $zteOk = $true
                $detectedIp = $zteDetectedIp
            }
        }
    }

    # Check if a JioFi / generic router web panel exists at 192.168.225.1 or active gateway (without ZTE/HiLink SMS API)
    if (-not $zteOk -and -not $hilinkOk) {
        $webCandidates = @()
        if ($Ip) { $webCandidates += $Ip }
        foreach ($gw in $gateways) { if ($webCandidates -notcontains $gw) { $webCandidates += $gw } }
        if ($webCandidates -notcontains "192.168.225.1") { $webCandidates += "192.168.225.1" }
        foreach ($wIp in $webCandidates) {
            try {
                $rw = Invoke-WebRequest -Uri "http://$wIp/" -TimeoutSec 2 -UseBasicParsing
                if ($rw.StatusCode -eq 200 -and ($rw.Content -match "JioFi|JioDongle|MF832|ZTE|Huawei|router|login")) {
                    $jioWebOk = $true
                    $detectedIp = $wIp
                    break
                }
            } catch {}
        }
    }

    $summary = if ($zteOk) {
        "MF832 / ZTE Dongle SMS API detected at $detectedIp"
    } elseif ($hilinkOk) {
        "Huawei HiLink Dongle SMS API detected at $detectedIp"
    } elseif ($jioWebOk) {
        "Web UI found at http://$detectedIp (No ZTE/HiLink SMS API — check if SMS page exists at http://$detectedIp)"
    } elseif ($comPorts.Count -gt 0) {
        "COM Ports available: $($comPorts -join ', ')"
    } else {
        $gwStr = if ($gateways.Count -gt 0) { "Active Gateways: $($gateways -join ', ')" } else { "No Dongle Gateway found" }
        "No SMS Dongle detected ($gwStr)"
    }

    return @{
        ok = $true
        bridgeRunning = $true
        hilinkDetected = $hilinkOk
        hilinkIp = if ($hilinkOk) { $detectedIp } else { "" }
        zteDetected = $zteOk
        zteIp = if ($zteOk) { $detectedIp } else { "" }
        jioWebDetected = $jioWebOk
        detectedIp = $detectedIp
        gateways = $gateways
        comPorts = $comPorts
        detectedSummary = $summary
    }
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://localhost:$Port/"
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
} catch {
    Write-Host "[X] Failed to start SMS Bridge on $prefix : $($_.Exception.Message)" -ForegroundColor Red
    pause
    exit 1
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  LankaPOS Dialog Dongle SMS Bridge is RUNNING!" -ForegroundColor Green
Write-Host "  Bridge URL: $prefix" -ForegroundColor Yellow
Write-Host "  Supports: Traccar Phone Gateway (Cloud), Dialog HiLink, ZTE, COM Port" -ForegroundColor Gray
Write-Host "  Keep this window open while using GitHub Pages POS." -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $req = $context.Request
        $res = $context.Response

        try {
            if ($req.HttpMethod -eq "OPTIONS") {
                $res.StatusCode = 204
                $res.Headers.Set("Access-Control-Allow-Origin", "*")
                $res.Headers.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                $res.Headers.Set("Access-Control-Allow-Headers", "Content-Type, Access-Control-Request-Private-Network")
                $res.Headers.Set("Access-Control-Allow-Private-Network", "true")
            } elseif ($req.Url.LocalPath -eq "/api/status" -or $req.Url.LocalPath -eq "/") {
                $ip = $req.QueryString["ip"]
                $dtype = $req.QueryString["type"]
                $cport = $req.QueryString["comPort"]
                $status = Test-DongleStatus -DongleType $dtype -Ip $ip -ComPort $cport
                Write-JsonResponse -Response $res -StatusCode 200 -Data $status
            } elseif ($req.Url.LocalPath -eq "/api/traccar-sms" -and $req.HttpMethod -eq "POST") {
                $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
                $rawBody = $reader.ReadToEnd()
                $payload = $rawBody | ConvertFrom-Json

                $phone = [string]$payload.phone
                $message = [string]$payload.message
                $traccarUrl = if ($payload.url) { [string]$payload.url } else { "https://www.traccar.org/sms/" }
                $traccarToken = [string]$payload.token

                $result = Send-ViaTraccarGateway -Url $traccarUrl -Token $traccarToken -Phone $phone -Message $message
                Write-Host "[Traccar SMS OK] -> $phone" -ForegroundColor Green
                Write-JsonResponse -Response $res -StatusCode 200 -Data $result
            } elseif ($req.Url.LocalPath -eq "/api/send-sms" -and $req.HttpMethod -eq "POST") {
                $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
                $rawBody = $reader.ReadToEnd()
                $payload = $rawBody | ConvertFrom-Json

                $phone = [string]$payload.phone
                $message = [string]$payload.message
                $dongleType = if ($payload.dongleType) { [string]$payload.dongleType } else { "auto" }
                $dongleIp = if ($payload.dongleIp) { [string]$payload.dongleIp } else { "" }
                $donglePass = if ($payload.donglePassword) { [string]$payload.donglePassword } else { "admin" }
                $comPort = if ($payload.comPort) { [string]$payload.comPort } else { "" }

                if (-not $phone -or -not $message) {
                    Write-JsonResponse -Response $res -StatusCode 400 -Data @{ ok = $false; error = "Phone and message are required" }
                } else {
                    $result = $null
                    if ($dongleType -eq "hilink") {
                        $hiIp = if ($dongleIp) { $dongleIp } else { "192.168.8.1" }
                        $result = Send-ViaHuaweiHiLink -Ip $hiIp -Phone $phone -Message $message
                    } elseif ($dongleType -eq "zte") {
                        $zteIp = Resolve-ZteIp -PreferredIp $(if ($dongleIp) { $dongleIp } else { "192.168.0.1" })
                        if (-not $zteIp) { $zteIp = if ($dongleIp) { $dongleIp } else { "192.168.0.1" } }
                        $result = Send-ViaZteDongle -Ip $zteIp -Password $donglePass -Phone $phone -Message $message
                    } elseif ($dongleType -eq "com") {
                        $result = Send-ViaComPort -ComPort $comPort -Phone $phone -Message $message
                    } else {
                        # Auto-detect: try ZTE/MF832 first if IP is 192.168.0.1/1.1/etc, or try HiLink then ZTE then COM
                        $zteIp = Resolve-ZteIp -PreferredIp $dongleIp
                        if ($zteIp) {
                            $result = Send-ViaZteDongle -Ip $zteIp -Password $donglePass -Phone $phone -Message $message
                        } else {
                            try {
                                $hiIp = if ($dongleIp) { $dongleIp } else { "192.168.8.1" }
                                $result = Send-ViaHuaweiHiLink -Ip $hiIp -Phone $phone -Message $message
                            } catch {
                                $hiErr = $_.Exception.Message
                                $ports = [System.IO.Ports.SerialPort]::GetPortNames()
                                if ($comPort -or $ports.Count -gt 0) {
                                    $result = Send-ViaComPort -ComPort $comPort -Phone $phone -Message $message
                                } else {
                                    throw "Dongle (MF832 / HiLink) not reachable ($hiErr)"
                                }
                            }
                        }
                    }

                    Write-Host "[SMS OK] -> $phone ($($result.detail))" -ForegroundColor Green
                    Write-JsonResponse -Response $res -StatusCode 200 -Data $result
                }
            } else {
                Write-JsonResponse -Response $res -StatusCode 404 -Data @{ ok = $false; error = "Endpoint not found" }
            }
        } catch {
            $errMsg = $_.Exception.Message
            Write-Host "[SMS ERR] $errMsg" -ForegroundColor Red
            Write-JsonResponse -Response $res -StatusCode 500 -Data @{ ok = $false; error = $errMsg }
        } finally {
            $res.Close()
        }
    }
} finally {
    $listener.Stop()
    Write-Host "[*] LankaPOS SMS Bridge stopped." -ForegroundColor Yellow
}
