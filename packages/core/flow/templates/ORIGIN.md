# 模组、模板和示例的来源

工作台 `0.3.12` 沿用 `0.3.11` 的内置模组。工作记忆与自建翻译模组由用户在本地工作区创建，不随安装包分发。经济学模组自 `0.3.9` 起补充了 Treasury bills（国债）及同义回指的辨义说明。工作台按清单校验文件内容。内置词表供辨义参考，书目、原注和原有译名保留各自出处，不代表已经批准本项目译法。工作台不附真实书稿或个人档案。

- 维护者提供通用、数学、经济学及马克思主义模组、翻译提示和配套规格，随本项目按 AGPL-3.0-only 发布。根据任务阶段重写提示、调整领域与辨义说明。马克思主义模组将精选德文词表转换为分义条目，来源索引保留书目和语境，去除私人项目路径。
- `preview/` 中的样页由 `tools/template-previews/render.py` 从下列内置示例离线生成，沿用各模板及示例的来源和许可。样页不含用户书稿或字体文件。
- 标准 EPUB 与中文书稿共用本项目的《海潮之前》样章，另附维护者的原创样书、插图和样式。可对照 [ainiee-translate-skill 的配套示例](https://github.com/YanagionSabigi/ainiee-translate-skill/tree/f23beb9996b88ad8eeba80b8b8c3ecbc169eeffb/src/ainiee_translate/assets/template/epub/reference-book)。仅用于检查排版，不表示已验收任何书稿。
- 玫瑰松模板改编自 [rosepine-latex](https://github.com/Yalyenea/rosepine-latex/tree/c717041d54b5eb5f5f153b97a3a606c147e37402) 的配色和样式，含书、文章及白底版本。原始授权与署名见 rosepine/LICENSE 和 rosepine/NOTICE。NOTICE 中的文件说明描述上游模板集，本项目分发清单以本仓库为准。
- Mathemagic 是独立的数学排版模板。紫色题签、证明样式与数学示例由本项目编写，沿用部分玫瑰松适配代码和兼容命令，保留 mathemagic/LICENSE 和 mathemagic/NOTICE。没有随包分发外部类文件或字体。
- 数译模板参照[制作指南](https://mathtranslations.org/guide/)和 [mathtranslations-skill](https://github.com/libinyam/mathtranslations-skill)。工作台提供 ctexbook、ctexart 示例，调整书目和题头，模板内使用获 MIT 授权的 logo.pdf，缩略图仅用于预览。保留 mathtranslations/LICENSE 和 mathtranslations/NOTICE.md。该标志不作为工作台标识。
- `aiLogos/` 包含 [Lobe Icons](https://github.com/lobehub/lobe-icons) 提供的 14 个透明 PNG，文件未经修改。来源、逐文件 SHA-256、MIT 许可和商标声明见 [NOTICE.md](aiLogos/NOTICE.md)。仅为明确选定公司且填有型号的角色配图标，不从型号猜测公司。
- 中文书稿、文学随笔、学术读本来自本项目的《潮汐与星图》原创样张。示范书名、作者、正文、页眉与封面均应替换。未随附字体文件，出版者需核实字体可用性与嵌入许可。
