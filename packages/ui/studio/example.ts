import {builtins,samplePeople,type Design} from '../../contracts/studio.ts'
import seed from '../../../tests/fixtures/case.json' with {type:'json'}

// Resolve a marker only in the fixture that actually owns its resource.
// The draft, prompts, annotations and approval material retain the exact token.
export function proofCopy(project:string,text:string){
  if (project===seed.project_id) for(const item of seed.resources){
    if(item.tex) text=text.replaceAll(item.marker,()=>'\\('+item.tex+'\\)')
  }
  return text
}

// Deliberately mixed punctuation, personal names and units exercise the selected rules.
// The observation notebook is fictional. All three chapters are available before export.
export const sampleText=String.raw`# 白石上的潮线

早晨六点, Анна把一块白石放在渡口的末一级台阶上。等她回头去拿铅笔, 海水已经从石头底下抽走了。

"记几点?" 我问。

"就记现在。等浪花全退下去, 这行字也写完了。"

> 旧簿的扉页上只有一句话。测水深的人先得约好, 从哪儿算起。

## 同一把尺

簿里夹着一页Newton的传记和一张邮票。邮票背面印着夏目漱石的侧影, 右上角有行小字, 写的是渡口改建前的水尺零点。

我们把新尺往下移了12cm。白石没动, 今天记下的水位却从1.38m变成了1.50m。Анна在两列数字之间画了一个小箭头, 写下 $h'=h+0.12$。

"水涨了?" 船上的孩子问。她摇摇头, 把两把尺并排递过去。

# 替海水画一条线

船靠岸时推来一道浪, 刻度一下子没进了水里。我每隔10秒读一次, 依次读到1.2m、1.8m和1.5m。Анна在纸上把这三笔合到一起。

$$
\bar h=\frac{1.2+1.8+1.5}{3}=1.5\,\mathrm{m}
$$

> "这个数可以写在表上。那道浪呢? 把它画在表旁边吧。"

## 一支短铅笔

纸边只剩下两指宽。我们用 \(t\) 表示经过的时间, 用 \(T\) 表示想象中两次高潮的间隔。让笔尖从最高处出发, 试着走完一个周期。

\[
h(t)=h_0+A\cos\left(\frac{2\pi t}{T}\right)
\]

圆周率先取3.14。画到半途, 船又经过, 纸上的曲线平稳地往下走, 海面却起了好几道褶子。她把那几道褶子也添了上去。

# 灯塔背面的星图

入夜, 守灯人把一张海图贴在窗上。玻璃后面的灯光穿过旧针孔, 桌上立刻多了一小片星空。

## 回程的距离

从旧渡口往东3km, 再朝北4km, 是我们借宿的小屋。两段路在图上拐了一个直角。若用细线把首尾连起来, 线长恰好是 $d=\sqrt{3^2+4^2}=5$ 千米。

"五千米就能回家吗?" 孩子问。守灯人挪开手, 露出细线正中间那片深蓝的海湾。

> 图上的直线穿过海湾。回家的人得沿着岸走, 经过两座桥, 再拐进亮着灯的小巷。

回到屋里, Анна把观测簿放到窗台上。封底那张纸条仍写着 Tide v1.4.3 和 tide.example.org。她郑重地补了一行小字, "明早带一把长尺。"`

export function example():Design {
  const settings=structuredClone(builtins[0].settings)
  settings.rules.people=structuredClone(samplePeople)
  return {title:'潮汐与星图',author:'林岚',subtitle:'沿着海岸寻找时间',series:'自然手记 · 第一辑',
    format:'all',settings,source:{kind:'text',text:sampleText}}
}
