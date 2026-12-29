@echo off
chcp 65001 >nul
title Olho de Horus - Executar Localmente
cd /d "%~dp0"

echo ============================================
echo   Olho de Horus - Inicializador Local
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado neste Windows!
  echo Instale o Node.js LTS em: https://nodejs.org/pt
  echo Ou use diretamente o Olho-de-Horus-Portatil.exe sem precisar instalar nada.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/2] Instalando dependencias (primeira execucao)...
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERRO] Falha ao instalar dependencias.
    pause
    exit /b 1
  )
)

echo [2/2] Abrindo Olho de Horus...
call npm.cmd start
if errorlevel 1 (
  echo [ERRO] O aplicativo encerrou com erro.
  pause
)
