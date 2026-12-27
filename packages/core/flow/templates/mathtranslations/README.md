# 数译 · 书籍与文章使用说明

工作台沿用原有的 ctexbook 书籍示例和 ctexart 文章示例，加入数译授权的矢量标志。两套示例可以独立编译。已有数译项目请保留项目自己的类文件、术语索引、文献和构建流程。

## 选择和复制

- 在「排版」中选择 PDF 或 LaTeX，模板选「数译」。
- 书籍使用 `book/main.tex`，标志在题名页左下角。若有自选封面，题名页放在封面后。
- 文章使用 `article/main.tex`，标志在首页题头右侧，正文可从首页开始。
- 整个复制所选目录到新工程。保留 `main.tex` 和同目录的 `logo.pdf`，随工程附送本说明、LICENSE 与 NOTICE.md。不要用预览截图替代矢量原件。

## 换成本书内容

1. 在导言区填写 `BookTitleCN`、`BookTitleEN`、`OriginalAuthor`、`OriginalEdition`、`OriginalPublisher`、`OriginalYear`、`Translator`、`ModelUsed` 和 `TranslationDate`。缺少的资料先标为待核实。发布前核对书名、作者、译者、所用模型和日期。
2. 替换示例序言、章节、图片、参考文献与附录。保留原作中的定理层级、公式编号、引用和注释。长标题可调整字号或分行，核对标志和署名没有被遮挡。
3. 在复制出的、含 `main.tex` 的目录运行以下命令。需要含 ctex、Fandol、tikz-cd、mhchem 和 tcolorbox 等组件的 TeX 环境。

```text
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
```

4. 检查最后一轮日志和 `main.pdf`。逐一核对标志、书目、目录、编号、交叉引用和字体。若稿件另有索引或文献工具，按项目原有流程补齐。投稿前按当前平台要求核对术语索引和完整工程。

[数译制作指南](https://mathtranslations.org/guide/) · [技能与模板说明](https://github.com/libinyam/mathtranslations-skill) · [标志授权说明](https://github.com/libinyam/mathtranslations-skill/blob/main/NOTICE.md)
