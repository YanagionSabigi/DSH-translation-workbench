// Shared by the inline help and the selected rows in a read-only check draft.
// Reference texts and examples are preserved in docs/specifications/.
export const personScope='先核实人物身份，区分同姓异人、全名和简称。正文按所选模式核对，书目照录署名。'
export const nameDecision='查已核实的姓名体系（name_system）。不能按国籍、输入字符或文件语言猜测。'
export const nameSystems=[
  ['han','汉字姓名','用已核实的原有汉字姓名。即使原书用拉丁字母书写，也要先核实汉字写法。','例如 Nobuo Okishio 经核实写作置塩信雄。'],
  ['latin','拉丁体系','保留源文拼写（source_form.text）、重音和附加符号。','Levi-Civita 保留原拼写。'],
  ['other','其他体系','用已核实的通行拉丁转写（latin_form.text）。','Ленин 经核实可用 Lenin。'],
  ['unknown','体系未知','暂留源文并标为待核实。','仅见 Mori 不能自行还原汉字。'],
] as const
export const nameFallback='体系未知或缺少所需写法时，暂留源文并标为待核实，不能算作已确认。'
export const personModes={
  A:['A · 完全汉化','正文用经确认的中文译名（chinese_translation）。'],
  B:['B · 拉丁转写','正文统一用经确认的拉丁转写（latin_form.text）。'],
  C:['C · 保留源语言','保留原文姓名的源语言拼写和重音（source_form.text）。'],
  D:['D · 自动识别',nameDecision+nameSystems.map(([id,title,rule])=>title+'（'+id+'）'+rule).join('')+'不把中文译名自动当作原有汉字姓名。'],
} as const
export const namedTerms='仅按 target_template 中的人名引用展开，固定译法 target_form 不随人名模式替换。'+
  '同一姓名内部用连字符（Levi-Civita、庞-巴维克），两人共同冠名用连接号（Newton–Leibniz）。'
export const personCheck=personScope+nameFallback+namedTerms

export const markScope='正文、标题、引文、注释、图注和表格文字遵守同一约定。选择 LaTeX 不会自动改用半角。'
const dashForms='两种模式都保留顿号、中文破折号（——）、半角数字和中括号 []。区分词内连字符 -、范围或共同冠名的连接号 – 与数学减号。'
export const markDashes=(spacing:boolean)=>dashForms+(spacing?'连接处和顿号、破折号两侧不额外加空格。':'')
export const texDashes='TeX 源码用 -、--、------ 分别表示连字符、连接号和中文双破折号，负号按数学语义核对。'
const markForms={full:'使用全角标点和全角圆括号。',half:'使用半角标点和半角圆括号。'}
export const markModes={
  source:['保留原样','对照原件保留原有标点，不统一改成全角或半角。'],
  full:['全角',markForms.full+'与相邻正文间不另加空格。例如“结果为 3，随后继续。”'],
  half:['半角',markForms.half+'结尾标点前不留空，连续标点组内不插空，整组后接正文留一个空格，段末不补空格。成对符号内缘不留空。例如“结果为 3, 随后继续.”'],
} as const
export function markRule(mode:string,spacing:boolean){
  if(mode==='full'||mode==='half')return spacing?markModes[mode][1]:markForms[mode]
  return markModes.source[1]
}
export const followQuotes={
  full:'全角引号外层用“…”、内层用‘…’。',
  half:'半角引号外双内单，使用直引号。TeX 源码单引号用一个反引号开、一个撇号闭，双引号用两个反引号开、两个撇号闭。',
  source:'引号沿用原稿的写法。',
} as const
export const mixedSpacing='汉字与英文、数字之间以及中英文与行内公式之间保留一个实际半角空格（U+0020）。公式紧邻标点时不加空格。数字和单位紧排，如“重 50kg 的物体”，另有明确专业约定时按约定核对。'
export const mathPunctuation='公式内部语义标点用半角，保护 TeX 命令与运算符。行间公式按句意核对末尾标点，多行推导看整体末尾，分段函数核对各分支间的分号。'
