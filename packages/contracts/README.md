# G1 协议 v1

面向 CORE-01、UI-01、EXEC-01 和 CHECK-01。入口 `index.ts` 提供严格的 Zod 请求、回传和选区校验，`model.ts` 描述只读投影和工作台方法。用 `node packages/contracts/schemas.ts` 生成 JSON Schema，加 `--check` 可检查漂移。动态段落集合、标记、Unicode 合法性、权限、版本及指纹由运行时验证。例子见 `tests/fixtures/{case,mock-result,counterexamples}.json` 和本目录测试。

- 浏览器使用 catalog/init/open/preview/write，命令带项目、幂等键和实体前提。创建使用调用方冻结的项目 UUID 或固定演示项目，不覆盖已有资料。批注范围使用 Unicode 码点和左闭右开区间。
- 初译与校润模型只返回 `{"items":[{"segment_id":"…","text":"…","reason":"…"}]}`。校润需要理由。宿主绑定项目、运行代次、请求与输入指纹，回传接口不向浏览器开放，模型没有工作台工具。按 ID 对账并按任务顺序返回，任意未知字段、缺项、重复或保护节点变化均拒收。
- 采用初译需要显式操作。批准和应用分开，手改生成单独的最终 patch hash。一个校润响应可产生多条独立提案。多段联动时预览全部目标并原子应用。
- v1 对象哈希按 UTF-16 键序递归排序，数组保持顺序，仅使用有限 JSON 值，JSON.stringify 后做 UTF-8 SHA-256。禁止跨版本静默解释。G2 的术语、拆并和整章反馈仍需后续契约。

## PROMPT-01 增量

- [角色定义](agents.ts)与[写法范例](prompt-examples.ts)描述四个互斥操作。导入导出使用 [dsh.prompts.v1](prompts.schema.json)。`save_prompts` 校验 `expected_version`，追加一份包含四个角色的项目版本。预览优先采用请求中可选的 `role_prompt`，其次为项目最新版和内置默认。任务快照含实际角色、版本、系统提示词、规则和所选反馈。
- `check_rules` 和 `review_feedback` 还需逐段返回 `review`，含 `outcome`、`category`、`source_quote` 和 `feedback_ids`。规格检查的反馈列表为空，反馈审校只引用本段选中的意见 ID。空引文只允许用于需核实项。引文、变化与判定的一致性及反馈覆盖在业务层检查。无改动和需核实记录不会生成可批准提案。
- `annotate` 对单段译文选区允许附加 `suggestion`。离线阅读由 `create_reading` 固定范围及版本，`import_feedback` 仅接收 [dsh.feedback.v1](feedback.schema.json) 正式提交。以提交 UUID 对账，重复内容按原收据返回，同 ID 异内容拒绝。稿件变化会将反馈标为待重新定位。
- 旧快照可省略项目提示词、阅读快照、提案证据和审校判定。外来审核包或模型回传不能用作本机审核决定。见[协议测试](../../tests/prompts/)。

## FLOW-01 整书

[flow.ts](flow.ts) 和 [flow.schema.json](flow.schema.json) 声明 `flow.v1`。消费者为 DSH 所有者通道、整书侧栏和测试。`publication.v1` 提取原件，`studio.v1` 引用工作稿固定版本生成阅读或成品文件。提取记录的摘要和旧单文件 CLI 的 EPUB 摘要按产物区分。短文接口继续独立可用。

- `{"type":"flow.v1","command":"list"}` 返回书稿摘要。`create` 通过模式和文本、样书、提取 ID 或分块上传 ID 建立独立的 SQLite 记录。模型及外部缓存都没有批准入口。
- 写操作绑定项目、版本和唯一操作号。预览、模型任务、应用与规则确认分别校验任务指纹、版本、提案哈希和检查结果。`sheet` 返回只读审校分页，`reader` 读取冻结书稿。离线正式反馈仍用 `dsh.feedback.v1`，每条覆盖最多 5 个选区。
- `scan` 使用固定阅读版和微信读书选书或已上传 JSON，仅生成临时预览。`candidates` 通过扫描编号分批核对缺线型的划线。`import` 以 `includeUncertain` 或按本次候选顺序给出的 `candidateRows` 选择，重复意见不推进书稿版本。详见 [ADR 0008](../../docs/adr/0008-book-flow.md) 和[样例回归](../../tests/flow/book.test.ts)。

### FLOW-01 实机前兼容补充

书稿单元的可选 `referencedNotes` 和 `noteLabel` 显示本段引注和注释编号，由结构节点生成。正文、模型输入、原始 OCR 和注释的跳转 ID 各自保留。

消费者为导入器、整书 SQLite 服务、书稿和初翻页。保留原有命令和 `dsh.cache.v1`。旧 AiNiee 的 7 或 preserve_source 保留原文，0 仍待译，1 和 2 仅沿用非空译文。缺少状态时按原有文字规则读取。文档身份同时存在且矛盾时拒绝配对。

仅重排暂借源文的单元在服务内标记 `sourceFallback`。交换快照用空 target 表示待译，可另附只供核对的旧草稿，例如 `{"source":"Two","target":"","keep":false,"page":2,"priorDraft":"二（旧稿）"}`。非保护单元已有明确同文译稿时附 `sameAsSource:true`。旧客户端忽略可选字段。未标记的旧同文快照在重导时提示并作为待译草稿保留，原主档不迁移。

公式仍以原始 TeX 交换。显式化学式用 `$\ce{SO4^2-}$`。新固定阅读版和 EPUB 的可选文字同为 SO₄²⁻，旧阅读版保留原快照。引文匹配区分大小写和上下标。含 EPUB 的排版报告可提供 `checks.epubFormulas`，如 `{"mathText":2,"chemistryText":4,"images":1}`，按有公式源码的出现次数计，原始扫描图及普通的 sub、sup 样式不计入。旧报告缺少该项时视为未统计。
