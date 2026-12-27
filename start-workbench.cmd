@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where.exe node >nul 2>&1
if errorlevel 1 goto :missing
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=12)?0:1)"
if errorlevel 1 goto :missing
if not exist "node_modules\esbuild\package.json" goto :missing
if not exist "tools\dev-host\node_modules\@deepseek-ai\dsh\lib\bin.js" goto :missing
if not exist "tools\dev-host\node_modules\dsh-better-sidebar\package.json" goto :missing
if /i "%~1"=="--check" goto :checked
echo.
echo    DSH 翻译工作台   /   本地开发版
echo.
echo    [1] 本地工作台  PDF 转 EPUB、短文演示，不调用翻译模型
echo    [2] 真实翻译    调用 DeepSeek，执行任务时可能产生费用
echo    [3] 快速转换    直接选择中文 PDF，在原件旁生成 EPUB
echo    [Q] 退出
echo.
choice /c 123Q /n /m "请选择 1、2、3 或 Q  "
if errorlevel 4 goto :end
if errorlevel 3 goto :pdf
if errorlevel 2 goto :live
if errorlevel 1 goto :demo
goto :end

:pdf
popd
"%~dp0pdf-to-epub.cmd"

:demo
echo.
echo 正在启动本地工作台。浏览器打开后，请在右侧边栏选择“翻译工作台”。
echo 请保留本窗口。按 Ctrl+C 退出。
node "tools\dev-host\start.mjs" --open
goto :done

:live
echo.
if not defined DEEPSEEK_API_KEY echo 当前窗口没有 DEEPSEEK_API_KEY，可打开项目阅读，暂时无法调用模型。
echo 正在启动真实模式。浏览器打开后，请在右侧边栏选择“翻译工作台”。
echo 仅在预览并执行任务后发送所选文本。按 Ctrl+C 退出。
node "tools\dev-host\start.mjs" --live --open
goto :done

:checked
echo Node and local DSH dependencies found.
goto :end

:missing
echo 请先安装 Node.js 24.12 或更新版本，并在 repo 里执行以下命令。
echo npm.cmd ci --ignore-scripts
echo npm.cmd --prefix tools/dev-host ci --ignore-scripts
goto :error

:done
if not errorlevel 1 goto :end
echo 工作台已退出。若已打开另一个实例，请先将其关闭。
:error
if /i not "%~1"=="--check" pause
popd
exit /b 1

:end
popd
exit /b 0
