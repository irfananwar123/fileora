@echo off
cd C:\fileora\web
call npm run build
echo BUILD_EXIT_CODE=%ERRORLEVEL%