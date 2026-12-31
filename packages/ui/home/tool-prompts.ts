// Only static instructions enter the draft. Never interpolate discovered paths,
// credentials, addresses, book names or arbitrary host status text.
export const weReadGuide='https://weread.qq.com/r/weread-skills'
export const weReadInstall='npx skills add Tencent/WeChatReading -g'
export const checks={
  mineru:{name:'本地部署 MinerU',task:'核对本地命令、模型及 DSH_TRANSLATION_MINERU_ROOT。如果使用本机服务，请确认端口并说明如何在「本地部署 MinerU」填写 localhost 或 127.0.0.1 的 HTTP 基址。用合成扫描页验证，不覆盖已有安装。'},
  online:{name:'在线 MinerU',task:'先核对可用的在线识别工具、费用及数据去向。工作台的在线直连接口仍预留，不能把远程地址填到本地服务。先提出通过会话配置在线工具的方案，获得授权后再联网，不上传真实书稿。'},
  paddle:{name:'PaddleOCR',task:'核对 PaddleOCR 3.x 的独立环境、DSH_TRANSLATION_PADDLEOCR_EXE 和配套的本地文字检测、识别模型。请从「PaddleOCR」检查模型后，导入一页合成扫描 PDF，明确选择 PaddleOCR，验证文字和原图页码。缺模型时先告诉我具体缺项。'},
  tesseract:{name:'Tesseract',task:'检查 DSH_TRANSLATION_TESSERACT_EXE 指向的本机程序和 tessdata 语言包。在「Tesseract」选择所需的中文或英文组合，再用合成扫描页验证行文字与位置。'},
  pdf:{name:'PDF 批注读取',task:'用合成的带高亮和文字批注的 PDF 验证本地读取，检查能否提取页码、原句和批注。说明如何导出保留批注的 PDF 再到「审校」上传。无需安装阅读器或访问个人文库。'},
  skill:{name:'微信读书 Skill',task:'查当前 DSH 会话能否发现 weread-skills，以及是否允许模型调用。若缺失，请按微信读书官方配置页（'+weReadGuide+'）说明安装范围，经我确认后运行 `'+weReadInstall+'`，再指导我重新加载并检查。只核对目录，不访问个人书架。'},
  weread:{name:'微信读书 API',task:'指导我在微信读书官方配置页（'+weReadGuide+'）自行登录、获取密钥，在本机为 DSH 的启动环境设置 WEREAD_API_KEY，重启后重新扫描。说明如何确认工作台和会话各自是否有权限。不要读取或输出密钥，不调用账号接口。'},
  acrobat:{name:'Adobe Acrobat',task:'检查本机 Acrobat 或 Reader 的可用程序与批注功能。用合成 PDF 验证保留批注另存、在工作台「审校」上传及提取批注。不读取个人文档，不假定已支持直接同步。'},
  zotero:{name:'Zotero',task:'检查本机 Zotero 桌面程序，说明如何允许本机应用通信。指导我在「审校」中自行搜索本机文库、选择 PDF 或 EPUB 附件、预览并确认导入批注。也可用合成 PDF 演示导出带批注副本。配置时不查询个人文库，不启用远程同步。'},
  tex:{name:'TeX Live / XeLaTeX',task:'核对 XeLaTeX、中文字体与 DSH_TRANSLATION_TEXLIVE_BIN，用最小中文样张验证 PDF 排版。'},
  python:{name:'Python 与 PDF 依赖',task:'核对 DSH_TRANSLATION_PDF_PYTHON 指向的解释器和项目所需的 PDF 依赖（含 PyMuPDF）。优先复用隔离环境，用合成文件验证读取。'},
} as const
export type Check=keyof typeof checks
export const readingTools:Check[]=['skill','weread']
export const presets:{label:string,tools:Check[]}[]=[
  {label:'扫描书识别',tools:['mineru','paddle','tesseract','python']},
  {label:'在线识别',tools:['online']},
  {label:'PDF 批注',tools:['pdf','python']},
  {label:'外部阅读器',tools:['acrobat','zotero','pdf']},
  {label:'微信读书批注',tools:readingTools},
  {label:'PDF 排版',tools:['tex','python']},
  {label:'全部工具',tools:Object.keys(checks) as Check[]},
]
export function configurationPrompt(selected:Check[]){
  if(!selected.length)return ''
  return [
    '# 配好翻译工作台的工具',
    '请先检查现状，再帮我配置并验证以下项目。只处理选中的工具，已符合要求的保持原样。',
    ...selected.map((id,i)=>(i+1)+'. '+checks[id].name+'。'+checks[id].task),
    '',
    '只用合成样例。不要读取书稿、导出环境变量、索取或回显密钥。账号授权及密钥由我在本机完成。',
    '下载、安装、改动全局环境、启动服务或产生费用前，先列出影响和恢复方法，等我确认。不要自动重启 DSH。',
    '逐项报告检查结果、实际改动和验证方法。没有实测的标为未验证，并告诉我接下来在工作台点哪里。'
  ].join('\n')
}
