@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
if /i "%~1"=="--check" goto :check
echo.
echo   PDF 转 EPUB   /   原文重排 · 本机处理
echo   输出到 PDF 所在文件夹。重名时自动编号，保留原件和中间记录。
echo.
if "%~1"=="" goto :pick
python -E -P -B -X utf8 "workers\pdf_epub.py" --desktop "%~f1"
goto :finish
:pick
python -E -P -B -X utf8 "workers\pdf_epub.py" --desktop
:finish
set "rc=%errorlevel%"
if not "%rc%"=="0" echo 未完成。可在翻译工作台选择其他识别器或指定页码范围。
if /i not "%~2"=="--batch" pause
popd
exit /b %rc%
:check
python -E -P -B -X utf8 -c "import sys, tkinter, pymupdf; print('Python', sys.version.split()[0], 'PyMuPDF', pymupdf.VersionBind); sys.exit(sys.version_info[:2] < (3,11))"
set "rc=%errorlevel%"
popd
exit /b %rc%
