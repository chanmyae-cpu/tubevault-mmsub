@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ========================================================
echo   TubeVault MMSub - YouTube Downloader & Myanmar Subs
echo ========================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python 3.12+ was not found on PATH.
    echo Please install Python from https://www.python.org/downloads/ and check "Add Python to PATH".
    pause
    exit /b 1
)

python -c "import fastapi, uvicorn, yt_dlp" >nul 2>nul
if errorlevel 1 (
    echo [INFO] Installing backend Python dependencies...
    python -m pip install -r backend\requirements.txt
    if errorlevel 1 (
        echo [ERROR] Failed to install Python dependencies from backend\requirements.txt.
        pause
        exit /b 1
    )
)

if not exist "frontend\dist\index.html" (
    echo [INFO] frontend\dist not found. Building frontend bundle...
    where npm >nul 2>nul
    if errorlevel 1 (
        echo [ERROR] Node.js / npm was not found on PATH.
        echo Please install Node.js 20+ from https://nodejs.org/ to build the web UI.
        pause
        exit /b 1
    )
    pushd frontend
    if not exist "node_modules" (
        if exist "package-lock.json" (
            call npm ci
        ) else (
            call npm install
        )
        if errorlevel 1 (
            popd
            echo [ERROR] npm install failed.
            pause
            exit /b 1
        )
    )
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend build failed.
        pause
        exit /b 1
    )
    popd
)

if "%HOST%"=="" set "HOST=127.0.0.1"
if "%PORT%"=="" set "PORT=8000"

set "APP_URL=http://%HOST%:%PORT%"
echo [INFO] Starting TubeVault MMSub at %APP_URL%
echo [INFO] Press Ctrl+C in this window to stop the server.
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start %APP_URL%"

python run.py
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [ERROR] Server exited with code %EXIT_CODE%.
    pause
)

exit /b %EXIT_CODE%
