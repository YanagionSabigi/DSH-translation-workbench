# 玫瑰松 · 使用说明

在「排版」选 PDF 或 LaTeX，选择「玫瑰松·暖色」或「玫瑰松·白底」，再选书籍或文章。复制所选子目录，保留同级样式文件与上级许可、来源说明。用本书的标题、作者、章节和插图替换示例。

| 文档类型 | 玫瑰松·暖色 | 玫瑰松·白底 |
| --- | --- | --- |
| 书籍 | `book/main.tex` | `book/white.tex` |
| 文章 | `article/main.tex` | `article/white.tex` |

在所选目录执行两次 `xelatex -no-shell-escape -halt-on-error main.tex`。白底版将文件名改为 `white.tex`。核对目录、页眉、页码和交叉引用，彩色打印前试印一页。数译标志只用于数译模板。
