#requires -Version 7.4
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Package)

# Run against an already unlocked QA session. Never start the GUI or read bridge secrets.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $utf8
$packageRoot = (Resolve-Path -LiteralPath $Package).Path
$adapter = Join-Path $packageRoot 'RoboVoice-MCP.exe'
if (!(Test-Path -LiteralPath $adapter -PathType Leaf)) { throw 'Adaptador MCP ausente do pacote.' }
if (!$env:LOCALAPPDATA -or !(Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'RoboVoice\bridge.json') -PathType Leaf)) {
    throw 'Habilite o MCP na sessão de teste do perfil QA antes de iniciar.'
}

$script:sequence = 0
$checked = [Collections.Generic.HashSet[string]]::new()
$renders = [Collections.Generic.List[object]]::new()
$client = [Diagnostics.Process]::new()
$start = $client.StartInfo
$start.FileName = $adapter
$start.WorkingDirectory = $packageRoot
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardInput = $true
$start.RedirectStandardOutput = $true
$start.StandardInputEncoding = $utf8
$start.StandardOutputEncoding = $utf8

function Assert-RvNativeResult([bool]$Ok, [string]$Description) {
    if (!$Ok) { throw "Falha na verificação de $Description." }
}

function Invoke-RvNativeRpc([string]$Method, [hashtable]$Body, [switch]$Notification) {
    $message = @{jsonrpc='2.0'; method=$Method; params=$Body}
    if (!$Notification) {
        $script:sequence++
        $message.id = $script:sequence
    }
    $client.StandardInput.WriteLine((ConvertTo-Json -InputObject $message -Compress -Depth 12))
    $client.StandardInput.Flush()
    if ($Notification) { return }
    $line = $client.StandardOutput.ReadLineAsync()
    if (!$line.Wait(16500) -or !$line.Result) { throw "Sem resposta MCP para $Method." }
    $response = ConvertFrom-Json -AsHashtable -InputObject $line.Result
    Assert-RvNativeResult ($response.id -eq $script:sequence -and $response.jsonrpc -eq '2.0' -and $response.Contains('result')) "JSON-RPC $Method"
    return $response.result
}

function Invoke-RvNativeTool([string]$Name, [hashtable]$Parameters = @{}, [switch]$Reject) {
    $full = "studio_$Name"
    $reply = Invoke-RvNativeRpc 'tools/call' @{name=$full;arguments=$Parameters}
    if ($Reject) {
        Assert-RvNativeResult ($reply.isError -eq $true) "rejeição de $full"
        return
    }
    if ($reply.isError) { throw "O MCP recusou $full. Confira a sessão e os limites." }
    $data = ConvertFrom-Json -InputObject $reply.content[0].text -AsHashtable
    Assert-RvNativeResult ($data -is [Collections.IDictionary] -and !$data.Contains('error')) $full
    [void]$checked.Add($full)
    return $data
}

function Wait-RvNativeJob([string]$Name, [hashtable]$Parameters = @{}) {
    $ack = Invoke-RvNativeTool $Name $Parameters
    Assert-RvNativeResult ($ack.queued -and $ack.id -gt 0) "fila de $Name"
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $timeout = if ($Name -eq 'render') { 125000 } else { 24000 }
    do {
        Start-Sleep -Milliseconds 100
        $job = Invoke-RvNativeTool 'command' @{id=$ack.id}
        if ($job.state -eq 'done') { return $job.result }
        if ($job.state -notin @('running','queued')) { throw "O comando $Name terminou em $($job.state)." }
    } while ($watch.ElapsedMilliseconds -lt $timeout)
    throw "Tempo esgotado em $Name."
}

function Write-RvNativeMeasure([string]$Test, $Value) {
    Write-Host (ConvertTo-Json -InputObject ([ordered]@{test=$Test; result=$Value}) -Compress -Depth 8)
}

$restore = $false
$tablet = $false
$started = $false
$failed = $false
try {
    $started = $client.Start()
    Assert-RvNativeResult $started 'inicialização do adaptador'
    $hello = Invoke-RvNativeRpc 'initialize' @{protocolVersion='2025-06-18';capabilities=@{};clientInfo=@{name='rv-native-test'; version='1'}}
    Assert-RvNativeResult ($hello.protocolVersion -eq '2025-06-18') 'protocolo'
    Invoke-RvNativeRpc 'notifications/initialized' @{} -Notification
    $catalog = (Invoke-RvNativeRpc 'tools/list' @{}).tools
    Assert-RvNativeResult ($catalog.Count -eq 31) '31 ferramentas'
    $status = Invoke-RvNativeTool 'status'
    Assert-RvNativeResult ($status.tools -eq 31 -and $status.panel) 'sessão do laboratório'
    Write-RvNativeMeasure 'status' $status
    $settings = Invoke-RvNativeTool 'settings'
    Assert-RvNativeResult ($settings.Count -eq 84) '84 ajustes'
    $null = Wait-RvNativeJob 'snapshot'
    $restore = $true
    $null = Wait-RvNativeJob 'configure' @{iris=79;eyeStyle='capsule';speedRate=1.1;tone=660;signal='sine';rate=48000;lowpassHz=0;tintLeftEye='#7055cc';useLeftEye=$true}
    $patched = Invoke-RvNativeTool 'settings'
    Assert-RvNativeResult ($patched.iris -eq 79 -and $patched.eyeStyle -eq 'capsule' -and $patched.tone -eq 660) 'aplicação dos ajustes'
    $null = Wait-RvNativeJob 'restore'
    $restore = $false
    $restored = Invoke-RvNativeTool 'settings'
    foreach ($key in $settings.Keys) { Assert-RvNativeResult ($restored[$key] -ceq $settings[$key]) 'restauração dos ajustes' }
    Invoke-RvNativeTool 'configure' @{unknownSetting=2} -Reject
    Invoke-RvNativeTool 'run' @{action='record'} -Reject
    Invoke-RvNativeTool 'probe' @{hz=9999} -Reject
    Invoke-RvNativeTool 'render' @{frames=400} -Reject
    Invoke-RvNativeTool 'tablet' @{cpu=500} -Reject
    $pending = Invoke-RvNativeTool 'snapshot'
    $cancel = Invoke-RvNativeTool 'cancel' @{id=$pending.id}
    Assert-RvNativeResult ($cancel.state -eq 'cancelled') 'cancelamento'
    $null = Wait-RvNativeJob 'run' @{action='reset-metrics'}
    foreach ($action in 'pause','resume','latency','benchmark','analyze-tone') {
        $null = Wait-RvNativeJob 'run' @{action=$action}
        $metrics = (Invoke-RvNativeTool 'metrics').metrics
        $ok = switch ($action) {
            'pause' { $metrics.paused -eq 1 }
            'resume' { $metrics.paused -eq 0 }
            'latency' { $metrics.latencyMs -gt 0 }
            'benchmark' { $metrics.speedup -gt 0 }
            'analyze-tone' { $metrics.freqHz -gt 0 }
        }
        Assert-RvNativeResult $ok $action
    }
    $bench = Invoke-RvNativeTool 'benchmark' @{rate=48000;seconds=10}
    Assert-RvNativeResult ($bench.elapsedMs -gt 0 -and $bench.speedup -gt 0) 'velocidade do motor'
    Write-RvNativeMeasure 'benchmark' $bench
    foreach ($hz in 110,220,440,880,2000) {
        $tone = Invoke-RvNativeTool 'probe' @{hz=$hz}
        Assert-RvNativeResult ([Math]::Abs($tone.freqHz-$hz) -lt 5 -and !$tone.Contains('pcm')) "tom de $hz Hz"
    }
    foreach ($name in 'integrity','system','memory','event_loop','frequency_sweep','gain','noise','clipping','gate','limiter','regression','batch_benchmark') {
        $report = Invoke-RvNativeTool $name
        $ok = switch ($name) {
            'integrity' { $report.ok -and $report.checked -ge 4 }
            'system' { $report.parallelism -gt 0 }
            'memory' { $report.rssMiB -gt 0 }
            'event_loop' { $report.durationMs -ge 250 -and $report.samples -gt 0 }
            'regression' { $report.ok -and $report.checks.Count -eq 6 }
            'frequency_sweep' { $report.rows.Count -ge 8 -and $report.rows[0].deltaDb -lt -10 }
            'gain' { [Math]::Abs($report.rows[-1].errorDb) -lt 0.1 }
            'noise' { $report.rows[0].rmsDb -le -100 }
            'clipping' { $report.rows[-1].clipFraction -gt 0.6 }
            'gate' { $report.rows[0].gateGainDb -lt -20 }
            'limiter' { [Math]::Abs($report.rows[0].outPeakDb+12) -lt 0.1 }
            'batch_benchmark' { $report.medianMs -gt 0 -and $report.rows.Count -eq 3 }
        }
        Assert-RvNativeResult $ok $name
        if ($report.Contains('rows')) { Write-RvNativeMeasure $name @{samples=$report.rows.Count} }
        elseif ($name -eq 'regression') { Write-RvNativeMeasure $name $report.checks }
        else { Write-RvNativeMeasure $name $report }
    }
    foreach ($preset in 'quick','audio','performance','full') {
        $test = Wait-RvNativeJob 'suite' @{preset=$preset}
        Write-RvNativeMeasure $preset @{passed=$test.passed;total=$test.total;elapsedMs=$test.elapsedMs}
        Assert-RvNativeResult ($test.total -gt 0 -and $test.passed -eq $test.total) "bateria $preset"
    }
    Assert-RvNativeResult ((Invoke-RvNativeTool 'results').suite.total -gt 0) 'resultados da bateria'
    Assert-RvNativeResult ((Invoke-RvNativeTool 'timeline' @{limit=10}).samples.Count -gt 0) 'linha do tempo'
    $state = Invoke-RvNativeTool 'tablet' @{ramMB=512;storageGB=8;freeMB=32;cpu=32;cores=1;width=480;height=320;colors='washed';stallMs=400;periodMs=1500}
    $tablet = $true
    Assert-RvNativeResult ($state.running -and $state.config.cpu -eq 32) 'início do tablet'
    $ready = [Diagnostics.Stopwatch]::StartNew()
    do {
        $info = Invoke-RvNativeTool 'tablet_status'
        if ($info.observed.Contains('width')) { break }
        Start-Sleep -Milliseconds 100
    } while ($ready.ElapsedMilliseconds -lt 5000)
    Write-RvNativeMeasure 'tablet_status' $info
    Assert-RvNativeResult ($info.observed.width -eq 480 -and $info.observed.height -eq 320 -and $info.observed.cpuApplied) 'configuração do tablet'
    foreach ($size in 4,64) {
        $storage = Wait-RvNativeJob 'storage' @{sizeMB=$size}
        Assert-RvNativeResult ($storage.wouldFit -eq [int]($size -le 32)) "espaço para $size MB"
    }
    for ($round=1;$round -le 3;$round++) {
        $stats = Wait-RvNativeJob 'render' @{field='iris';frames=100}
        Write-RvNativeMeasure "iris-$round" $stats
        Assert-RvNativeResult ($stats.frames -eq 100 -and $stats.changes -eq 100 -and $stats.stalls -ge 1 -and $stats.maxMs -ge 400 -and $stats.fps -gt 0 -and $stats.durationMs -gt 0) "100 quadros da íris na rodada $round"
        $renders.Add($stats)
    }
    Write-RvNativeMeasure 'tablet_final' (Invoke-RvNativeTool 'tablet_status').observed
    $end = Invoke-RvNativeTool 'tablet_close'
    Assert-RvNativeResult (!$end.running) 'encerramento do tablet'
    $tablet = $false
    foreach ($entry in $catalog) { Assert-RvNativeResult ($checked.Contains($entry.name)) "cobertura de $($entry.name)" }
    Write-RvNativeMeasure 'summary' @{tools=$checked.Count;settings=$settings.Count;renders=$renders;ok=$true}
} catch {
    $failed = $true
    [Console]::Error.WriteLine("Teste nativo falhou na linha $($_.InvocationInfo.ScriptLineNumber). $($_.Exception.Message)")
} finally {
    if ($started -and !$client.HasExited) {
        try {
            if ($tablet) { $null = Invoke-RvNativeTool 'tablet_close' }
            if ($restore) { $null = Wait-RvNativeJob 'restore' }
        } catch { $failed=$true; [Console]::Error.WriteLine('Falha ao restaurar a sessão de testes.') }
        $client.StandardInput.Close()
        if (!$client.WaitForExit(2000)) { $client.Kill(); $failed=$true }
    }
    $client.Dispose()
}
if ($failed) { exit 1 }
