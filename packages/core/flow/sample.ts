// The demo executor may only return these exact paired passages.
export const samplePairs=[
  ['Preface','序言'],
  ['At the observatory, Ada Chen kept two clocks. One followed the city and one followed the stars. On my first night I found a small brass key between them, tied to a card with a length of blue thread. The card said, “Before you turn the key, tell me which clock is wrong.”',
   '在天文台里，陈艾达照看着两座钟。一座跟着城市走，另一座跟着星星走。值夜班的头一天，我在两座钟之间发现了一把小铜钥匙，蓝线的一头系在钥匙上，另一头拴着张硬纸片。上面写着：“转动钥匙之前，先告诉我，哪座钟走得不准？”'],
  ['“Write down the difference,” said Ada Chen. “That small gap is where our story begins.” She slid a ledger across the desk. It had a column for each clock and a much wider one for remarks. The last entry in that column read, “It rained. No stars. The baker lit his oven at the usual hour.”',
   '“把差数记下来，”陈艾达说，“我们的故事就从这点小小的差距开始。”她推过来一本簿子。两座钟各占一栏，旁边还有一栏宽得多，留着写备注。上一班的人在那里写道：“下雨。无星。面包师照常生了炉火。”'],
  ['Chapter 1 · A sidereal day','第一章　恒星日'],
  ['A sidereal day measures the return of a distant star to the same meridian. It lasts about 23 hours and 56 minutes. To see it happen, I chose a bright point above the chimneys. I marked the time when it crossed the fine wire in the eyepiece. The next evening I arrived at the same hour, carrying a cup of tea. My star was already on the other side.',
   '恒星日是指一颗遥远的恒星再次经过同一条子午线所需的时间，约为 23 小时 56 分钟。为了亲眼看看，我挑了烟囱上方一颗亮星。它越过目镜里的细丝时，我记下了时刻。第二天傍晚，我端着杯茶，准时回到望远镜旁。那颗星已经在细丝的另一边了。'],
  ['Ada Chen drew a circle in chalk. “A sidereal day is shorter than a solar day,” she said. “By the time the Earth has turned once against the stars, it has also moved along its orbit. It must turn a little farther to face the Sun again.”',
   '陈艾达用粉笔画了一个圆。“恒星日比太阳日短。”她说，“地球对着星空自转一周的工夫，也沿着轨道往前走了一段。要再对准太阳，还得多转一点。”'],
  ['The little clock gained almost 4 minutes on the city clock every day. A month later the difference was visible at supper. By the time the soup reached the table, the star that had once kept me company over dessert was setting behind the water tower.',
   '小钟每天比城里的钟快将近 4 分钟。一个月后，吃晚饭就能看出差别。汤刚端上桌，从前陪我吃甜点的那颗星就要落到水塔背后去了。'],
  ['Chapter 2 · The meridian','第二章　子午线'],
  ['After the rain the meridian was a silver thread on the wet brass. The line ran across the floor of the dome and disappeared under the door. Outside, a cat sat on the step, one paw on either side of the line. For a long time I watched its shadow shorten.',
   '雨过天晴，湿润的黄铜上，子午线像一根银丝。它穿过穹顶下的地板，消失在门缝里。门外的石阶上蹲着一只猫，两只前爪恰好各在线的一边。我看了很久，看它的影子一点点缩短。'],
  ['By dawn both clocks were still ticking. The baker had lit his oven. I put the key back between the clocks, turned the card over and wrote a question of my own. “When you say you will be back at the same time tomorrow, where will you be looking?”',
   '天亮时两座钟依然在走。面包师生了炉火。我把钥匙放回两座钟之间，翻过纸片，也写下了一个问题。“你说明天这个时候再来，到时你会看哪里？”'],
] as const
export const sampleText=samplePairs.map(([source,target],i)=>
  ([0,3,7].includes(i)?'# ':i===5?'> ':'')+source+(i===5?'\n\n$$\nT_{\\mathrm{sid}} \\approx (23 + \\frac{56}{60})\\,\\mathrm{h}\n$$':'')).join('\n\n')
export const sampleTitle='两座钟的距离'
export const vocabulary:Record<string,string>={'Ada Chen':'陈艾达','sidereal day':'恒星日',meridian:'子午线',
  'solar day':'太阳日',observatory:'天文台',Newton:'牛顿',oxygen:'氧气'}
