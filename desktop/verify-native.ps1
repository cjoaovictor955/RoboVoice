#requires -Version 7.4
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Package,[Parameter(Mandatory)][string]$Review)
$ErrorActionPreference='Stop'
$packageDir=(Resolve-Path -LiteralPath $Package).Path
$dir=(New-Item -ItemType Directory -Path $Review -ErrorAction Stop).FullName
$qa=(New-Item -ItemType Directory -Path "$dir/RoboVoice").FullName
New-Item -ItemType File "$qa/qa.marker"|Out-Null
$old=$env:LOCALAPPDATA
$env:LOCALAPPDATA=$dir
$profileDir=Join-Path $qa 'Native'
try {
 if(!$env:RV_TEST_PASSWORD){throw 'Defina RV_TEST_PASSWORD no processo de teste.'}
 $info=[Diagnostics.ProcessStartInfo]::new("$packageDir/RoboVoice.exe","--verify")
 $info.UseShellExecute=$false
 $info.WorkingDirectory=$packageDir
 $app=[Diagnostics.Process]::Start($info)
 Remove-Item Env:RV_TEST_PASSWORD
 $timer=[Diagnostics.Stopwatch]::StartNew()
 while(!(Test-Path -LiteralPath "$profileDir/pronto.json")){
    if($app.HasExited -or $timer.Elapsed.TotalSeconds -gt 90){
        if(Test-Path "$profileDir/erro.txt"){Get-Content "$profileDir/erro.txt"}
        throw "Falha ao abrir ou verificar a janela do Windows. ExitCode $($app.ExitCode)"
    }
    Start-Sleep -Milliseconds 100
 }
 Get-Content "$profileDir/pronto.json"
 $app.Refresh()
 $app|Select-Object Id,MainWindowTitle,WorkingSet64|Format-List
 if(!$app.MainWindowHandle){throw "Janela nativa ausente."}
 if($app.Modules.ModuleName -match '^(node|chrome|msedge|webview2loader|electron|libcef)\.(exe|dll)$'){throw 'Dependência web no processo.'}
 $children=Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id)"
 if ($children.Name -match 'chrome|node|msedge|webview|electron'){throw 'O aplicativo abriu um navegador ou servidor.'}
 & pwsh -NoProfile -File "$PSScriptRoot/test-native.ps1" -Package $packageDir
 if($LASTEXITCODE){throw 'Falha na integração MCP.'}
} finally {
 if($app -and !$app.HasExited) {
   if(Test-Path $profileDir){New-Item -ItemType File "$profileDir/encerrar"|Out-Null}
   if(!$app.WaitForExit(7000)){[void]$app.CloseMainWindow();$app.WaitForExit(5000)|Out-Null}
 }
 $env:LOCALAPPDATA=$old
}
if (!$app.HasExited -or $app.ExitCode -ne 0 -or (Test-Path "$qa/bridge.json")) {throw 'O aplicativo não encerrou corretamente.'}
