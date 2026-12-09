@echo off
setlocal
title Metis-HPT Hausplaner
cd /d "%~dp0"

if "%PORT%"=="" set "PORT=8585"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js wurde nicht gefunden.
  echo  Bitte Node.js 26 oder neuer installieren und dieses Fenster neu oeffnen.
  echo  Wenn Node.js schon installiert ist, fehlt der Ordner im PATH.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo  Pakete werden installiert, das dauert einen Moment ...
  call npm.cmd install
  if errorlevel 1 (
    echo.
    echo  Die Installation der Pakete ist fehlgeschlagen. Meldung siehe oben.
    echo.
    pause
    exit /b 1
  )
)

if exist "vite.config.ts" (
  echo  Oberflaeche wird gebaut ...
  call npm.cmd run build
  if errorlevel 1 (
    echo.
    echo  Der Build der Oberflaeche ist fehlgeschlagen. Meldung siehe oben.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo  Metis-HPT startet auf http://localhost:%PORT%
echo  Zum Beenden dieses Fenster schliessen oder Strg+C druecken.
echo.

rem Browser kurz nach dem Serverstart oeffnen (abschalten mit: set METIS_KEIN_BROWSER=1)
if not "%METIS_KEIN_BROWSER%"=="1" start "" /b cmd /c "timeout /t 3 /nobreak >nul & start "" http://localhost:%PORT%"

node server/src/index.ts
if errorlevel 1 (
  echo.
  echo  Der Server wurde mit einem Fehler beendet. Meldung siehe oben.
  echo  Haeufige Ursache: Port %PORT% ist schon belegt, weil die App bereits laeuft.
  echo.
  pause
  exit /b 1
)
endlocal
