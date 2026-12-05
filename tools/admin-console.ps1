#requires -Version 5.1
# Admin console for "Голда Ран". Run through admin-console.bat.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$script:DefaultServer = 'https://3d6eyih2bw6a-production-gyl8d4of.us-central1.suga.run'
$script:Server = $script:DefaultServer
$script:Token = ''
$script:Profile = $null
$script:Hvid = ''
$script:Online = '?'
$script:ConfigDir = Join-Path $env:APPDATA 'GoldaAdmin'
$script:ServerFile = Join-Path $script:ConfigDir 'server.txt'

if ($env:GOLDA_SERVER) {
    $script:Server = $env:GOLDA_SERVER.Trim().TrimEnd('/')
} elseif (Test-Path $script:ServerFile) {
    $saved = (Get-Content $script:ServerFile -Raw).Trim()
    if ($saved) { $script:Server = $saved.TrimEnd('/') }
}

function Save-Server {
    try {
        New-Item -ItemType Directory -Force -Path $script:ConfigDir | Out-Null
        Set-Content -Path $script:ServerFile -Value $script:Server -Encoding ASCII
    } catch { }
}

function Show-Intro {
    Clear-Host
    Write-Host ''
    Write-Host '  =====================================================================' -ForegroundColor DarkYellow
    Write-Host '                 Г О Л Д А   Р А Н   /   A D M I N' -ForegroundColor Yellow
    Write-Host '                     консоль управления сервером' -ForegroundColor DarkGray
    Write-Host '  =====================================================================' -ForegroundColor DarkYellow
    Write-Host ''
    Write-Host '  Полный доступ: ранги, голда, баны, кики, эвенты, объявления.' -ForegroundColor Gray
    Write-Host '  Все команды уходят на сервер через /api/admin/command.' -ForegroundColor DarkGray
    Write-Host ''
}

function Show-Header {
    Clear-Host
    $rank = 'player'
    if ($script:Profile -and $script:Profile.rank) { $rank = $script:Profile.rank }
    $rankColor = 'Red'
    if ($rank -eq 'admin') { $rankColor = 'Yellow' }
    elseif ($rank -eq 'moderator') { $rankColor = 'Cyan' }

    Write-Host ''
    Write-Host '  =====================================================================' -ForegroundColor DarkYellow
    Write-Host '        ГОЛДА РАН  ·  ADMIN CONSOLE  ·  полный доступ' -ForegroundColor Yellow
    Write-Host '  =====================================================================' -ForegroundColor DarkYellow
    Write-Host ('  Сервер : ' + $script:Server) -ForegroundColor Gray
    Write-Host ('  HVID   : ' + $script:Hvid + '      Онлайн: ' + $script:Online) -ForegroundColor Gray
    Write-Host ('  Ранг   : ' + $rank.ToUpper()) -ForegroundColor $rankColor
    Write-Host '  ---------------------------------------------------------------------' -ForegroundColor DarkGray
    if ($rank -eq 'player') {
        Write-Host '  ВНИМАНИЕ: у аккаунта ранг player — сервер отклонит админ-команды.' -ForegroundColor Red
        Write-Host '  Сначала выдай себе admin (tools/admin.js или BOOTSTRAP_SECRET).' -ForegroundColor DarkGray
    } elseif ($rank -eq 'moderator') {
        Write-Host '  Модератор: кик/бан игроков, паки 100/1.000, эвент только себе на 10 минут.' -ForegroundColor Cyan
    }
}

function Show-Menu {
    Write-Host ''
    Write-Host '  [1] Ранг       [2] +Голда      [3] -Голда      [4] Обнулить' -ForegroundColor DarkGray
    Write-Host '  [5] Бан        [6] Кик         [7] Эвент +     [8] Эвент -' -ForegroundColor DarkGray
    Write-Host '  [9] Объявл.    [0] Команда     [H] Помощь      [Q] Выход' -ForegroundColor DarkGray
    Write-Host '  Пиши команду сразу: rank 123456 admin, add 123456 1000, event start gold2 server 30' -ForegroundColor DarkGray
}

function Show-Help {
    Write-Host ''
    Write-Host '  КОМАНДЫ КОНСОЛИ' -ForegroundColor Yellow
    Write-Host '  ---------------------------------------------------------------------' -ForegroundColor DarkGray
    Write-Host '  rank <hvid> <player|moderator|admin>   выдать ранг' -ForegroundColor Gray
    Write-Host '  add <hvid> <кол-во>                     выдать голду' -ForegroundColor Gray
    Write-Host '  remove <hvid> <кол-во>                  забрать голду (можно в минус)' -ForegroundColor Gray
    Write-Host '  clean <hvid>                            обнулить голду' -ForegroundColor Gray
    Write-Host '  ban <hvid> <30m|2h|7d|perm> <причина>   забанить' -ForegroundColor Gray
    Write-Host '  unban <hvid>                            снять бан' -ForegroundColor Gray
    Write-Host '  kick <hvid>                             выкинуть игрока' -ForegroundColor Gray
    Write-Host '  record <hvid> <дистанция>               поставить рекорд' -ForegroundColor Gray
    Write-Host '  pack <100|1000|10000|100000|1000000>    выдать себе пак голды' -ForegroundColor Gray
    Write-Host '  promo create <код> <голда> [uses] [дни]  создать промокод' -ForegroundColor Gray
    Write-Host '  promo delete <код> / promo list          удалить / список' -ForegroundColor Gray
    Write-Host '  resetpassword <hvid> / setpassword <hvid> <пароль>' -ForegroundColor Gray
    Write-Host '  wipe <hvid>                             полный сброс аккаунта' -ForegroundColor Gray
    Write-Host '  announce <текст>                        объявление всем' -ForegroundColor Gray
    Write-Host '  event start <имя> <server|client> [hvid] [минуты]' -ForegroundColor Gray
    Write-Host '  event stop  <имя> <server|client> [hvid]' -ForegroundColor Gray
    Write-Host '  online / whoami / state                 статус' -ForegroundColor Gray
    Write-Host '  seturl / login / cls / menu / exit' -ForegroundColor Gray
    Write-Host ''
    Write-Host '  Серверные команды тоже работают: addvalue, removevalue, cleanvalue,' -ForegroundColor DarkGray
    Write-Host '  vipeaccount, setrecord, setrank, announcement, event ...' -ForegroundColor DarkGray
    Write-Host '  Эвенты: gold2 luck2 snow gold5 luck5 gold10 luck10 gold20 luck20 gold9999 luck9999 immunity' -ForegroundColor DarkGray
    Write-Host '  Права: moderator — игроки, admin — всё.' -ForegroundColor DarkGray
}

function Invoke-GoldaApi {
    param(
        [string]$Method,
        [string]$Path,
        [object]$Body = $null,
        [bool]$Auth = $true
    )
    $headers = @{
        'Accept' = 'application/json'
        'User-Agent' = 'GoldaAdminConsole/1.0'
    }
    if ($Auth -and $script:Token) {
        $headers['Authorization'] = 'Bearer ' + $script:Token
    }
    $uri = $script:Server.TrimEnd('/') + $Path
    $params = @{
        Uri = $uri
        Method = $Method
        Headers = $headers
        TimeoutSec = 20
    }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Compress -Depth 8
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($json)
        $params['ContentType'] = 'application/json; charset=utf-8'
    }
    try {
        return Invoke-RestMethod @params
    } catch {
        $message = $_.Exception.Message
        $response = $_.Exception.Response
        if ($null -ne $response) {
            try {
                $stream = $response.GetResponseStream()
                $reader = New-Object System.IO.StreamReader -ArgumentList $stream
                $text = $reader.ReadToEnd()
                try {
                    $obj = $text | ConvertFrom-Json
                    if ($obj.message) { $message = [string]$obj.message }
                    elseif ($obj.error) { $message = [string]$obj.error }
                    elseif ($text) { $message = $text }
                } catch {
                    if ($text) { $message = $text }
                }
            } catch { }
        }
        throw $message
    }
}

function Connect-Admin {
    param([string]$Hvid, [string]$Password)
    $result = Invoke-GoldaApi -Method 'POST' -Path '/api/auth/login' -Body @{ hvid = $Hvid; password = $Password } -Auth $false
    if (-not $result.token) { throw 'Сервер не выдал токен' }
    $script:Token = $result.token
    $script:Profile = $result.profile
    $script:Hvid = $result.profile.hvid
    try {
        $state = Invoke-GoldaApi -Method 'GET' -Path '/api/state'
        $script:Profile = $state.profile
        $script:Online = $state.online
    } catch { }
}

function Send-ServerCommand {
    param([string]$Line)
    if (-not $Line.Trim()) { return }
    try {
        $result = Invoke-GoldaApi -Method 'POST' -Path '/api/admin/command' -Body @{ line = $Line }
        if ($result.output) {
            Write-Host ('  ' + $result.output) -ForegroundColor Green
        } else {
            Write-Host '  OK' -ForegroundColor Green
        }
        if ($result.profile) { $script:Profile = $result.profile }
    } catch {
        Write-Host ('  Ошибка: ' + $_) -ForegroundColor Red
    }
}

function Ask-Text {
    param([string]$Prompt, [string]$Default = '')
    $label = $Prompt
    if ($Default) { $label = $Prompt + ' [' + $Default + ']' }
    $value = Read-Host ('  ' + $label)
    if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
    return $value.Trim()
}

function Ask-Hvid {
    param([string]$Prompt = 'HVID')
    while ($true) {
        $value = Ask-Text $Prompt
        if ($value -match '^\d{6}$') { return $value }
        Write-Host '  HVID — ровно 6 цифр.' -ForegroundColor Red
    }
}

function Show-EventNames {
    Write-Host '  gold2  luck2  snow  gold5  luck5  gold10  luck10' -ForegroundColor DarkGray
    Write-Host '  gold20 luck20 gold9999 luck9999 immunity' -ForegroundColor DarkGray
}

function Invoke-MenuAction {
    param([string]$Number)
    switch ($Number) {
        '1' {
            $hvid = Ask-Hvid
            $rank = Ask-Text 'Ранг (player/moderator/admin)' 'admin'
            if ($rank -eq 'mod') { $rank = 'moderator' }
            Send-ServerCommand ('setrank ' + $hvid + ' ' + $rank)
        }
        '2' {
            $hvid = Ask-Hvid
            $amount = Ask-Text 'Сколько голды выдать' '1000'
            Send-ServerCommand ('addvalue ' + $hvid + ' ' + $amount + ' gold')
        }
        '3' {
            $hvid = Ask-Hvid
            $amount = Ask-Text 'Сколько голды забрать' '1000'
            Send-ServerCommand ('removevalue ' + $hvid + ' ' + $amount + ' gold')
        }
        '4' {
            $hvid = Ask-Hvid
            Send-ServerCommand ('cleanvalue ' + $hvid + ' gold')
        }
        '5' {
            $hvid = Ask-Hvid
            $time = Ask-Text 'Время (30m, 2h, 7d, perm)' '1h'
            $reason = Ask-Text 'Причина' 'без причины'
            Send-ServerCommand ('ban ' + $hvid + ' ' + $time + ' ' + $reason)
        }
        '6' {
            $hvid = Ask-Hvid
            Send-ServerCommand ('kick ' + $hvid)
        }
        '7' {
            Show-EventNames
            $name = Ask-Text 'Эвент' 'gold2'
            $scope = Ask-Text 'Куда (server/client)' 'server'
            $minutes = Ask-Text 'Минуты' '30'
            if ($scope -eq 'client') {
                $hvid = Ask-Hvid 'HVID игрока'
                Send-ServerCommand ('event start ' + $name + ' client ' + $hvid + ' ' + $minutes)
            } else {
                Send-ServerCommand ('event start ' + $name + ' server ' + $minutes)
            }
        }
        '8' {
            Show-EventNames
            $name = Ask-Text 'Эвент' 'gold2'
            $scope = Ask-Text 'Куда (server/client)' 'server'
            if ($scope -eq 'client') {
                $hvid = Ask-Hvid 'HVID игрока'
                Send-ServerCommand ('event stop ' + $name + ' client ' + $hvid)
            } else {
                Send-ServerCommand ('event stop ' + $name + ' server')
            }
        }
        '9' {
            $text = Ask-Text 'Текст объявления'
            if ($text) {
                Send-ServerCommand ('announcement "' + ($text -replace '"', "'") + '"')
            }
        }
        '0' {
            $free = Ask-Text 'Серверная команда'
            if ($free) { Send-ServerCommand $free }
        }
        default { Show-Menu }
    }
}

function Read-Login {
    while ($true) {
        $defaultHvid = $env:GOLDA_HVID
        $prompt = 'HVID администратора (6 цифр)'
        if ($defaultHvid) { $prompt = $prompt + ' [' + $defaultHvid + ']' }
        $value = Read-Host ('  ' + $prompt)
        if ([string]::IsNullOrWhiteSpace($value) -and $defaultHvid) { $value = $defaultHvid }
        $value = $value.Trim()
        if ($value -notmatch '^\d{6}$') {
            Write-Host '  HVID — ровно 6 цифр.' -ForegroundColor Red
            continue
        }
        if ($env:GOLDA_PASSWORD) {
            $password = $env:GOLDA_PASSWORD
        } else {
            $secure = Read-Host '  Пароль' -AsSecureString
            $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
            try {
                $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
            } finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
            }
        }
        if (-not $password) {
            Write-Host '  Пароль не введён.' -ForegroundColor Red
            continue
        }
        try {
            Connect-Admin $value $password
            return
        } catch {
            Write-Host ('  Вход не удался: ' + $_) -ForegroundColor Red
            $again = Read-Host '  Enter — повторить, Q — выход'
            if ($again -match '^(q|й|exit)$') { exit 0 }
        }
    }
}

Show-Intro
$serverInput = Read-Host ('  Сервер [' + $script:Server + ']')
if (-not [string]::IsNullOrWhiteSpace($serverInput)) {
    $script:Server = $serverInput.Trim().TrimEnd('/')
}
if ($script:Server -notmatch '^https?://') {
    $script:Server = 'https://' + $script:Server
}
if ($script:Server -match ':3000($|/)') {
    Write-Host '  Внимание: снаружи Suga работает 443, порт :3000 обычно не открыт.' -ForegroundColor Yellow
}
Save-Server
Read-Login
Show-Header
Show-Menu

while ($true) {
    Write-Host ''
    $line = Read-Host '  golda'
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }
    $lower = $line.ToLowerInvariant()

    if ($lower -in @('exit', 'quit', 'q', 'выход')) { break }
    elseif ($lower -in @('help', '?', 'h', 'помощь', 'manual', 'мануал')) { Show-Help }
    elseif ($lower -in @('menu', 'm', 'меню')) { Show-Menu }
    elseif ($lower -in @('cls', 'clear', 'очистить')) { Show-Header; Show-Menu }
    elseif ($lower -eq 'seturl') {
        $newUrl = Read-Host '  Новый адрес сервера'
        if ($newUrl.Trim()) {
            $script:Server = $newUrl.Trim().TrimEnd('/')
            if ($script:Server -notmatch '^https?://') { $script:Server = 'https://' + $script:Server }
            Save-Server
            $script:Token = ''
            Read-Login
            Show-Header
        }
    }
    elseif ($lower -eq 'login') {
        $script:Token = ''
        Read-Login
        Show-Header
    }
    elseif ($lower -eq 'whoami') {
        if ($script:Profile) {
            Write-Host ('  HVID ' + $script:Profile.hvid + ' · ранг ' + $script:Profile.rank + ' · голда ' + $script:Profile.gold) -ForegroundColor Cyan
        }
    }
    elseif ($lower -eq 'state') {
        try {
            $state = Invoke-GoldaApi -Method 'GET' -Path '/api/state'
            Write-Host ('  Онлайн: ' + $state.online + ' · голда: ' + $state.profile.gold + ' · рекорд: ' + $state.profile.best) -ForegroundColor Cyan
            if ($state.events.Count -gt 0) {
                foreach ($ev in $state.events) {
                    Write-Host ('  Эвент: ' + $ev.label + ' (' + $ev.scope + ') до ' + (Get-Date -Date ([DateTimeOffset]::FromUnixTimeMilliseconds($ev.endsAt).LocalDateTime) -Format 'HH:mm:ss')) -ForegroundColor DarkGray
                }
            } else {
                Write-Host '  Активных эвентов нет.' -ForegroundColor DarkGray
            }
        } catch { Write-Host ('  Ошибка: ' + $_) -ForegroundColor Red }
    }
    elseif ($lower -match '^[0-9]$') { Invoke-MenuAction $lower }
    elseif ($line -match '^(rank|setrank)\s+(\d{6})\s+(player|moderator|mod|admin)$') {
        $rank = $matches[3]
        if ($rank -eq 'mod') { $rank = 'moderator' }
        Send-ServerCommand ('setrank ' + $matches[2] + ' ' + $rank)
    }
    elseif ($line -match '^(add|give)\s+(\d{6})\s+(\d+)$') {
        Send-ServerCommand ('addvalue ' + $matches[2] + ' ' + $matches[3] + ' gold')
    }
    elseif ($line -match '^remove\s+(\d{6})\s+(\d+)$') {
        Send-ServerCommand ('removevalue ' + $matches[1] + ' ' + $matches[2] + ' gold')
    }
    elseif ($line -match '^clean\s+(\d{6})$') {
        Send-ServerCommand ('cleanvalue ' + $matches[1] + ' gold')
    }
    elseif ($line -match '^unban\s+(\d{6})$') {
        Send-ServerCommand ('unban ' + $matches[1])
    }
    elseif ($line -match '^kick\s+(\d{6})$') {
        Send-ServerCommand ('kick ' + $matches[1])
    }
    elseif ($line -match '^record\s+(\d{6})\s+(\d+)$') {
        Send-ServerCommand ('setrecord ' + $matches[1] + ' ' + $matches[2])
    }
    elseif ($line -match '^pack\s+([\d\.]+)$') {
        $amount = 0
        try { $amount = [int]($matches[1] -replace '\.', '') } catch { $amount = 0 }
        if ($amount -le 0) {
            Write-Host '  Некорректная сумма пака.' -ForegroundColor Red
        } else {
            try {
                $result = Invoke-GoldaApi -Method 'POST' -Path '/api/admin/pack' -Body @{ amount = $amount }
                Write-Host ('  Пак ' + $amount + ' выдан. Баланс: ' + $result.profile.gold) -ForegroundColor Green
                if ($result.profile) { $script:Profile = $result.profile }
            } catch {
                Write-Host ('  Ошибка: ' + $_) -ForegroundColor Red
            }
        }
    }
    elseif ($line -match '^wipe\s+(\d{6})$') {
        Send-ServerCommand ('vipeaccount ' + $matches[1])
    }
    elseif ($line -match '^announce\s+(.+)$') {
        $text = $matches[1] -replace '"', "'"
        Send-ServerCommand ('announcement "' + $text + '"')
    }
    elseif ($line -match '^ban\s+(\d{6})\s+(\S+)(?:\s+(.*))?$') {
        $reason = $matches[3]
        if (-not $reason) { $reason = 'без причины' }
        Send-ServerCommand ('ban ' + $matches[1] + ' ' + $matches[2] + ' ' + $reason)
    }
    elseif ($lower -eq 'ban') { Invoke-MenuAction '5' }
    elseif ($lower -eq 'kick') { Invoke-MenuAction '6' }
    elseif ($lower -eq 'event') { Invoke-MenuAction '7' }
    elseif ($lower -eq 'online') { Send-ServerCommand 'online' }
    elseif ($lower -eq 'events') {
        try {
            $state = Invoke-GoldaApi -Method 'GET' -Path '/api/state'
            if ($state.events.Count -eq 0) { Write-Host '  Активных эвентов нет.' -ForegroundColor DarkGray }
            foreach ($ev in $state.events) {
                Write-Host ('  ' + $ev.emoji + ' ' + $ev.label + ' · ' + $ev.scope + ' · до ' + (Get-Date -Date ([DateTimeOffset]::FromUnixTimeMilliseconds($ev.endsAt).LocalDateTime) -Format 'HH:mm:ss')) -ForegroundColor Cyan
            }
        } catch { Write-Host ('  Ошибка: ' + $_) -ForegroundColor Red }
    }
    else {
        Send-ServerCommand $line
    }
}

Write-Host ''
Write-Host '  Выход. Сервер не изменён без твоей команды.' -ForegroundColor DarkGray
