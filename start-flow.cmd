@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "WORKBENCH_PORT=17376"
title DSH Translation Workbench - 17376
call "start-workbench.cmd" --check
if errorlevel 1 goto :error
if not exist "node_modules\mathjax-full\LICENSE" goto :missing
if not exist "node_modules\@noble\hashes\sha2.js" goto :missing
if /i "%~1"=="--check" goto :check
if /i "%~1"=="--windows-user" goto :user
if /i "%~1"=="--demo" goto :demo
node --disable-warning=ExperimentalWarning "tools\dev-host\start.mjs" --live --open
goto :done
:demo
node --disable-warning=ExperimentalWarning "tools\dev-host\start.mjs" --open
goto :done
:user
node "tools\dev-host\environment.mjs" --windows-user
goto :done
:check
if defined DEEPSEEK_API_KEY (echo DeepSeek API configuration detected.) else (echo No API environment variable. Check the signed-in DSH account or provider settings.)
if defined WEREAD_API_KEY (echo WeRead credential detected. No request made.) else (echo WeRead credential not detected.)
node "tools\dev-host\environment.mjs" --check
:done
if errorlevel 1 goto :error
popd
exit /b 0
:missing
echo Missing packages. Run npm.cmd ci --ignore-scripts in the worktree.
:error
if /i not "%~1"=="--check" pause
popd
exit /b 1
