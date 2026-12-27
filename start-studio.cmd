@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "WORKBENCH_PORT=17368"
echo.
echo    翻译工作台   /   规则与排版试用版
echo    本地演示模式，不调用翻译模型。端口 %WORKBENCH_PORT%。
echo.
call "start-workbench.cmd" --check
if errorlevel 1 goto :error
call "pdf-to-epub.cmd" --check
if errorlevel 1 goto :error
python -E -P -B -X utf8 -c "import PIL; from PIL import ImageOps; print('Pillow', PIL.__version__)"
if errorlevel 1 goto :error
where.exe xelatex >nul 2>&1
if errorlevel 1 goto :noengine
echo XeLaTeX OK
goto :ready

:noengine
echo 未找到 XeLaTeX。本机可先导出 EPUB 或 TeX 源码包。
:ready
if /i "%~1"=="--check" goto :end
echo.
echo 浏览器打开后，在右侧边栏打开“翻译工作台”，选择“规则与排版”。
echo 首次打开侧栏如有引导，可点“跳过”。在“宽屏排版”里看左右对照。
echo 请保留此窗口，按 Ctrl+C 退出。
node "tools\dev-host\start.mjs" --open
if not errorlevel 1 goto :end
echo 启动失败，请检查试用版是否已在运行。
:error
if /i not "%~1"=="--check" pause
popd
exit /b 1

:end
popd
exit /b 0
