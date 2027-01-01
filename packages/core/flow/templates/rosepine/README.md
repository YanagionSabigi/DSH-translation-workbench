# 玫瑰松 · 使用说明

在「排版」选择 PDF 或 LaTeX，再选「玫瑰松」与文档类型。展开「模板预览与微调」查看样张，选择暖色或白底。

| 文档类型 | 暖色 | 白底 |
| --- | --- | --- |
| 书籍 | `book/main.tex` | `book/white.tex` |
| 文章 | `article/main.tex` | `article/white.tex` |

复制所选子目录，保留同级样式文件和上级的 LICENSE、NOTICE。用本书的标题、作者、章节和插图替换示例。书籍目录用双栏，文章目录用单栏，正文均单栏。数译标志只用于数译模板。

在所选目录执行两次 `xelatex -no-shell-escape -halt-on-error main.tex`。白底版将文件名改为 `white.tex`。核对目录跳转、公式与图表编号、页眉、页码和缺字日志，彩色打印前试印一页。
