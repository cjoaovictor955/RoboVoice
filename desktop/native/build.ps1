#requires -Version 7.4
[CmdletBinding()]
param(
    [string]$Rustc,
    [string]$VcTools = $env:VCToolsInstallDir,
    [string]$WindowsKits = "${env:ProgramFiles(x86)}\Windows Kits\10"
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Use PowerShell x64 no Windows.' }

function Invoke-RvNativeTool([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program falhou com código $LASTEXITCODE." }
}

if (!$Rustc) {
    $Rustc = "$HOME\.rustup\toolchains\1.100.1-x86_64-pc-windows-msvc\bin\rustc.exe"
    if (!(Test-Path -LiteralPath $Rustc)) {
        $Rustc = "$HOME\.rustup\toolchains\stable-x86_64-pc-windows-msvc\bin\rustc.exe"
    }
}
if (!$VcTools) {
    $locator = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $install = Invoke-RvNativeTool $locator @(
        '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'
    )
    if (!$install) { throw 'Instale as ferramentas C++ x64 do Visual Studio ou informe -VcTools.' }
    $VcTools = Get-ChildItem -LiteralPath "$install\VC\Tools\MSVC" -Directory |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
$bin = "$VcTools\bin\Hostx64\x64"
$sdk = Get-ChildItem -LiteralPath "$WindowsKits\Lib" -Directory |
    Where-Object { (Test-Path -LiteralPath "$($_.FullName)\um\x64\kernel32.lib") -and
                   (Test-Path -LiteralPath "$($_.FullName)\ucrt\x64\libucrt.lib") } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty Name
if (!$sdk) { throw 'Windows SDK x64 não encontrado.' }
foreach ($file in $Rustc, "$bin\cl.exe", "$bin\link.exe") {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Ferramenta ausente: $file" }
}

$out = [IO.Directory]::CreateDirectory("$PSScriptRoot\build").FullName
$stage = [IO.Directory]::CreateDirectory("$out\stage-$([guid]::NewGuid().ToString('N'))").FullName
$oldInclude, $oldLib = $env:INCLUDE, $env:LIB
Push-Location -LiteralPath $stage
try {
    $env:INCLUDE = "$VcTools\include;$WindowsKits\Include\$sdk\shared;$WindowsKits\Include\$sdk\um;$WindowsKits\Include\$sdk\ucrt"
    $env:LIB = "$VcTools\lib\x64;$WindowsKits\Lib\$sdk\um\x64;$WindowsKits\Lib\$sdk\ucrt\x64"
    $cpp = @('/nologo', '/std:c++20', '/W4', '/WX', '/EHsc', '/O2', '/MT', '/GS', '/utf-8')
    $rust = @('--edition=2024', '--target=x86_64-pc-windows-msvc', '-Copt-level=3',
        "--remap-path-prefix=$PSScriptRoot=/native", "--remap-path-prefix=$HOME=/build",
        '-Ctarget-feature=+crt-static', "-Clinker=$bin\link.exe", '-Clink-arg=/NOLOGO',
        '-Cstrip=symbols', '-Dwarnings')

    Invoke-RvNativeTool "$bin\cl.exe" ($cpp + @('/c', "$PSScriptRoot\render.cpp"))
    Invoke-RvNativeTool $Rustc ($rust + @('-Cpanic=abort', '--crate-type=cdylib', "$PSScriptRoot\rvdsp.rs",
        '-Clink-arg=render.obj', '-o', 'rvdsp.dll'))
    Invoke-RvNativeTool $Rustc ($rust + @('-Cpanic=abort', "$PSScriptRoot\rvtool.rs", '-o', 'rvtool.exe'))
    Invoke-RvNativeTool "$bin\cl.exe" ($cpp + @("$PSScriptRoot\tests.cpp", 'rvdsp.dll.lib', '/Fetests.exe'))
    Invoke-RvNativeTool $Rustc ($rust + @('--test', "$PSScriptRoot\cli_tests.rs", '-o', 'cli_tests.exe'))
    Invoke-RvNativeTool "$stage\tests.exe" @()
    Invoke-RvNativeTool "$stage\cli_tests.exe" @()

    foreach ($name in 'rvdsp.dll', 'rvtool.exe') {
        [IO.File]::Copy("$stage\$name", "$out\$name", $true)
        Get-Item -LiteralPath "$out\$name" | Select-Object Name, Length, FullName
    }
} finally {
    $env:INCLUDE, $env:LIB = $oldInclude, $oldLib
    Pop-Location
    if ([IO.Path]::GetDirectoryName($stage) -eq $out -and [IO.Path]::GetFileName($stage) -match '^stage-[a-f0-9]{32}$') {
        foreach ($artifact in Get-ChildItem -LiteralPath $stage -File) {
            Remove-Item -LiteralPath $artifact.FullName
        }
        if (!(Get-ChildItem -LiteralPath $stage -Force)) { Remove-Item -LiteralPath $stage }
    }
}
