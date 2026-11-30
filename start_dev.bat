@echo off
setlocal
cd /d "%~dp0"

echo Starting CS2 TactiQ FastAPI backend on http://127.0.0.1:8000 ...
start "CS2 TactiQ Backend" cmd /k "py -m uvicorn backend.main:app --reload --port 8000"

timeout /t 2 /nobreak >nul

echo Starting React + Vite frontend on http://localhost:5173 ...
start "CS2 TactiQ Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 2 /nobreak >nul
start "" "http://localhost:5173"

echo Both servers launched. Close those two terminal windows to stop them.
endlocal
