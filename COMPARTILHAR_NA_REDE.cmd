@echo off
setlocal
cd /d "%~dp0"

where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado neste computador.
  echo Instale a versao 20 ou mais recente em https://nodejs.org/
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

echo Preparando o modo de apresentacao para tablets...
echo O computador e o tablet devem estar conectados ao mesmo Wi-Fi.
call npm.cmd run share

if errorlevel 1 (
  echo.
  echo O compartilhamento foi encerrado com erro.
  pause
)

endlocal
