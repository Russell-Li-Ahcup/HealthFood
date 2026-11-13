@echo off
chcp 65001 >nul
set "SETUP=%~dp0release\HealthFood Setup 0.1.0.exe"
if not exist "%SETUP%" (
  echo 未找到安装包。请先在项目目录运行：npm run desktop:installer
  pause
  exit /b 1
)
start "" "%SETUP%"
