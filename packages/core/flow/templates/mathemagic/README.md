# Mathemagic · 使用说明

在「排版」选择 PDF 或 LaTeX，再选「Mathemagic」与文档类型。书籍目录分双栏，文章目录为单栏，正文均为单栏。Mathemagic 默认使用半角标点，明确选过标点模式的项目沿用所选模式。仅调整普通文本的标点，保留公式、TeX 命令和引用键。

| 文档类型 | 白底 | 暖色 |
| --- | --- | --- |
| 书籍 | `book/main.tex` | `book/warm.tex` |
| 文章 | `article/main.tex` | `article/warm.tex` |

复制所选子目录，保留同级的四个 TeX 文件和上级的 LICENSE、NOTICE。修改 `main.tex` 中的书名或篇名、署名和日期，用自己的正文替换 `sample.tex`。暖色入口 `warm.tex` 与白底入口共用正文和 `style.tex`。

## 数学环境

紫色平行四边形题签嵌入细框上沿。环境名、编号和可选题名同排，长题名在签内换行。例题用浅底和右下短线标记。定理、定义、命题、引理、推论、公理、声明、例和习题共用计数器，书籍按章编号，文章按节编号。证明和验证共用可跨页的左侧竖线。

```tex
\begin{theorem}[平方的非负性]\label{thm:square}
    对每个实数 \(x\), 都有 \(x^2\geqslant 0\).
\end{theorem}
\begin{proof}
    因为 \(x^2=|x|^2\), 结论成立.
\end{proof}
\begin{proof}[验证]
    在定理~\ref{thm:square} 中取 \(x=-2\), 得到 \(4\geqslant 0\).
\end{proof}
```

正文依次尝试思源宋体、Noto Serif CJK SC 和 Fandol 宋体。框内正文依次尝试方正楷体、霞鹜文楷和 Fandol 楷体。标题与题签用粗黑体，西文用 Latin Modern Roman，公式用 Latin Modern Math。模板不附字体文件。

在所选目录执行两次 `xelatex -no-shell-escape -halt-on-error main.tex`。暖色版将文件名改为 `warm.tex`。核对交叉引用、页码、公式、题签换行和缺字日志，彩色打印前试印一页。
