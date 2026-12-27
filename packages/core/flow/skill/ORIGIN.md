# 任务技能材料

`guides.ts` 是按工作台角色编写的任务规则。将命令行字段对应到工作台实际支持的 `policy`、`segments`、`reason`，省略修复脚本和工具无法提交的字段。取材于 [ainiee-translate](https://github.com/YanagionSabigi/ainiee-translate-skill)（AGPL-3.0-only） 的 `references/translation_rules.md`（翻译原则、逐段对齐与自查，目标语言固定为简体中文，省略可选的思维过程）及 `references/glossary_schema.md`（姓名模式），还有维护者自有的 pdf-to-epub 1.3.0 的 `SKILL.md`（书签、章末注、引文、化学式、标点）。实际 EPUB 构建模块见 workers/export/skill/ORIGIN.md。

宿主仅注册读技能、查阅本次材料、提交候选三个操作。任务给模型的索引是局部数字，工作台按原序映射回永久 ID。模型可见的译名、术语和手动排版覆盖以当前项目为准。主档事务与缓存导出沿用工作台服务。技能里涉及文件、命令和编辑批准的操作均由工作台接口控制，未向模型开放通用文件和命令权限。无需拷贝用户的技能目录或安装私有脚本。

更新本地技能不会自动替换这些规则。调整片段或绑定方式需跑对应断言，并重新核对技能指纹与排版复用。

输入时对齐正文、强调片段和注释标记，局部位置使用 inline.group、part、total、styles、before、after。已排除的段落与书名不作为参考文字发送，排版查阅只读当前材料。试译仅含范围内的译段、已绑定的注释和相关词表项。整书抽词是独立步骤。
