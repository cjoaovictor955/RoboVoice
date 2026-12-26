@echo off
setlocal
cd /d "%~dp0"

where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado. Instale o Node.js 20 ou mais recente.
  echo https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Instalando as dependencias do RoboVoice Studio...
  call npm.cmd install
  if errorlevel 1 (
    echo Nao foi possivel instalar as dependencias.
    pause
    exit /b 1
  )
)

echo Preparando sempre a versao mais recente do RoboVoice Studio...
call npm.cmd run build
if errorlevel 1 (
  echo.
  echo Nao foi possivel compilar a versao atual.
  pause
  exit /b 1
)

echo Iniciando o servidor local...
echo O navegador sera aberto automaticamente quando o RoboVoice estiver pronto.
call npm.cmd run start:fast

if errorlevel 1 (
  echo.
  echo O servidor foi encerrado com erro.
  pause
)

endlocal
