@echo off
title Vertice Financeiro - Ambiente Local (API 8002 + Web 5500)
echo Iniciando Backend FastAPI (porta 8002)...
start "Vertice API 8002" /D "%~dp0backend" cmd /k "python -m uvicorn main:app --host 127.0.0.1 --port 8002"

echo Iniciando Frontend Web (porta 5500)...
start "Vertice Web 5500" /D "%~dp0frontend" cmd /k "python -m http.server 5500 --bind 127.0.0.1"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5500"
echo Ambiente iniciado em http://127.0.0.1:5500
