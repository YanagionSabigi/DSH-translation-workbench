# 许可、依赖与来源

© 2026 YanagionSabigi。工作台本版整体采用 [GNU AGPL-3.0-only](https://www.gnu.org/licenses/agpl-3.0.html)，不提供担保。根目录 `LICENSE` 为完整条款。早期 MIT 代码的声明保留在 `LICENSE-MIT.txt`。下列独立作品保留原作者和许可。

[本版完整源码、锁文件和构建脚本](https://github.com/YanagionSabigi/DSH-translation-workbench/tree/v0.3.6)与[发行包](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/tag/v0.3.6)对应。分发时请保留相应许可与署名，提供对应源码。修改后通过网络提供交互服务时，请依 AGPL 第 13 条向远程用户提供修改版的对应源码。工作台不会替书稿、用户插图、字体或外部模型授予许可。

## 选择 AGPL 的依据

工作台改编了 AGPL 许可的翻译规则，PDF 处理代码直接导入 [PyMuPDF](https://github.com/pymupdf/PyMuPDF)。项目使用其开源许可路径，另有[商业许可方案](https://pymupdf.readthedocs.io/en/latest/about.html#license-and-copyright)。`pdf-to-epub` 为 YanagionSabigi 自行开发的模块，其工作台版本按本项目许可发布。

## 随源码和插件分发的材料

| 来源 | 许可及范围 | 本项目的使用和改动 |
| --- | --- | --- |
| [YanagionSabigi/ainiee-translate-skill](https://github.com/YanagionSabigi/ainiee-translate-skill/tree/f23beb9996b88ad8eeba80b8b8c3ecbc169eeffb) | [AGPL-3.0-only](https://github.com/YanagionSabigi/ainiee-translate-skill/blob/f23beb9996b88ad8eeba80b8b8c3ecbc169eeffb/LICENSE) | 翻译与人名规则按工作台字段改编，沿用原创 EPUB 示例与部分排版参考。相关记录见 `packages/core/flow/skill/ORIGIN.md` 和 `packages/core/flow/templates/ORIGIN.md`。未打包该工具的执行程序或其 AiNiee 读写模块 |
| [Yalyenea/rosepine-latex](https://github.com/Yalyenea/rosepine-latex/tree/c717041d54b5eb5f5f153b97a3a606c147e37402) | MIT，© 2026 yfff | 玫瑰松书籍及文章示例，调整字体、页眉、白底和阅读版式。保留 `rosepine/LICENSE` 与 `rosepine/NOTICE` |
| [MathTranslations](https://mathtranslations.org/guide/) 与 [libinyam/mathtranslations-skill](https://github.com/libinyam/mathtranslations-skill) | MIT，© 2026 MathTranslations and mathtranslations-skill contributors，参见[模板及标志授权](https://github.com/libinyam/mathtranslations-skill/blob/main/NOTICE.md) | 数译书籍及文章示例、授权标志与预览缩略图。保留 `mathtranslations/LICENSE` 与 `mathtranslations/NOTICE.md`。工作台的项目图标来自自身「翻译」入口 |
| [OpenAI](https://commons.wikimedia.org/wiki/File:OpenAI_wordmark_2017.svg)、[Anthropic](https://commons.wikimedia.org/wiki/File:Anthropic_logo.svg)、[Google Gemini](https://commons.wikimedia.org/wiki/File:Google_Gemini_icon_2025.svg)、[Qwen](https://commons.wikimedia.org/wiki/File:Qwen_Logo.svg) | 前三项按各文件页以公有领域文字/简单图形标志分发。Qwen 为 Alibaba Cloud 官方来源，[Apache-2.0](https://github.com/QwenLM/Qwen/blob/main/LICENSE)。商标仍归各所有者 | `aiLogos` 按核验 URL 原始字节附四个静态 SVG，仅用于用户明确选择相应公司且填写型号的角色。逐文件来源、SHA-256 与完整 Qwen 许可见 `packages/core/flow/templates/aiLogos/NOTICE.md`。不从型号猜测公司，不表示关联或背书。DeepSeek、Kimi 等未预载品牌不附图标 |
| 模组、词表、规格和自制样张 | 维护者提供并按本项目许可发布 | 领域分类、辨义、工作台提示词及示例排版。引用文献和原有译名见词条备注、来源索引与模组说明。未附原书 |

模板在源码的 `packages/core/flow/templates/` 和插件包的 `templates/` 下。插件根目录另有 `TEMPLATES.md`。再次分发选用的模板时，请一并保留相应的许可和出处文件。

## JavaScript 和宿主

| 项目 | 版本与许可 | 用途和分发方式 |
| --- | --- | --- |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | [MIT](https://github.com/deepseek-ai/deepseek-harness/blob/master/LICENSE) | 由宿主提供工作区、模型与会话、远程调用、`@deepseek-ai/dsh-home-paths`、`dsh-llm`、`dsh-typert-protocol`、`dsh-api-remotes` 等模块。单独安装 |
| [DSH Better Sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) | [MIT](https://github.com/omdsh-dev/DSH-better-sidebar/blob/main/LICENSE) | 外部侧栏服务，注册工作台页签。DSH Web 0.2.2-rc.5 搭配侧栏 0.32.1，0.3.0-rc.5 和 0.4.0-rc.1 搭配 0.36.0，0.4.0-rc.2 和 0.4.1-alpha.1 搭配 0.37.0 |
| [React 和 React DOM](https://github.com/facebook/react) · [Zod](https://github.com/colinhacks/zod) | 18.3.1、4.6.6，MIT | UI 与契约校验。版本为开发树锁定值，插件从宿主获取共享实例 |
| [noble-hashes](https://github.com/paulmillr/noble-hashes) | 2.0.1，MIT | 浏览器内容校验，随包保留 `noble-hashes-LICENSE` |
| [xmldom](https://github.com/xmldom/xmldom) | 0.9.12，MIT | XML 与 SVG 处理，随包保留 `xmldom-LICENSE` |
| [modern-tar](https://github.com/ayuhito/modern-tar) | 0.8.7，MIT | 在内存中读取更新包清单，随包保留 `modern-tar-LICENSE` |
| [semver](https://github.com/npm/node-semver) | 7.8.6，ISC | 比较发布版本及依赖范围，随包保留 `semver-LICENSE` |
| [MathJax](https://github.com/mathjax/MathJax-src) | mathjax-full 3.2.2，Apache-2.0 | 公式解析和渲染，打入宿主、客户端与离线作业。随包保留 `workers/export/MathJax-LICENSE` |
| [Node.js](https://github.com/nodejs/node) · [SQLite](https://sqlite.org/copyright.html) | Node.js 主体 MIT 并含独立第三方许可，SQLite 公有领域 | Node 内置 SQLite 管理本地数据。未打包运行时 |
| [esbuild](https://github.com/evanw/esbuild) · [TypeScript](https://github.com/microsoft/TypeScript) · [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) · [Playwright](https://github.com/microsoft/playwright) | 0.27.3 MIT、5.9.3 Apache-2.0、类型包 MIT、1.58.2 Apache-2.0 | 构建、类型与浏览器测试。Chromium 另装 |

完整解析版本、传递依赖、完整性摘要及软件包声明的许可证见[工程锁](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.6/package-lock.json)和[开发宿主锁](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.6/tools/dev-host/package-lock.json)。开发宿主通过 [npm](https://github.com/npm/cli) 安装，DSH 的插件管理使用 [pnpm](https://github.com/pnpm/pnpm)。插件包不含这些依赖目录。

## 文档处理和可选集成

| 项目 | 接入方式与许可 |
| --- | --- |
| [Python](https://www.python.org/psf/license/) · [PyMuPDF](https://github.com/pymupdf/PyMuPDF) / [MuPDF](https://mupdf.com/) · [Pillow](https://github.com/python-pillow/Pillow) | Python 3.11+，PSF 及所附声明。`workers/requirements.txt` 固定 PyMuPDF 1.28.2（AGPLv3 或商业许可）和 Pillow 12.3.0（MIT-CMU），用于 PDF、图片、封面。运行时另装 |
| [MinerU](https://github.com/opendatalab/MinerU) | 可选本机 CLI 或 Tasks v1 服务。遵循 [MinerU Open Source License](https://github.com/opendatalab/MinerU/blob/master/LICENSE.md)，在 Apache-2.0 基础上有额外条件，包括在线服务署名和商业授权门槛。请核对实际版本和模型许可 |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) · [PaddlePaddle](https://github.com/PaddlePaddle/Paddle) · [PaddleX](https://github.com/PaddlePaddle/PaddleX) · [Tesseract](https://github.com/tesseract-ocr/tesseract) | 可选独立 OCR 环境，项目代码 Apache-2.0。模型及语言包另行取得。Windows OCR 通过系统接口调用，遵循系统许可 |
| [TeX Live](https://tug.org/texlive/) · [XeTeX](https://tug.org/xetex/) · [CTeX](https://github.com/CTeX-org/ctex-kit) | 外部编译器、宏包和字体分别遵循各自许可。按模板使用 xeCJK、TikZ、tcolorbox、fancyhdr、[Fandol](https://ctan.org/tex-archive/obsolete/fonts/fandol)、[Libertinus](https://github.com/alerque/libertinus) 等。工作台不分发系统字体文件。向成品嵌入字体前检查对应版本的嵌入和再分发权 |
| [Zotero](https://github.com/zotero/zotero) · [微信读书助手](https://github.com/Tencent/WeChatReading) | Zotero 桌面版 [AGPLv3](https://github.com/zotero/zotero/blob/main/COPYING)，通过本机只读 API 获取所选批注。微信读书技能 [Apache-2.0](https://github.com/Tencent/WeChatReading/blob/main/LICENSE)，可选授权工具或导出文件。在线服务和账号另受服务条款约束 |
| [EPUBCheck](https://github.com/w3c/epubcheck) · [Docker Compose](https://github.com/docker/compose) · [Debian](https://www.debian.org/legal/licenses/) | 可选的成品检查与容器验证。EPUBCheck 为 BSD-3-Clause，Compose 为 Apache-2.0，基础镜像内软件按各自条款分发。未附容器或校验器 |

## 工作流和接口参考

[NEKOparapa/AiNiee](https://github.com/NEKOparapa/AiNiee)、[xuanji86/ainiee-translate-skill](https://github.com/xuanji86/ainiee-translate-skill) 是前述翻译技能的上游。[AiNiee-Next](https://github.com/ShadowLoveElysia/AiNiee-Next) 是批次流程参考。这三个项目采用 AGPLv3。工作台支持部分旧缓存格式，不随包安装这些执行器。

[Review Workbench](https://github.com/YanagionSabigi/review-workbench)（MIT）提供反馈和冲突处理的协议参考。[UniTeX](https://github.com/kokic/UniTeX)（MIT）提供 TeX 转 Unicode 的思路。这里使用工作台自己的实现。
