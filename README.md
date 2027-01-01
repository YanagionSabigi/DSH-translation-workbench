<p align="center"><img src="packages/adapters/dsh/icon.svg" width="110" alt="翻译工作台的书本与书签"></p>

# DSH 翻译工作台

把一本书拖进 DeepSeek Harness（DSH）右侧栏，从几页试译开始，核对术语、处理批注，再导出 EPUB、PDF 或 LaTeX。已有译稿也可以直接排版。

**工作台只把整书任务填进当前会话的草稿框。** 核对底稿、页码和另存位置后，由你决定是否发送。也可以点「复制给其他 Agent」，让能访问同一书稿目录的 AI 接手，完成后回到侧栏刷新。

[使用指南](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/FLOW-01.md) · [安装与卸载](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md) · [书稿工作区约定](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/WORKSPACE.md) · [下载 v0.3.12](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/tag/v0.3.12) · [发行说明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/RELEASE-0.3.12.md)

**v0.3.12**　输入 arXiv 编号或 DOI 就能导入可获取的论文。排版时可直接查看模板样页，数学文章新增 Mathemagic 紫色题签，四款 EPUB 用同一章展示版式。

**插件更新**　从 0.3.6 起，可在工作台主页的「设置与接口」中检查更新或开启自动更新。更早版本请先[手动安装](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md)。

## 一句话让 AI 安装

复制需要的那一句给能操作本机的 AI。

**DSH 插件**

```text
请安装 DSH 插件 https://github.com/YanagionSabigi/DSH-translation-workbench
```

**独立技能**

```text
请只安装 https://github.com/YanagionSabigi/DSH-translation-workbench 的独立技能。
```

**完整源码**

```text
请从源码安装 https://github.com/YanagionSabigi/DSH-translation-workbench 并启动隔离演示。
```

本页指向[正式版源码 v0.3.12](https://github.com/YanagionSabigi/DSH-translation-workbench/tree/v0.3.12)。安装时请按 [v0.3.12 安装说明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md) 选择对应步骤，核对版本与校验值，保留已有配置。验证到草稿可见即可，不发送消息。

## 手动安装插件

DSH Web **0.4.1-alpha.1** 和 **0.4.0-rc.2** 搭配 Better Sidebar **0.37.0**，Web **0.4.0-rc.1** 和 **0.3.0-rc.5** 搭配 **0.36.0**，Web **0.2.2-rc.5** 搭配 **0.32.1**。在 Web 的插件管理器中先装匹配的侧栏，再添加[插件包](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.12/dsh-translation-workbench-0.3.12.tgz)。请核对[校验文件](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.12/SHA256SUMS)，详见[安装说明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md)。

在已配置好对应侧栏的 Web 环境，也可以直接运行下面的命令。完成后重启相应的 DSH。桌面版使用独立配置，原生拖放和桌面会话仍待验证。

```sh
dsh plugin --profile web add https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.12/dsh-translation-workbench-0.3.12.tgz
```

仓库根目录是开发工程。DSH 加载发行页的 `.tgz` 或自己构建的插件包。只接收工作台任务的 Agent 可以仅下载[技能 ZIP](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.12/dsh-translation-workbench-skill-0.3.12.zip)。

## 第一本书

1. 在 DSH 打开一个专用书稿文件夹，进入右侧栏的 **翻译工作台**。点击 **初始化**，先读草稿再发送。执行后，书稿根目录的 `AGENTS.md` 会包含对应版本的技能下载地址。已有规则优先，初始化不会自行安装技能。
2. 选 **翻译** 或 **排版**，拖入一份 PDF、TXT、Markdown 或 JSON。第一次处理 PDF 时先配置 [Python 组件](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md)。扫描件可按页识别，有问题的页可从「规格检查」重扫并另存。
3. 翻译前展开 **翻译 → 规格设定**。默认自动识别人名（D），引号跟随标点模式，并自动添加空格。Mathemagic 默认半角标点，其他模板默认全角。手动选择的标点模式优先。关闭自动添加空格后，由模型自行处理间距。**规格检查** 会沿用本书设定。先试译几页或预览排版，查看任务草稿后再发送。实际模型服务可能计费。复制提示词不会传输文件。
4. 查看 **历史版本**，在 **术语表** 或 **审校** 中逐项对照、追问、决定和另存。备份时同时保留书稿工作区和[工作台数据目录](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md#数据与卸载)。

| 要处理的内容 | 工作台入口 |
| --- | --- |
| 通用、数学、经济学或马克思主义文献 | [翻译模组](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/MODULE-01.md)与[多义词检索](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/MODULE-03.md) |
| 复用审校经验、更新词表、创建模组 | [沉淀与复用](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/FLOW-01.md#沉淀与复用) |
| 图注、公式、重绘和读者反馈 | [图片与公式、PDF 批注、微信读书和 Zotero](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/REVIEW-02.md) |
| 姓名、数字、标点、注释和不同阅读器的目录 | [规格检查](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/FLOW-01.md#规格检查)与[规则说明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/specifications/术语表文档.md) |
| 从扫描件提取文字，或只转换原文 | [识别器设置](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/ENGINE-01.md)与[独立 PDF 转 EPUB](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/workers/README.md) |

## 开发与许可

[从源码构建、测试和打包](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/docs/INSTALL.md#完整源码) · [贡献说明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/CONTRIBUTING.md) · [上游依赖及署名](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/THIRD_PARTY.md)

本项目按 [GNU AGPL-3.0-only](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/LICENSE) 发布。保留[早期代码的 MIT 声明](https://github.com/YanagionSabigi/DSH-translation-workbench/blob/v0.3.12/LICENSE-MIT.txt)和第三方独立许可。内置 `pdf-to-epub` 由 YanagionSabigi 自行开发。DSH、Better Sidebar、OCR 工具、模型与系统字体各有自己的许可和安装方式。

这是社区项目。请在有权处理的书稿上使用，公开报告问题时移除原文、个人路径、凭据和登录链接。
