import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

// Keep the original OCR facsimile as PNG. The returned chart really is a
// single inline SVG: the same coordinates, translated labels, editable source.
function tideHTML(fixed){
  const elements=['<meta charset="utf-8">',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 350" width="800" height="350">',
    '<rect width="800" height="350" fill="#fff"/>',
    '<g font-family="Microsoft YaHei, sans-serif" font-size="22" fill="#384953" text-anchor="middle">']
  for(let i=0;i<5;i++){
    const y=40+56*i
    elements.push('<text x="86" y="'+(y+8)+'" text-anchor="end">'+(4-i)+'</text>',
      '<path d="M100 '+y+'H762" stroke="#dbe2e7"/>')
  }
  for(let i=0;i<=6;i++)elements.push('<text x="'+(100+i*110)+'" y="298">'+(i*4)+'</text>')
  const points=Array.from({length:661},(_,i)=>{
    const y=146-76*Math.sin((i-38)/660*Math.PI*3.96)-16*Math.cos(i/330*Math.PI)
    return (i+100)+','+y.toFixed(3)
  })
  elements.push('<text x="432" y="338">'+(fixed?'时间（时）':'Time (h)')+'</text>',
    '<text transform="translate(39 150) rotate(-90)">潮位（米）</text>','</g>',
    '<path d="M100 30V264H762" stroke="#344b50" fill="none" stroke-width="2"/>',
    '<polyline points="'+points.join(' ')+'" fill="none" stroke="#0e7770" stroke-width="5"/>','</svg>')
  return elements.join('\n')
}

// Original synthetic figures for the offline fixture. No user book, network,
// image model or personal account is required to exercise the round trip.
export async function illustrations(book,page,additional=0){
  const dir=join(book.chat,'海岸观测手册'),media=join(dir,'media')
  mkdirSync(media,{recursive:true})
  async function draw(version){
    const encoded=await page.evaluate(version=>{
      const canvas=document.createElement('canvas')
      canvas.width=800;canvas.height=version==='mark'?218:350
      const g=canvas.getContext('2d')
      g.fillStyle=version==='mark'?'#fbf8ef':'#fff'
      g.fillRect(0,0,800,canvas.height)
      if(version==='mark'){
        g.strokeStyle='#655d4b';g.fillStyle='#655d4b';g.lineWidth=2
        for(const side of [-1,1]){
          g.beginPath();g.moveTo(400+94*side,108);g.lineTo(400+332*side,108);g.stroke()
          for(let i=0;i<3;i++){
            g.beginPath();g.ellipse(400+(38+i*20)*side,106,7,17,side*(1.2-i*.34),0,2*Math.PI);g.fill()
          }
        }
        g.beginPath();g.moveTo(400,84);g.lineTo(413,108);g.lineTo(400,132);g.lineTo(387,108);g.fill()
        g.fillStyle='#a48b5c28'
        for(let i=0;i<9;i++){g.beginPath();g.arc(695+9*Math.sin(i*23),152+5*Math.cos(i*8),6+i,0,2*Math.PI);g.fill()}
      }else{
        g.font='22px "Microsoft YaHei", sans-serif'
        g.textBaseline='middle'
        for(let i=0;i<5;i++){
          g.fillStyle='#384953';g.textAlign='right'
          g.fillText(String(4-i),86,40+i*56)
          g.strokeStyle='#dbe2e7';g.lineWidth=1
          g.beginPath();g.moveTo(100,40+i*56);g.lineTo(762,40+i*56);g.stroke()
        }
        g.textAlign='center';g.fillText('Time (h)',432,330)
        for(let i=0;i<=6;i++)g.fillText(String(i*4),100+i*110,290)
        g.save();g.translate(32,150);g.rotate(-Math.PI/2)
        g.fillText('Tide level (m)',0,0);g.restore()
        g.strokeStyle='#344b50';g.lineWidth=2;g.beginPath();g.moveTo(100,30)
        g.lineTo(100,264);g.lineTo(762,264);g.stroke()
        g.strokeStyle='#516275';g.lineWidth=3;g.beginPath()
        for(let i=0;i<=660;i++)g.lineTo(100+i,146-76*Math.sin((i-38)/660*Math.PI*3.96)-16*Math.cos(i/330*Math.PI))
        g.stroke()
      }
      return canvas.toDataURL().split(',')[1]
    },version)
    return Buffer.from(encoded,'base64')
  }
  const original=await draw('original'),mark=await draw('mark')
  writeFileSync(join(media,'tide.png'),original)
  writeFileSync(join(media,'ornament.png'),mark)
  const blocks=[
    {kind:'image',page:17,asset:{path:'media/tide.png',alt:'Tide level over 24 hours'},inline:[{text:'Fig. 4  Tidal height at the outer harbour.'}]},
    {kind:'formula',page:18,inline:[{text:'\\[\\mathtt{T = 2\\pi\\sqrt{l / 9}}\\]'}]},
    {kind:'image',page:19,asset:{path:'media/ornament.png',alt:'页眉花纹'},reason:'多页上方出现相同纹样，没有对应的图号或正文引用。'},
    {kind:'formula',page:20,inline:[{text:'\\[h(t)=h_0+A\\cos(\\omega t+\\phi)\\]'}]},
  ]
  for(let i=0;i<additional;i++)blocks.push({kind:'formula',page:21+i,inline:[{text:'a_{'+(i+1)+'}'}]})
  const file=join(dir,'book.json')
  writeFileSync(file,JSON.stringify({metadata:{title:'灯塔与潮汐'},chapters:[{id:'near',title:'第二章　近海潮汐',blocks}]}))
  const send=action=>book.pub.materials({type:'book-material.v1',source:book.source,action})
  const key=send({command:'visual_sources'}).items.find(r=>r.path.endsWith('海岸观测手册/book.json')).key
  const run=operation=>send({command:'visual',key,operation}),open=()=>run({kind:'open'})
  async function reply(){
    const {current}=open()
    const folder=join(book.cwd,current.directory)
    const {request_id,items}=JSON.parse(readFileSync(join(folder,'本轮任务.json'),'utf8'))
    const results=[]
    for(const {id,kind} of items){
      if(kind==='image'){
        writeFileSync(join(folder,'重绘',id+'.html'),tideHTML(current.number>1))
        results.push({id,kind,drawing:'html',caption:'图 4　外港潮位随时间的变化',reason:current.number===1?
          '用 SVG 保留原始曲线和刻度，将纵轴单位与图注译为中文。':'保留曲线和刻度，按意见将横轴改为时间（时）。'})
      }else results.push({id,kind,syntax:'tex',expression:'T = 2\\pi\\sqrt{\\frac{l}{g}}',reason:'按上下文将重力加速度的误识别字符 9 校正为 g，恢复分式排版。'})
    }
    writeFileSync(join(folder,'图文答复.json'),JSON.stringify({request_id,items:results}))
  }
  return {key,run,open,reply,file,original}
}
