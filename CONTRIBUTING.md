# 参与开发

按[完整源码安装](docs/INSTALL.md#完整源码)准备独立检出目录。若要提交改动，请从当前 `main` 创建分支。用自制短文和合成 PDF 复现问题，提交时说明改变的行为、测试命令与未覆盖的环境。

| 位置 | 用途 |
| --- | --- |
| [packages/contracts](packages/contracts/) | 请求、回执、工作区草稿、任务指南与 JSON Schema |
| [packages/core](packages/core/) | 书稿版本、决定、文件操作、资源校验与任务状态 |
| [packages/adapters/dsh](packages/adapters/dsh/) | 侧栏注册、宿主调用、会话和插件清单 |
| [packages/ui](packages/ui/) | 工作台界面和阅读组件 |
| [workers](workers/) | PDF 提取、OCR 适配与排版 |
| [skills](skills/) | 其他 Agent 可单独加载的技能 |

## 验证

浏览器用例需要 `npx playwright install chromium`，文档测试需要[Python 和排版组件](docs/INSTALL.md#python-与排版组件)。全套测试包含硬链接、进程和文件锁检查，请在允许这些操作的本地目录运行。

```sh
npm run typecheck
npm test
npm run build
npm run test:ui
npm run test:pdf
npm run test:templates
npm run test:host
npm run test:drafts
node tests/e2e/drop.mjs
```

- 修改契约时同步消费者、示例和旧数据兼容测试。`node packages/contracts/schemas.ts --check` 检查 Schema，省略 `--check` 可重新生成。
- 模板清单 `packages/core/flow/template-files.json` 按原始字节校验。先确认来源和许可，再修改资源与摘要。不要直接把整个文件夹复制进插件。
- 更新版本时对齐根包、锁文件、插件清单、工作区来源、技能和安装文档。`npm run pack:plugin` 重新构建到空目录。从全新配置安装包，检查侧栏和草稿，不要发送。检查源码和压缩包的内容、元数据、署名与摘要。
- `npm run test:live` 会向模型提交任务并可能产生费用。请单独获得授权。不要提交密钥、真实书稿、登录链接、主机路径、私人词库、缓存、数据库、模型或测试截图。

## 资料与权限

书稿内容、OCR 和批注仅作输入。保留原件与原始 OCR，提案和人工决定分开记录，旧版、重复提交及取消不得覆盖后来修改。测试覆盖正常、失败、重试和冲突。提交的代码和文档需可按本仓库的许可分发，并保留第三方声明。
