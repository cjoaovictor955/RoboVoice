#requires -Version 7.4
[CmdletBinding()]
param()
$ErrorActionPreference="Stop"
Push-Location $PSScriptRoot
try {
 if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Use Windows x64.' }
 $env:PATH="$HOME\.cargo\bin;"+$env:PATH
 $env:RUSTUP_TOOLCHAIN='1.100.1-x86_64-pc-windows-msvc'
 $env:CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/build" + [char]31 + "-Ctarget-feature=+crt-static"
 cargo build --target x86_64-pc-windows-msvc --release --locked --bins
 if ($LASTEXITCODE){throw "Falha no build Rust"}
 & "$PSScriptRoot/native/build.ps1"
 $stage=New-Item -ItemType Directory -Path "out/native-$([guid]::NewGuid().ToString('N'))/RoboVoice" -Force
 $dst=$stage.FullName
 $rt=(New-Item -ItemType Directory -Path "$dst/runtime").FullName
 foreach($file in "RoboVoice.exe","RoboVoice-MCP.exe","RoboVoice-Admin.exe"){ Copy-Item -LiteralPath "target/x86_64-pc-windows-msvc/release/$file" -Destination $dst }
 foreach($file in "rvdsp.dll","rvtool.exe"){Copy-Item -LiteralPath "native/build/$file" -Destination $rt}
 Copy-Item -LiteralPath '../LICENSE','README.md' -Destination $dst
 $meta=cargo metadata --locked --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc|ConvertFrom-Json
 if ($LASTEXITCODE){throw "Falha ao listar dependências"}
 $notices=foreach($p in $meta.packages|Where-Object source){
   $folder=Split-Path -Parent $p.manifest_path
   "$($p.name) $($p.version)  $($p.license)  $($p.repository)"
   foreach($notice in Get-ChildItem -LiteralPath $folder -File |Where-Object Name -match '^(COPYING|LICENSE|NOTICE)([._-]|$)'){
     Get-Content -LiteralPath $notice.FullName -Raw -Encoding utf8
   }
 }
 $notices -join "`n"|Set-Content "$rt/NOTICES.txt" -Encoding utf8NoBOM
 $manifest=[ordered]@{}
 foreach($entry in Get-ChildItem -LiteralPath $dst -Recurse -File){
   $key=[IO.Path]::GetRelativePath($dst,$entry.FullName).Replace('\','/')
   $manifest[$key]=(Get-FileHash -LiteralPath $entry.FullName).Hash.ToLowerInvariant()
 }
 $manifest|ConvertTo-Json|Set-Content "$rt/integrity.json" -Encoding utf8NoBOM
 tar.exe -a -cf out/RoboVoice-Windows-x64.zip -C $stage.Parent.FullName RoboVoice
 if ($LASTEXITCODE){throw "Falha ao compactar"}
 $dst
} finally {Pop-Location}
