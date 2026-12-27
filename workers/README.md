# PDF 原文出版接口

`pdf_epub.py` 是文件入口，`pipeline.convert` 是可嵌入的 Python 接口。插件和快捷转换共用这里的实现。整书工作台使用 `--extract-only`，只冻结 `book.json` 和证据，原始提取阶段不生成 EPUB。独立 CLI 默认继续打包 EPUB。用户使用方法和安装命令见[首页](../README.md)。

## 试排与识别解耦

此分支在既有转换接口之外增加了 [试排服务](../packages/core/studio.ts)。完成的作业记下结构化书稿的 SHA-256。试排通过作业 ID 复用 `book.json`、`raw.json` 和受校验的插图，新建独立输出目录。失效或被改动的源文件会阻止生成。用户粘贴的文字另存原件。试排不调用 OCR，也不向翻译模型发送正文。

`studio.py` 由宿主调度，接收固定目录下已校验的任务。`export/design.py` 处理像素尺寸、裁切和 EPUB 样式，`export/plate.py` 与 `export/typeset.py` 生成转义后的 XeLaTeX，`export/press.py` 打包和检查输出。只接收声明式参数，程序不执行正文或 JSON 提供的 TeX 片段。依赖及操作见[安装说明](../docs/INSTALL.md)。

## 文件和事件

在仓库根目录使用 Python 3.11 或更新版本。下面假定源文件为 `样书.pdf`。

```powershell
python -E -P -B -X utf8 workers/pdf_epub.py "样书.pdf" --inspect --json
python -E -P -B -X utf8 workers/pdf_epub.py "样书.pdf" --title "江南札记" --author "林溪" --pages "1-3,6" --mode auto --output "江南札记.epub"
```

默认导出同目录同名 EPUB，在旁边保留 `.epub.work`。目标及作业目录必须是新位置。指定 `--desktop` 会自动避开重名，省略输入时打开文件选择器。页码从第 1 个物理页起算，不按书上印的页码计。范围取并集，按原书顺序排列。文字页、需识别页、空白页分别处理。纯空白选区、加密输入、缺页或结构校验失败不会签出文件。

| 参数 | 行为 |
| --- | --- |
| `--mode auto` | 优先使用可用的文字层，扫描、轮廓字和明显损坏的文字层转交本机识别器 |
| `--mode text` | 禁用 OCR，遇到需要识别的页会说明原因 |
| `--mode ocr` | 全部非空页送给所选本机引擎，适合原件隐藏文字层质量很差时使用 |
| `--engine mineru`、`--engine windows-zh` | 选择已配置且可发现的实现，默认采用配置列表中首个可发现的非 API 实现 |
| `--engine paddleocr`、`--engine tesseract` | 使用本机模型或本机语言包，按行返回文字和原始 PDF 坐标。表格和分栏应对照原图核对 |
| `--engine mineru-api --api-port 8000` | 显式选用预先配置的本机 Tasks v1，参数端口必须与下文环境变量一致 |
| `--keep-empty-scans` | 仅限显式选择的 MinerU，将有完整索引且明确为空块列表的页保留为原图，在 `preservedPages` 报告物理页号。默认停在该页，缺页与全空结果始终拦截 |
| `--reuse-work PATH` | 指定之前的工作目录，校验后复用相同 MinerU 批次。工作台从已有记录推导该路径 |
| `--json` | 标准输出发送逐行 JSON，进度为 progress，末条为 ready、done 或 error。失败进程返回非零状态 |
| `--cancel-file PATH` | 本机服务使用的取消标记。服务一旦取消就拒发迟到的结果 |

## 本机按行识别

在工作台可从主页 **设置与接口** 选择扫描到的本机安装及本地资源。单独使用 Python 入口时，需为当前进程准备下表中的一组变量。只接受已登记的本地程序与识别配置，不下载模型。

| 引擎 | 程序和本地资源 |
| --- | --- |
| PaddleOCR | `DSH_TRANSLATION_PADDLEOCR_EXE` 指向已安装 PaddleOCR 3.x 的环境中的可执行文件。相邻的 Python 运行隔离脚本。`DSH_TRANSLATION_PADDLEOCR_MODELS` 指向本地模型对所在目录（通常为 `official_models`），`DSH_TRANSLATION_PADDLEOCR_MODEL` 取配对前缀，例如 `PP-OCRv6_medium`，需同时有 `_det` 与 `_rec` 两个子目录。 |
| Tesseract | `DSH_TRANSLATION_TESSERACT_EXE` 指向本机程序，`DSH_TRANSLATION_TESSDATA` 指向语言包文件所在目录。`DSH_TRANSLATION_TESSERACT_LANG` 可选 `eng`、`chi_sim`、`chi_tra`、`chi_sim+eng` 或 `chi_tra+eng`，需具备对应的 `.traineddata`。 |

`--inspect` 只检查可用配置。选中识别器并开始处理后，按物理页渲染，每批至多八页。每页保存原始文字行数据，PaddleOCR 保存文字、多边形和置信度，Tesseract 保存 TSV。工作台将坐标还原为未旋转的 PDF 点坐标。缺页、空结果、异常坐标或取消不会发布完成稿。按需运行 `node tests/export/line-ocr-smoke.mjs`，或构建后追加 `--bundle`，用合成页面验证已安装的两个引擎。

## 使用独立服务

先按[测试指南](../docs/ENGINE-01.md)准备免密本机 HTTP 服务。在 PowerShell 中设置当前窗口的基址，端口以自己的服务为准。下面第二条命令只预检，最后一条才执行识别。独立 Python 入口读取当前进程变量和出版配置。工作台数据目录下的 `tool-environment.json` 由宿主读取并注入子进程。

```powershell
$env:DSH_TRANSLATION_MINERU_API_URL = 'http://127.0.0.1:8000'
python -E -P -B -X utf8 workers/pdf_epub.py "样书.pdf" --inspect --json
python -E -P -B -X utf8 workers/pdf_epub.py "样书.pdf" --pages 3-5 --mode ocr --engine mineru-api --api-port 8000 --output "样书试读.epub"
```

`ocr/batches.py` 按原顺序分出每批最多 8 页，制成不带原文层的可视页副本。CLI 和 API 各自接收同一份批次约定。`ocr/local_tasks.py` 按 Tasks v1 创建任务、核对快照、上传单文件、轮询和获取默认结果 ZIP。限定本机、固定路径、身份、长度和返回大小，不跟随重定向。取消尽力通知服务，错误不改换服务或自动重复创建。`ocr/middle.py` 核验并映射 `docvortex.middle` 2.0。每批在 `batch.json`、`selected.pdf`、`result.zip` 和 `receipt.json` 中保存索引、输入、交付和校验。新任务以不同目录保存副本，只有原件、引擎、端口、模式、批次页号和摘要均匹配才复用。端口不代表模型身份，换模型请主动关闭复用。

`export/math_assets.py` 使用随插件打包的 `math.cjs` 或开发树 `packages/math/worker.ts`，需要 Node 24 和打包的依赖。EPUB 把常见行内和独立公式转为带基线、尺寸和替代文字的本地图形。PDF 和源码包在 `export/math_tex.py` 对命令、环境、括号层次和符号做白名单检查，再使用原生数学模式。矩阵等环境内的普通换行可以附加非负行距，例如 `\\[2pt]`。只接受至多两位整数和两位小数，最大 12pt、1em 或 2ex。不接受带星号的换行、自定义宏和任意长度表达式。只有扫描图片时须核对原图，可以补录独立数学式。见[试用指南](../docs/FLOW-01.md)。原文和原 OCR 仍保留。

## 引擎边界

- `document.py` 定义 Recognizer、Page、Block。`pipeline.py` 只处理页码、覆盖、原件哈希和阶段。`native.py` 读取原生文字层。`export/writer.py` 仅消费规范化的页，把文字、表格、图框、页码和问题映射到内置技能。转换选项仅含已登记的识别器和确认端口。工具设置另有专门的本机地址校验，客户端不能传入命令、模型或作业目录。
- 增加引擎时，在 `ocr/` 下实现 `recognize(pdf, pages, work) -> list[Page]`，在 `ocr/registry.py` 添加本机工厂与显示名，再把新代码列入 `tools/dev-host/build.mjs` 的分发清单。配置 ID 对应代码中登记的工厂，不能动态导入任意路径。普通本机识别器不需要修改 EPUB 排版。需要额外配置或传输方式时，另行定义和审核权限边界。替身示例见 [test_ocr.py](../tests/export/test_ocr.py)。
- pdf 是未修改的原件路径，pages 是该次要求的原始页号。适配器只处理指定页，单独存放原始回传、页码映射与诊断。每个请求页返回且只返回一个非空 Page。box 使用未旋转 PDF 左上角点坐标。文字为 Unicode，表格仅支持纯文本及带 `text`、`rowspan`、`colspan`、`header` 的单元格。不要把任意 HTML、脚本和资源地址传到出版器。
- `ocr/mineru.py` 仅在实际使用时加载。先检查有效配置、本地模型、禁用服务端和辅助语言模型，再以 CPU Basic 分批处理可见页面的图像副本。精确适配 MinerU 4.4.2、DocVortex 0.8.4 的本地安装，读取 `docvortex.middle` 2.0 交付。`ocr/windows.py` 和随附的 PowerShell 脚本使用系统的简中行识别。某一引擎失败时不会自动改用另一引擎或在线服务。配置可发现仅说明找到了运行文件，版本、语言包和模型仍要在实际执行时检查。
- `export/skill/` 有自有模块的改动说明。构建包使用自己的模块，不查找用户技能目录。OCR 页以及检测到大幅底图或复杂绘图的文字页附有对照图，文字仍按章回流。宽表或长路径可能改为逐行字段，原始网格保存在 `raw.json`。输出始终是自动草稿。

## 作业与证据

`publication.v1` 是独立的本机所有者接口，见 [TypeScript 定义](../packages/contracts/publication.ts)和 [JSON Schema](../packages/contracts/publication.schema.json)。请求示例为 `{"type":"publication.v1","command":"list"}`。上传时浏览器按原始字节分块，服务先核对来源与长度，提取后再次核对。提取稿下载请求被拒绝。出版通过 `studio.v1` 另行生成，前端在下载后核验 SHA-256。宿主意外退出后进行中的任务标为中断。原件完整时可用「重新选页」创建独立作业。

每项任务的原件保存在 `input.pdf`，成品为 `book.epub`。作业状态由服务维护在 `publication.sqlite`。旁边的 `book.epub.work/` 包含以下取证材料。

- `input.json` 保存原件指纹、选页和提取途径。原生提取在 `native-*.json`，识别输入、原始结果、映射和日志在各 `ocr-*/`。
- `raw.json` 按物理页保存独立 ID、文字、图表、框和问题。排版前的 `book.json` 关联这些块，另保留出图和核对页。
- `conversion-report.json` 是打包器自己的结构检查，`summary.json` 为结果摘要。外部 EPUBCheck、阅读器实测和人工校对是另外的环节。不能仅凭程序运行成功就宣称校对无误。

源文件、原页图和中间记录可能含敏感内容，受本机目录和同步软件的设置影响。请按原件的保密要求存放。
