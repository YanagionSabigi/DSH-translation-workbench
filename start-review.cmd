@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "WORKBENCH_PORT=17370"
echo.
echo    DSH 翻译工作台   /   提示词与审校试用版
echo    本机端口 %WORKBENCH_PORT%
echo.
call "start-workbench.cmd" --check
if errorlevel 1 goto :error
if /i "%~1"=="--check" goto :end
echo.
echo 在 DSH 右侧边栏选择“翻译工作台”。首次引导可点“跳过”。
echo 选择“打开审校样例”，可用“宽屏阅读”查看原文与修改前后差异。
echo 请保留这个窗口，按 Ctrl+C 退出。
if /i "%~1"=="--live" goto :live
echo.
echo 本地演示使用合成样例，不调用翻译模型。
node "tools\dev-host\start.mjs" --open
goto :done

:live
echo.
echo 真实模式使用单独的项目目录。执行任务将向 DeepSeek 发送所选文本并可能产生费用。
if not defined DEEPSEEK_API_KEY echo 当前窗口未配置 DEEPSEEK_API_KEY，仅可预览。
node "tools\dev-host\start.mjs" --live --open
:done
if not errorlevel 1 goto :end
echo 启动失败。请检查试用版是否已在运行。
:error
if /i not "%~1"=="--check" pause
popd
exit /b 1

:end
popd
exit /b 0
