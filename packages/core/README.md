# CORE-01 · 工作稿服务

G1 入口为 `Library`。测试从公开调用核对 `init / open / revision / preview / write / receive / settle / recover`。Typert 只允许 owner 调用白名单中的 catalog / init / open / preview / write。receive 与 settle 由宿主保持私有。没有 AI 直写主档的方法。禁止把任意回传 JSON 传给 write。

以任务专属根目录为边界，子目录名只能为 UUID。原件和生成时的 manifest 只写一次。SQLite 以独立的项目库保存不可变 revision、审核事实、输入身份和回执。每条命令在 BEGIN IMMEDIATE 内校验、决策、追加版本和审计，失败回滚。相同键与相同载荷只返回旧收据，晚到回传只进 ledger。使用系统 UTC 记时，冲突判定依赖实体版本。模型请求在事务外进行。启动恢复只由独占本项目根的服务调用一次。

为五段验证保留每版完整的工作状态，正文、提案、任务计划均会在后续版本中重复。此做法利于断点恢复和核对历史，暂不适合长书。G2 前须评估拆表、按需读取和迁移。当前仅支持合成样例和 1–5 段文本，新建独立项目不会读写日常 DSH 或原有 v0.1 项目。未登记的 OCR 与 PDF 不阻塞文字工作。
