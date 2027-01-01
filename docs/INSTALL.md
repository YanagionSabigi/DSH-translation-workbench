# 安装与验证

本页对应 [v0.3.13](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/tag/v0.3.13)，修正与验证边界见[发行说明](RELEASE-0.3.13.md)。按目标选一种安装方式。安装不需要提供模型密钥、打开真实书稿或修改系统环境变量。只在用户允许的位置写入。遇到已有文件、版本不兼容或安装权限不足时，保留现状，说明差异。

## DSH 插件

### 1. 确认目标

先检查正在用的 DSH 版本、启动方式、配置和已安装插件。终端中可用 `dsh --version` 和 `dsh plugin --help`。在界面里使用插件管理器时，确认处于目标宿主。单独安装的 Web CLI 和桌面程序可能来自不同版本。

| 宿主 | 配套 Better Sidebar | 验证范围 |
| --- | --- | --- |
| Web 0.4.1-alpha.1 | 0.37.0 | Windows 隔离配置，Node 24.22.3，pnpm 12.4.2，官方 CLI 安装插件包 |
| Web 0.4.0-rc.2 | 0.37.0 | Windows 隔离配置，Node 24.22.3，pnpm 12.4.2，官方 CLI 安装插件包 |
| Web 0.4.0-rc.1 | 0.36.0 | Windows 隔离配置，Node 24.22.3，pnpm 12.4.2，官方 CLI 安装插件包 |
| Web 0.3.0-rc.5 | 0.36.0 | Windows 隔离配置，Node 24.22.3，pnpm 12.4.2，官方 CLI 安装插件包 |
| Web 0.2.2-rc.5 | 0.32.1 | 仓库锁定的开发宿主，Node 24.12.0，npm 11.6.2 |
| 桌面版 | 先核对内置 DSH 版本和[侧栏适配表](https://github.com/omdsh-dev/DSH-better-sidebar/blob/main/docs/dsh-version-adaptation.md) | 桌面配置独立，尚未验收原生拖放和会话。下述 Web 测试结论仅适用于 Web |

[官方 DSH](https://github.com/deepseek-ai/deepseek-harness) 的插件命令需要可用的 pnpm。已有可用侧栏就保留。未知版本请先查 [Better Sidebar 接入说明](https://github.com/omdsh-dev/DSH-better-sidebar/blob/main/docs/external-plugin-guide.md)。不要自动升级或降级宿主、清空配置、放宽兼容性检查或启用任意安装脚本。

### 2. 下载并验证

从同一发行页下载 `dsh-translation-workbench-0.3.13.tgz` 和 `SHA256SUMS` 到新的、可长期保留的目录。GitHub 自动生成的源码 ZIP 用于开发。PowerShell 可执行下列命令，校验失败时停止。

```powershell
$ErrorActionPreference = 'Stop'
$base = 'https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.13'
$pkg = 'dsh-translation-workbench-0.3.13.tgz'
if ((Test-Path -LiteralPath $pkg) -or (Test-Path -LiteralPath 'SHA256SUMS')) { throw '请换用空目录' }
Invoke-WebRequest "$base/$pkg" -OutFile $pkg
Invoke-WebRequest "$base/SHA256SUMS" -OutFile 'SHA256SUMS'
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $pkg).Hash.ToLowerInvariant()
if (-not ((Get-Content -LiteralPath 'SHA256SUMS') -ccontains "$sha  $pkg")) { throw '校验失败' }
```

其他终端可用 `sha256sum` 或 `shasum -a 256` 核对同名行。校验值用于检查下载完整性，请同时核对发布账号和标签。

### 3. 装进对应配置

**Web**　先保存工作并退出目标实例。示例适用于 0.4.1-alpha.1 和 0.4.0-rc.2。已装匹配侧栏时跳过第一条。0.4.0-rc.1 和 0.3.0-rc.5 使用 `dsh-better-sidebar@0.36.0`，0.2.2-rc.5 使用 `dsh-better-sidebar@0.32.1`。第二条在下载目录执行。

```sh
dsh plugin --profile web add dsh-better-sidebar@0.37.0
dsh plugin --profile web add ./dsh-translation-workbench-0.3.13.tgz
```

用原来的方式启动 Web 服务，例如 `dsh web`。也可通过[宿主插件管理器](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-plugin-manager/README.md)添加相同版本的侧栏和已核验的插件包。使用本地压缩包时请保留文件，包管理器可能在重装时引用它。

安装时 pnpm 可能报告缺少同级依赖。Web 配置单独列出插件，React、Zod 和 DSH 服务由宿主提供。Better Sidebar 0.36.0 的 DSH 同级依赖声明仍指向 0.3。先确认版本并完成下方验证。若宿主报告不兼容或加载失败，保留错误信息并检查宿主，勿强制安装。

第一次试用 0.4 时请备份原有配置和书稿。不同版本使用独立的 Home、Agent 目录和书稿副本。0.4 会升级工作区存储，回退时请恢复旧版备份。多目录工作区只在[主目录](WORKSPACE.md)操作。

**桌面版（试用）**　如果界面只显示 0.4.1，请先核实完整版本号。`0.4.1-alpha.1` 搭配 Better Sidebar `0.37.0`，已安装该侧栏时只更新工作台。优先用桌面应用自己的插件管理器添加匹配的侧栏和已核验的插件包。若使用随桌面版提供的 CLI，先启动一次桌面版初始化配置，再完全退出，核对该 CLI 支持 `desktop` 后，将上面两条命令的 `--profile web` 改为 `--profile desktop`。命令行工具指向其他 DSH 时不要混装。复开应用检查侧栏。若桌面壳没有装载 Web 插件，保留已有配置并使用 Web 路径。

### 4. 验证

在新建的空白书稿工作区打开会话，在右侧栏或其「+」菜单选择 **翻译工作台**。确认出现 **翻译**、**排版** 和 **初始化**，当前工作区名称正确。点击「初始化」后，空白输入框应出现含 `WORKBENCH_SKILL_GITHUB=` 的草稿。**验收安装到此即可，勿发送。** 输入框已有文字时请用新的空会话，保留原草稿。

若没有入口，先看当前配置的插件列表，确认侧栏和工作台都已启用，随后重启对应宿主。若按钮可见但工作区不可用，确认会话已绑定可写的本地目录。不要将源码根目录作为插件包添加到 DSH。

试用时打开一份带图片和公式的测试稿，在 **图片与公式** 里点 **模型初筛**，检查草稿有无 `formula + keep`、`formula + review` 和 `初筛答复.schema.json`。验证草稿时无须发送。实际处理需由你发送，会话完成后返回相同的图文底稿。详见[初筛与返工](REVIEW-02.md#长清单与模型初筛)。

### 5. 更新工作台

已安装 0.3.6 或更高版本时，打开工作台主页的 **设置与接口**，即可查看当前版本并更新。更早的版本需按上面的步骤手动安装一次。

- **检查更新** 只查询版本。发现新版本后，点 **更新至…** 下载并安装。
- **自动更新** 默认关闭，开关按当前 DSH 配置保存。开启时立即检查，此后在工作台主页每隔至少 24 小时检查一次。离线使用时可关闭，进行中的自动下载也会停止。
- 安装可能重载侧栏。请让同一窗口中的所有工作台页签回到主页。正在识别 PDF 或生成文件时，工作台会等后台任务结束再安装。
- 只查询本仓库的 GitHub 最新正式版。工作台向 GitHub 请求版本信息和发布附件，不发送书稿、路径、会话内容或密钥。安装前核对附件摘要、`SHA256SUMS`、包名、版本、DSH、Better Sidebar 和 Node.js，再由当前 DSH 的插件管理器安装。按提示重新打开工作台或保存工作后重启 DSH。
- 范围仅限用发行包安装的工作台。不会更新 DSH、Better Sidebar、独立技能或书稿约定。检查、下载或校验未通过时，不会提交安装。若 DSH 未确认成功，请核对插件列表，必要时重新安装已验证的发行包。
- DSH 可能把本地安装包作为后续依赖。请保留工作台数据目录中 `updates/` 下的安装包。回退前先关闭自动更新，备份工作台数据和书稿，退出 DSH 后再安装之前的兼容版本。

## 独立技能

接收书稿任务只需技能和任务材料。无需安装 DSH、Node.js 或整个开发环境。先确认当前客户端实际使用的技能目录和权限范围。

1. 下载[技能 ZIP](https://github.com/YanagionSabigi/DSH-translation-workbench/releases/download/v0.3.13/dsh-translation-workbench-skill-0.3.13.zip)，按 `SHA256SUMS` 中的同名行核对。也可直接用支持 GitHub 子目录安装的工具获取[完整目录](https://github.com/YanagionSabigi/DSH-translation-workbench/tree/v0.3.13/skills/dsh-translation-workbench)。
2. 保持 `dsh-translation-workbench/SKILL.md`、`agents/openai.yaml` 和 `LICENSE` 的相对位置。先读技能内容，将整个同名目录交给客户端安装。已存在且有修改时停止并报告差异。没有技能加载机制的客户端可以按用户授权直接读取 `SKILL.md`。
3. 按客户端要求刷新或重开会话，检查技能列表中的 `dsh-translation-workbench`。可请求「加载 `$dsh-translation-workbench`，只说明接手一本书需要哪些文件，不读写书稿」。客户端识别、文件落盘和实际完成翻译分别验证。

已有本仓库和 Node.js 24.12+ 时，也可运行 `node tools/install-skill.mjs "<已存在的技能父目录>"`。将占位符换成客户端认可的目录。命令只复制并回读三个文件，重复执行不覆盖已有内容，不改客户端配置。

## 完整源码

需要 Git、Node.js 24.12+、npm 11 和一处可写的新目录。Windows PowerShell 如遇脚本策略限制，可把 `npm` 写成 `npm.cmd`。在代码目录之外准备书稿，开发仓库本身不能用来初始化书稿。

```sh
git clone --branch v0.3.13 --depth 1 https://github.com/YanagionSabigi/DSH-translation-workbench.git
cd DSH-translation-workbench
npm ci --ignore-scripts
npm --prefix tools/dev-host ci --ignore-scripts
npm run typecheck
npm run build
npm run dev:host -- --open
```

最后一条启动锁定的隔离演示宿主，默认端口 17361。Windows 还可用 `start-flow.cmd --check` 检查依赖，`start-flow.cmd --demo` 启动 17376 的演示。关闭网页后进程仍在，在启动终端按 Ctrl+C 退出。登录链接只留在本机，不要粘到对话或工单。实机模式 `npm run dev:live -- --open` 由用户主动选择，发送后可能产生费用。

只构建插件时，安装根依赖后执行 `npm run pack:plugin`。每次在 `.local/releases/` 下创建新目录，打印插件包位置和摘要。源码的 `private: true` 用于避免误发到 npm。测试和贡献步骤见 [CONTRIBUTING.md](../CONTRIBUTING.md)。

## Python 与排版组件

文字稿和技能本身可先用。PDF 预检、原文提取与批注解析需要 Python 3.11+ 和 PyMuPDF，部分封面与预览流程还需要 Pillow。在独立虚拟环境中执行以下命令。只装插件时，`workers/requirements.txt` 位于解开的插件包 `package/` 内。

```sh
python -m pip install -r workers/requirements.txt
python -c "import pymupdf, PIL; print(pymupdf.__version__, PIL.__version__)"
```

启动 DSH 的进程需要能找到对应的 Python。可在 **设置与接口** 核对，或为该进程设置 `DSH_TRANSLATION_PDF_PYTHON`。扫描件按需选择已有的 [OCR 工具](ENGINE-01.md)。编译印刷模板还需要 XeLaTeX、xeCJK、Fandol、Libertinus、TikZ、tcolorbox、fancyhdr 等。不要自动安装模型、接通付费服务或上传原稿。

## 数据与卸载

- 书稿目录保存 `AGENTS.md`、`预设配置/`、`翻译项目/` 和各版交付文件。首次初始化由你确认执行，后续操作按[工作区说明](WORKSPACE.md)进行。
- 正常安装的插件把工具设置与出版记录放在 DSH 数据根目录下的 `data/dsh-translation-workbench/`，出版记录按会话工作区路径隔离。移动书稿目录会改变对应的工作区索引。
- 从源码启动时，运行配置位于 `.local/` 和 `tools/dev-host/.local/`。默认出版库在 `.local/publication/`，若设置了 `projectsRoot` 则使用指定目录。演示和实机分开保存。
- 等待作业结束并退出宿主后，同时备份书稿和相应数据目录。升级前检查兼容性，保留自定义模板和旧稿。卸载可用对应配置的插件管理器，或运行 `dsh plugin --profile web remove dsh-translation-workbench`。桌面配置使用对应的 `desktop`。无需卸载其他插件或删除数据。
