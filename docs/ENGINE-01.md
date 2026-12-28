# 识别器与出版工具

从主页打开 **设置与接口**，选择现有工具，检查语言包和识别模型。**仅本次使用** 影响当前进程，**保存到工作台** 则保存到[插件的数据目录](INSTALL.md#数据与卸载)。检测不会安装、下载或调用 OCR。

1. 从「翻译」或「排版」导入 PDF。先挑有代表性的几页，按文件物理页计，封面为第 1 页。
2. **仅适用文本层** 只读可提取的文字，无需识别器。混合 PDF 可用 **自动识别**，仅识别缺少文字的页。**全部 OCR** 会将所选非空页交给本次指定的工具。PaddleOCR 和 Tesseract 需使用已安装的模型或语言包。Windows OCR 依赖系统组件。
3. 如要使用本机 MinerU API，先按该安装版本的说明手动启动服务。确认是兼容的免密 Tasks v1 接口。在主页 **设置与接口** 展开 **本地部署 MinerU**，填入带端口的 HTTP 回环基址，可带 `/v1`，不含查询、密钥或任务路径。确认端口后再选用该服务。服务端的模型和硬件配置由使用者管理。
4. 打开「先在本机提取文字或 OCR」，检查选页和工具，再启动提取。生成任务草稿本身不会启动提取。切换工具后须重新确认。取消后请核对服务端是否仍在运行。
5. 从「规格检查」选择重新扫描，指定问题页和工具，结果另存。重扫稿仅包含所选页。核对原图、页序、表格和注释，勿直接覆盖人工修改。

详细用法见[整书指南](FLOW-01.md)和[命令行转换接口](../workers/README.md)。

## 工具变量

工作台自动为转换进程生成这些变量。默认不写操作系统。已有插件变量优先，其后是保存的路径和可验证的安装线索。无效的显式配置会提示检查。旧安装根目录只在发现阶段作为兼容线索，不会新建旧插件的变量。

| 变量 | 用途 |
| --- | --- |
| `DSH_TRANSLATION_MINERU_ROOT` | 带有 `.venv/Scripts` 和 `models` 的 MinerU 根目录 |
| `DSH_TRANSLATION_MINERU_API_URL` | 手动指定或已配置的免密本机 HTTP 基址 |
| `DSH_TRANSLATION_TEXLIVE_BIN` | 含 XeLaTeX 的二进制目录 |
| `DSH_TRANSLATION_PDF_PYTHON` | PDF 工作进程的 Python 解释器，需要 PyMuPDF，封面需要 Pillow |
| `DSH_TRANSLATION_PADDLEOCR_EXE` | PaddleOCR 本机程序，同目录需有配套 Python |
| `DSH_TRANSLATION_PADDLEOCR_MODELS`、`DSH_TRANSLATION_PADDLEOCR_MODEL` | 模型对所在的父目录和已选模型名称 |
| `DSH_TRANSLATION_TESSERACT_EXE` | Tesseract 本机程序 |
| `DSH_TRANSLATION_TESSDATA`、`DSH_TRANSLATION_TESSERACT_LANG` | 已安装的语言包目录与识别语言组合 |
