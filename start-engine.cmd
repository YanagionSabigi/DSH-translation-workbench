@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "WORKBENCH_PORT=17372"
echo.
echo    DSH 翻译工作台   /   扫描书与排版
echo    本机端口 %WORKBENCH_PORT%
call "start-workbench.cmd" --check
if errorlevel 1 goto :error
if not exist "node_modules\mathjax-full\LICENSE" goto :missing
if not exist "node_modules\@noble\hashes\sha2.js" goto :missing
if /i "%~1"=="--check" goto :check
if /i "%~1"=="--windows-user" goto :user
echo.
echo 选择右侧边栏的“翻译工作台”，在“已加载工具”中设置本机 MinerU 地址。
echo 转换原文 EPUB 不需要翻译模型。填写服务地址不会自动连接。
echo 请保留本窗口，退出可按 Ctrl+C。
if /i "%~1"=="--live" goto :live
node "tools\dev-host\start.mjs" --open
goto :done
:live
echo 已选择真实翻译模式。只有执行翻译任务才会向模型发送所选内容，可能产生费用。
node "tools\dev-host\start.mjs" --live --open
goto :done
:user
node "tools\dev-host\environment.mjs" --windows-user
goto :done
:check
node "tools\dev-host\environment.mjs" --check
:done
if errorlevel 1 goto :error
popd
exit /b 0
:missing
echo 排版依赖未安装，请在本目录执行 npm.cmd ci --ignore-scripts
:error
if /i not "%~1"=="--check" pause
popd
exit /b 1
