@echo off
title S.A.D.D.Y. System - Edicion Computadora Python
cd /d "%~dp0"
echo ======================================================
echo   S.A.D.D.Y. ADVANCED SYSTEM - COMPUTADORA (PYTHON)
echo ======================================================
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Python no encontrado. Descargalo de https://www.python.org/downloads/
  echo Marca la casilla "Add Python to PATH" al instalar.
  pause
  exit /b 1
)
if not exist ".venv" (
  echo Creando entorno virtual .venv...
  python -m venv .venv
)
call ".venv\Scripts\activate.bat"
echo Verificando e instalando librerias necesarias...
pip install --upgrade pip >nul 2>nul
pip install -r requirements.txt
echo Iniciando S.A.D.D.Y. Desktop HUD...
python main.py
pause
