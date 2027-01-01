# 玫瑰松 · 使用说明

在「排版」选择 PDF 或 LaTeX，再选「玫瑰松」与文档类型。展开「模板预览与微调」，勾选「使用模板预设」后挑选版本。点样张可放大。原版也支持取消勾选，再手动微调。

| 文档类型 | 原版 · 暖色 | 原版 · 白底 | 紫色题签 · 暖色 | 紫色题签 · 白底 |
| --- | --- | --- | --- | --- |
| 书籍 | `book/main.tex` | `book/white.tex` | `book/violet-warm.tex` | `book/violet.tex` |
| 文章 | `article/main.tex` | `article/white.tex` | `article/violet-warm.tex` | `article/violet.tex` |

复制所选子目录，保留同级样式文件和上级的 LICENSE、NOTICE。用本书的标题、作者、章节和插图替换示例。书籍目录用双栏，文章目录用单栏，正文均单栏。数译标志只用于数译模板。

## 紫色题签

`violet-warm.tex` 沿用 `violet.tex` 的排版和 `violet-style.tex` 的定义，调整纸底色。将 `violet-sample.tex` 换成自己的章节，保留原书的编号、锚点和引用。标题与题签用粗黑体。正文依次尝试思源宋体、Noto Serif CJK SC、Fandol 宋体。框内文字优先使用方正楷体，其次为霞鹜文楷和 Fandol 楷体。西文用 Latin Modern Roman，公式用 Latin Modern Math。未随模板分发字体文件。

定理、定义、命题、引理、推论、公理、声明、例与习题共用计数器。书籍按章编号，文章按节编号。用 `proof` 排证明，用 `proof[验证]` 排验证。只有平行四边形题签的两条短边倾斜。框线为直角，证明左线可跨页，圆头只在证明起点和终点出现。

在所选目录用 XeLaTeX 编译两次。例如白底紫色题签版用 `xelatex -no-shell-escape -halt-on-error violet.tex`。核对目录跳转、公式与图表编号、页眉、页码和缺字日志，彩色打印前试印一页。
