@echo off
chcp 65001 >nul
title Olho de Horus - Testes Automatizados
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org/pt
  pause
  exit /b 1
)

echo Rodando suite de testes do Olho de Horus...
echo.
call npm.cmd test
echo.
pause
