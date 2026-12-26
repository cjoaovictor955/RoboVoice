#requires -Version 7.4
# Offline integration checks. No microphone, network requests or speaker output.
[CmdletBinding()]
param([string]$Rustc, [string]$VcTools = $env:VCToolsInstallDir, [string]$WindowsKits = "${env:ProgramFiles(x86)}\Windows Kits\10")
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Use PowerShell x64 no Windows.' }
if (!$Rustc) {
    $Rustc = "$HOME\.rustup\toolchains\1.100.1-x86_64-pc-windows-msvc\bin\rustc.exe"
    if (!(Test-Path -LiteralPath $Rustc)) { $Rustc = 'rustc.exe' }
}
if (!$VcTools) {
    $locator = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $install = & $locator -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$install) { throw 'Instale as ferramentas C++ x64 do Visual Studio ou informe -VcTools.' }
    $VcTools = Get-ChildItem -LiteralPath "$install\VC\Tools\MSVC" -Directory |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
$sdk = Get-ChildItem -LiteralPath "$WindowsKits\Lib" -Directory |
    Where-Object { Test-Path -LiteralPath "$($_.FullName)\um\x64\sapi.lib" } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty Name
if (!$sdk) { throw 'Windows SDK x64 com SAPI não encontrado.' }
$bin = "$VcTools\bin\Hostx64\x64"
$dll = "$PSScriptRoot\build\rvdsp.dll"
if (!(Test-Path -LiteralPath $dll)) { throw 'Compile primeiro com desktop/native/build.ps1.' }
$root = [IO.Directory]::CreateDirectory("$PSScriptRoot\..\target").FullName
$stage = [IO.Directory]::CreateDirectory("$root\voice-test-$([guid]::NewGuid().ToString('N'))").FullName
$oldInclude, $oldLib = $env:INCLUDE, $env:LIB
Push-Location -LiteralPath $stage
try {
    $env:INCLUDE = "$VcTools\include;$WindowsKits\Include\$sdk\shared;$WindowsKits\Include\$sdk\um;$WindowsKits\Include\$sdk\ucrt;$WindowsKits\Include\$sdk\winrt"
    $env:LIB = "$VcTools\lib\x64;$WindowsKits\Lib\$sdk\um\x64;$WindowsKits\Lib\$sdk\ucrt\x64"
    Copy-Item -LiteralPath $dll -Destination "$stage\rvdsp.dll"
    & "$bin\cl.exe" /nologo /std:c++20 /W4 /WX /EHsc /O2 /MT /GS /utf-8 /c "$PSScriptRoot\voice.cpp"
    if ($LASTEXITCODE -ne 0) { throw 'Falha na compilação C++.' }
    & $Rustc --edition=2024 --target=x86_64-pc-windows-msvc -Dwarnings -Copt-level=1 "-Clinker=$bin\link.exe" '-Ctarget-feature=+crt-static' '-Clink-arg=voice.obj' -lsapi -lole32 -luuid -lwinmm -lmfuuid --test "$PSScriptRoot\..\src\voice.rs" -o voice-tests.exe
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao vincular os testes de voz.' }
    & "$stage\voice-tests.exe" --include-ignored --test-threads=1 --nocapture
    if ($LASTEXITCODE -ne 0) { throw 'Falha nos testes de voz.' }
} finally {
    $env:INCLUDE, $env:LIB = $oldInclude, $oldLib
    Pop-Location
    if ([IO.Path]::GetDirectoryName($stage) -eq $root -and [IO.Path]::GetFileName($stage) -match '^voice-test-[a-f0-9]{32}$') {
        foreach ($file in Get-ChildItem -LiteralPath $stage -File) { Remove-Item -LiteralPath $file.FullName }
        if (!(Get-ChildItem -LiteralPath $stage -Force)) { Remove-Item -LiteralPath $stage }
    }
}
