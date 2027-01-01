# 内置模板的预设样页

样页取自仓库自带的公开示例。预设图片保留完整页面，供选择模板时对照。更改书名、字号或行距后，需要另行试排才能看到实际分页。

从仓库根目录运行。需要 [开发依赖与排版组件](../../docs/INSTALL.md)、Playwright Chromium 和 [Python 排版依赖](../../workers/requirements.txt)。本批使用 TeX Live 2026、PyMuPDF 1.28.2、Pillow 12.3.0、Playwright 1.58.2 和 Chromium 145。中文字体及引擎版本会影响字形和换行，Mathemagic 样页使用 TeX Live 的 Fandol 字体。

```sh
python -E -P -B -X utf8 tools/template-previews/render.py
```

脚本先按 [资源清单](../../packages/core/flow/template-files.json) 核对输入，再在新的临时工程中运行 [模板检查](../../tests/export/prompt_templates.py) 的两轮 XeLaTeX 编译，关闭外部命令执行。浏览器离线渲染 XHTML，只提供本章和样式表。默认把 PDF、日志、浏览器截图和宽 850 像素的 WebP 保留在 `.local/template-previews/` 下本次运行的独立目录。可用 `--evidence-dir` 指定其他输出父目录。

| `--group` | 样页内容 | PDF 物理页或 EPUB 章节 |
| --- | --- | --- |
| `rosepine` | 玫瑰松默认暖色，白底使用 `white.tex` | 书籍第 5、9 页，文章第 3、4 页 |
| `mathemagic` | Mathemagic 紫色题签默认白底，暖色使用 `warm.tex` | 书籍第 3 页，文章第 2 页 |
| `mathtranslations` | 数译书籍与文章 | 书籍第 5、6 页，文章第 3、4 页 |
| `classic` | 中文书稿、文学随笔和学术读本 | 各取第 2 页《海潮之前》 |
| `epub` | 标准 EPUB 和三款经典样式 | 四款样式各取《海潮之前》，使用同一阅读窗口。标准 EPUB 另附完整参考书 |

默认生成全部 23 张图。生成前先确认来源和许可。核对文字、图表、编号、页脚和框线后，带 `--write` 重跑选定组即可更新 [模板样页](../../packages/core/flow/templates/preview/)。同一模板的第二张样页文件名以 `.2.webp` 结尾。检查差异，按最终文件的原始字节同步资源清单中 `preview` 的 SHA-256，并运行 `npm run test:templates`。
