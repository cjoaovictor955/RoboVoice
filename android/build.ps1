#requires -Version 7.4
[CmdletBinding()]
param(
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Jdk = $env:JAVA_HOME,
    [string]$Llvm = "$env:ProgramFiles\Microsoft Visual Studio\2022\Community\VC\Tools\Llvm\x64\bin",
    [string]$Rustc = "$HOME\.rustup\toolchains\1.100.1-x86_64-pc-windows-msvc\bin\rustc.exe",
    [Parameter(ParameterSetName='Release')][switch]$InitializeSigning,
    [Parameter(ParameterSetName='Check', Mandatory)][switch]$CheckAndroid,
    [Parameter(ParameterSetName='Test')][switch]$MeasureMemory,
    [Parameter(ParameterSetName='Test', Mandatory)][switch]$TestNative
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Este build usa a proteção de chaves do Windows.' }
$androidRoot = "${env:ProgramFiles(x86)}\Android"
if (!$Sdk) { $Sdk = "$androidRoot\android-sdk" }
if (!$Jdk) { $Jdk = "$androidRoot\openjdk\jdk-17.0.21.1" }
$tools = "$Sdk\build-tools\35.0.0"
$platform = "$Sdk\platforms\android-35\android.jar"
$java = "$Jdk\bin\java.exe"
$signer = "$tools\lib\apksigner.jar"
$manifest = "$PSScriptRoot\AndroidManifest.xml"
$output = [IO.Path]::GetFullPath("$PSScriptRoot\..\public\robovoice-android.apk")
$keys = "$env:LOCALAPPDATA\RoboVoice\AndroidSigning"
$store = "$keys\robovoice.p12"
$passwordFile = "$keys\password.dpapi"

function Invoke-BuildTool([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program falhou (código $LASTEXITCODE)." }
}

# Restrict the password to the child process. Never include it in a command line.
function Invoke-SigningTool([string]$Program, [string[]]$Arguments, [securestring]$Secret) {
    $start = [Diagnostics.ProcessStartInfo]::new($Program)
    $start.UseShellExecute = $false
    foreach ($item in $Arguments) { $start.ArgumentList.Add($item) }
    $start.Environment['RV_STORE_PASS'] = [Net.NetworkCredential]::new('', $Secret).Password
    $child = [Diagnostics.Process]::Start($start)
    try {
        $child.WaitForExit()
        if ($child.ExitCode -ne 0) { throw "Assinatura falhou (código $($child.ExitCode))." }
    } finally {
        $child.Dispose()
    }
}

function New-AndroidLibrary([string]$Abi, [string]$Target, [string]$ClangTarget) {
    $library = "$work\$Abi.so"
    Invoke-BuildTool $Rustc @(
        "$PSScriptRoot\native\voice.rs", '--edition=2021', '--crate-type=lib', '--emit=obj',
        '--target', $Target, '-Cpanic=abort', '-Copt-level=3', '-Ccodegen-units=1',
        '-Crelocation-model=pic', '-o', "$work\voice.o"
    )
    # Allow vectorization of the PCM16 min/max loop.
    Invoke-BuildTool "$Llvm\clang++.exe" @(
        "--target=$ClangTarget", '-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror',
        '-I', $work, '-I', "$work\headers", '-isystem', "$Jdk\include", '-ffp-contract=off',
        '-fPIC', '-ffreestanding', '-fno-exceptions', '-fno-rtti', '-ffunction-sections',
        '-c', "$PSScriptRoot\native\bridge.cpp", '-o', "$work\bridge.o"
    )
    Invoke-BuildTool "$Llvm\ld.lld.exe" @(
        '-shared', '-soname', 'librobovoice.so', '--no-undefined', '--gc-sections',
        '-z', 'noexecstack', '-z', 'relro', '-z', 'now', '-z', 'max-page-size=16384',
        '--strip-all', "--version-script=$work\exports.map", "$work\bridge.o", "$work\voice.o", '-o', $library
    )
    $symbols = Invoke-BuildTool "$Llvm\llvm-nm.exe" @('-D', '--defined-only', '-j', $library)
    if (!$symbols -or (Compare-Object $jniMethods $symbols -CaseSensitive)) {
        throw "Símbolos JNI divergentes em $Abi."
    }
    Write-Host "$Abi - $($jniMethods.Count) funções JNI"
}

function Test-NativeVoice {
    $source = "$PSScriptRoot\src\br\org\cep\robovoice"
    Invoke-BuildTool "$Jdk\bin\javac.exe" @(
        '-encoding', 'UTF-8', '-d', $work, '-h', $work, "$source\NativeVoice.java", "$source\LocalReply.java",
        "$source\SpeechEnvelope.java", "$PSScriptRoot\test\NativeVoiceTest.java", "$PSScriptRoot\test\VoiceComponentsTest.java",
        "$source\FaceMotion.java", "$source\FaceSetting.java", "$PSScriptRoot\test\FaceMotionTest.java"
    )
    Invoke-BuildTool $Rustc @(
        "$PSScriptRoot\native\voice.rs", '--edition=2021', '--crate-type=lib', '--emit=obj',
        '--target', 'x86_64-pc-windows-msvc', '-Cpanic=abort', '-Copt-level=3', '-o', "$work\voice.obj"
    )
    Invoke-BuildTool "$Llvm\clang++.exe" @(
        '--target=x86_64-pc-windows-msvc', '-std=c++17', '-O2', '-ffreestanding', '-fno-exceptions',
        '-I', $work, '-isystem', "$Jdk\include", '-ffp-contract=off', '-Wall', '-Wextra', '-Werror',
        '-fno-rtti', '-c', "$PSScriptRoot\native\bridge.cpp", '-o', "$work\bridge.obj"
    )
    $exports = 'next', 'mouth', 'blink', 'peakPcm16', 'envelope', 'pose', 'localIntent' | ForEach-Object { "/export:Java_br_org_cep_robovoice_NativeVoice_$_" }
    Invoke-BuildTool "$Llvm\lld-link.exe" (@(
        '/dll', '/noentry', '/nodefaultlib', "/out:$work\robovoice.dll", "$work\bridge.obj", "$work\voice.obj"
    ) + $exports)
    Invoke-BuildTool $java @('-Xcheck:jni', "-Djava.library.path=$work", '-cp', $work, 'br.org.cep.robovoice.NativeVoiceTest')
    Invoke-BuildTool $java @('-Xcheck:jni', "-Djava.library.path=$work", '-cp', $work, 'br.org.cep.robovoice.VoiceComponentsTest')
    Invoke-BuildTool $java @('-Xcheck:jni', "-Djava.library.path=$work", '-cp', $work, 'br.org.cep.robovoice.FaceMotionTest')
    if ($MeasureMemory) {
        Invoke-BuildTool "$Jdk\bin\javac.exe" @(
            '-encoding', 'UTF-8', '-cp', $work, '-d', $work, "$PSScriptRoot\test\EnvelopeBenchmark.java"
        )
        Invoke-BuildTool $java @('-Xms32m', '-Xmx32m', "-Djava.library.path=$work", '-cp', $work, 'br.org.cep.robovoice.EnvelopeBenchmark')
    }
}

function New-SignedApk {
    foreach ($inputFile in @($manifest, "$PSScriptRoot\native\voice.rs", "$PSScriptRoot\native\bridge.cpp",
        $platform, "$tools\aapt2.exe", "$tools\lib\d8.jar", "$tools\core-lambda-stubs.jar", "$tools\zipalign.exe", $signer,
        $java, "$Jdk\bin\javac.exe", "$Jdk\bin\keytool.exe", "$Jdk\bin\jar.exe", $Rustc,
        "$Llvm\clang++.exe", "$Llvm\ld.lld.exe", "$Llvm\llvm-nm.exe")) {
        if (!(Test-Path -LiteralPath $inputFile -PathType Leaf)) { throw "Arquivo ausente: $inputFile" }
    }
    if ($InitializeSigning) {
        if (Test-Path -LiteralPath $keys) { throw 'Assinatura já inicializada. Preserve a chave existente.' }
    } elseif (!$CheckAndroid -and (!(Test-Path -LiteralPath $store) -or !(Test-Path -LiteralPath $passwordFile))) {
        throw 'Chave ausente ou incompleta. Veja android/BUILD.md antes de iniciar uma nova assinatura.'
    }

    foreach ($folder in 'gen', 'classes', 'headers', 'dex') {
        [void][IO.Directory]::CreateDirectory("$work\$folder")
    }
    # aapt2 on Windows can misread absolute paths containing accented characters.
    Push-Location -LiteralPath $PSScriptRoot
    try {
        Invoke-BuildTool "$tools\aapt2.exe" @('compile', '--dir', 'res', '-o', "$work\res.zip")
        Invoke-BuildTool "$tools\aapt2.exe" @(
            'link', '-I', $platform, '--manifest', 'AndroidManifest.xml', '--java', "$work\gen",
            '-o', "$work\raw.apk", "$work\res.zip"
        )
    } finally {
        Pop-Location
    }
    $sources = (Get-ChildItem -LiteralPath "$PSScriptRoot\src", "$work\gen" -Recurse -File -Filter '*.java').FullName
    Invoke-BuildTool "$Jdk\bin\javac.exe" (@(
        '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-g:none', '-bootclasspath', $platform,
        '-classpath', "$tools\core-lambda-stubs.jar", '-h', "$work\headers", '-d', "$work\classes"
    ) + $sources)
    if (!(Test-Path -LiteralPath "$work\classes\br\org\cep\robovoice\MainActivity.class")) {
        throw 'A classe de entrada do aplicativo não foi compilada.'
    }
    Invoke-BuildTool "$Jdk\bin\jar.exe" @('cf', "$work\classes.jar", '-C', "$work\classes", '.')
    Invoke-BuildTool $java @(
        '-cp', "$tools\lib\d8.jar", 'com.android.tools.r8.D8', '--release', '--min-api', '23',
        '--lib', $platform, '--output', "$work\dex", "$work\classes.jar"
    )
    $jniMethods = @(Get-ChildItem -LiteralPath "$work\headers" -File -Filter '*.h' |
        Select-String -Pattern 'JNICALL (Java_\w+)' | ForEach-Object { $_.Matches[0].Groups[1].Value })
    if (!$jniMethods.Count) { throw 'Nenhum método JNI declarado pelo Java.' }
    [IO.File]::WriteAllText("$work\exports.map", '{ global: Java_*; local: *; };')
    New-AndroidLibrary 'armeabi-v7a' 'armv7-linux-androideabi' 'armv7a-linux-androideabi23'
    New-AndroidLibrary 'arm64-v8a' 'aarch64-linux-android' 'aarch64-linux-android23'
    New-AndroidLibrary 'x86_64' 'x86_64-linux-android' 'x86_64-linux-android23'

    $zip = [IO.Compression.ZipFile]::Open("$work\raw.apk", 'Update')
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$work\dex\classes.dex", 'classes.dex')
        foreach ($abi in 'armeabi-v7a','arm64-v8a','x86_64') {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$work\$abi.so", "lib/$abi/librobovoice.so")
        }
    } finally {
        $zip.Dispose()
    }
    Invoke-BuildTool "$tools\zipalign.exe" @('-P', '16', '4', "$work\raw.apk", "$work\aligned.apk")
    if ($CheckAndroid) {
        Invoke-BuildTool "$tools\zipalign.exe" @('-c', '-P', '16', '4', "$work\aligned.apk")
        Write-Host 'APK temporário compilado e alinhado sem assinatura.'
        return
    }
    if ($InitializeSigning) {
        $password = ConvertTo-SecureString ([Convert]::ToBase64String(
            [Security.Cryptography.RandomNumberGenerator]::GetBytes(32))) -AsPlainText -Force
        Invoke-SigningTool "$Jdk\bin\keytool.exe" @(
            '-genkeypair', '-alias', 'robovoice', '-storetype', 'PKCS12', '-keystore', "$work\robovoice.p12",
            '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=RoboVoice',
            '-storepass:env', 'RV_STORE_PASS', '-noprompt'
        ) $password
        [void](New-Item -Path $keys -ItemType Directory)
        [IO.File]::WriteAllText($passwordFile, (ConvertFrom-SecureString $password))
        [IO.File]::Move("$work\robovoice.p12", $store)
    } else {
        $password = ConvertTo-SecureString ([IO.File]::ReadAllText($passwordFile))
    }
    try {
        Invoke-SigningTool $java @(
            '-jar', $signer, 'sign', '--ks', $store, '--ks-key-alias', 'robovoice', '--ks-pass', 'env:RV_STORE_PASS',
            '--v4-signing-enabled', 'false', '--out', "$work\signed.apk", "$work\aligned.apk"
        ) $password
    } finally {
        $password.Dispose()
    }
    Invoke-BuildTool $java @('-jar', $signer, 'verify', '--verbose', '--print-certs', "$work\signed.apk")
    Invoke-BuildTool "$tools\zipalign.exe" @('-c', '-P', '16', '4', "$work\signed.apk")
    [IO.File]::Copy("$work\signed.apk", $output, $true)
    Get-FileHash -LiteralPath $output -Algorithm SHA256
}

$work = [IO.Directory]::CreateTempSubdirectory('RoboVoice-').FullName
try {
    # Use the JDK's JNI function table with freestanding types for Android
    # and Win64. Its header includes stdio.h but uses no stdio declarations.
    [IO.File]::WriteAllText("$work\stdio.h", '')
    [IO.File]::WriteAllText("$work\jni_md.h", @'
#define JNIEXPORT __attribute__((visibility("default")))
#define JNIIMPORT
#define JNICALL
using jint = __INT32_TYPE__;
using jlong = __INT64_TYPE__;
using jbyte = signed char;
'@)
    if ($TestNative) { Test-NativeVoice }
    else { New-SignedApk }
} finally {
    $tempRoot = [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath())
    if ([IO.Path]::GetDirectoryName($work) -eq $tempRoot -and [IO.Path]::GetFileName($work) -like 'RoboVoice-*') {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
