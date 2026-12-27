# ADR 0016 · 回传 JSON 差量修补与修订稿本地回读核验

日期 2026-12-25 UTC，接续 [ADR 0015](0015-review-rounds.md)。

## 背景

在多轮词表、逐句审校与图文核查中，会话模型写出 `AI答复.json`、`审校建议.json` 或 `核查清单.json` 时偶有 UTF-8 BOM、外层 ```` ```json ```` 代码块围栏或个别 `id` 漏项；若整轮全量重跑数百条提问会造成重复计费。另一方面，用户导出 `审校决定.json` 并交由会话另存修订稿后，缺乏本地确定性机制确认“模型是否落实了全部已批准决定、是否擅自润色了 `context` 旁文或末尾截断漏段”。

## 选择

1. **安全剥离外层包装但严守身份红线**：解析上述 JSON 前统一剥离首部 UTF-8 BOM 与单一外层 Markdown 代码围栏，绝不放宽 `request_id`、`id` 唯一性、SHA-256 摘要、`before` 非空与 4000 字符上限，绝不信任外部文件自称的批准状态。
2. **精确到 `id` 的诊断与差量补全草稿**：`AI答复.json` 漏项、重号或字段不符时列出具体 `id` 及已合规数量，提供「生成差量补全提示词」，让会话保留已合规条目仅修补异常项；`核查清单.json` 存在跳过项或重号时同样提供定位到序号/编号的差量修补提示词。
3. **扩展 `book-material.v1` 的 `round` 操作（向后兼容）**：
   - 新增 `{kind: "audit", token, candidate}`：仅由宿主在当前项目目录内按已校验标识读取原 `basis`、`审校决定.json` 与候选修订稿，不接受客户端任意路径。对照 `basis_sha256`、逐项 `baseline/before -> final` 及段落/缓存单元级 LCS 差异，输出 `basisMatched`、`missingItems` 与 `unexpectedChanges`，有偏差时可一键生成修正提示词，无偏差时可一键设为排版底稿。
   - 新增 `{kind: "apply_local", token}`：当 `审校决定.json` 绑定了项目内未变动的 UTF-8 纯文本（`.md`/`.txt`/`.tex`）或标准双语 `cache.json`，且所有已批准项均可唯一无歧义定位时，允许由本机在 `审校决定-.../修订稿/` 下以 `wx` 新建修订副本（幂等，永不覆盖原底稿）并立即执行回读自检。遇到重句歧义或 PDF/复杂版式则拒绝盲目替换，引导走会话应用提示词。
   - 受影响消费者：`packages/contracts/review-round.ts`、`packages/contracts/book-material.schema.json`、`packages/core/flow/rounds.ts`、`packages/core/flow/apply-audit.ts`、`packages/ui/flow/Rounds.tsx`、`packages/ui/flow/ReviewReader.tsx`。旧命令及已有字段全部保持兼容。

## 代价与验证

PDF 原件与非标准复杂缓存无法作纯文本本地替换，仍由会话应用并人工检查成品。通过 `node packages/contracts/schemas.ts --check`、`tests/flow/apply-audit.test.ts` 与 `tests/e2e/rounds.mjs` 覆盖 BOM/围栏剥离、差量漏项诊断、精确落实、漏改、旁文被改、截断漏段与重句歧义拒写。
