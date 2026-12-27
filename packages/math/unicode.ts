import {notation} from './notation.ts'

/** Entire expression or nothing. Text output must not erase grouping, fonts or stacked structure. */
export type TextFormula={kind:'math'|'chemistry',unicode:string,tex?:string}
const sub='₀₁₂₃₄₅₆₇₈₉₊₋',sup='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
function script(value:string,upper:boolean){
  const glyphs=upper?sup:sub
  return value.replace(/[0-9+-]/g,s=>glyphs['0123456789+-'.indexOf(s)])
}
const symbols=new Map(Object.entries({
  alpha:'α',beta:'β',gamma:'γ',delta:'δ',varepsilon:'ε',epsilon:'ϵ',theta:'θ',lambda:'λ',mu:'μ',
  pi:'π',rho:'ρ',sigma:'σ',tau:'τ',phi:'ϕ',varphi:'φ',omega:'ω',Delta:'Δ',Omega:'Ω',infty:'∞',
  pm:'±',mp:'∓',cdot:'·',times:'×',div:'÷',le:'≤',leq:'≤',ge:'≥',geq:'≥',ne:'≠',neq:'≠',
  approx:'≈',equiv:'≡',in:'∈',notin:'∉',to:'→',rightarrow:'→',leftarrow:'←',leftrightarrow:'↔'
}))

function mathText(value:string){
  const stack:string[]=[]
  let output='',base=false,scripts=''
  for(let i=0;i<value.length;){
    const c=value[i++]
    if(c===' '){output+=' ';continue}
    if(c==="'"){
      if(!base||scripts.includes('^'))return
      const count=value[i]==="'"?(value[i+1]==="'"?3:2):1
      output+='′″‴'[count-1]
      i+=count-1;scripts+='^'
      continue
    }
    if(c==='_'||c==='^'){
      if(!base||scripts.includes(c))return
      scripts+=c
      const token=value.slice(i).match(/^(?:\{([+-]?\d+|\d+[+-]|[+\-in])\}|([0-9in])(?!\d))/)
      if(!token)return
      const mark=token[1]??token[2]
      output+=mark==='n'?(c==='^'?'ⁿ':'ₙ'):mark==='i'?(c==='^'?'ⁱ':'ᵢ'):script(mark,c==='^')
      i+=token[0].length
      continue
    }
    scripts=''
    if(c==='\\'){
      const name=value.slice(i).match(/^[a-zA-Z]+/)?.[0]
      if(!name)return
      const glyph=symbols.get(name)
      if(!glyph)return
      output+=glyph;i+=name.length
      base=/[\p{L}∞]/u.test(glyph)
    }else{
      if(!/[a-zA-Z0-9.()+\-=\[\]<>\/,:|±×÷·≤≥≠≈∞→αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΥΦΨΩ−]/u.test(c))return
      if(c==='('||c==='[')stack.push(c==='('?')':']')
      if((c===')'||c===']')&&stack.pop()!==c)return
      output+=c==='-'?'−':c
      base=/[\p{L}0-9)\]∞]/u.test(c)
    }
  }
  if(!stack.length&&/[\p{L}0-9∞]/u.test(output))return output
}

// No chemistry detection in prose. \ce is an explicit request. The older files
// instead spell elements upright, with TeX subscripts already in place.
const elements=new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr '+
  'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os '+
  'Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '))
function chemistry(value:string):TextFormula|undefined{
  const explicit=value.startsWith('\\ce{')&&value.endsWith('}')
  let rest=explicit?value.slice(4,-1).trim():value
  if(!explicit){
    if(!rest.includes('\\mathrm{')||!/_|\^|\\(?:rightarrow|rightleftharpoons)\b/.test(rest))return
    // Do not reinterpret a baseline number or an italic variable as a chemical subscript.
    rest=rest.replace(/\\rightarrow\b/g,'->').replace(/\\rightleftharpoons\b/g,'<=>').replace(/\\cdot\b/g,'·')
    // OCR may group a whole molecule under one upright command.
    rest=rest.replace(/\\mathrm\{((?:[A-Za-z]|_\d|_\{\d{1,3}\}|\^\{\d{0,3}[+-]\})+)\}/g,
      (_m,body:string)=>body.replace(/[A-Za-z]+/g,'\\mathrm{$&}'))
    const other=rest.replace(/\\mathrm\{[A-Z][A-Za-z]*\}/g,'@')
    if(/[A-Za-z\\]|(?:@|[)\]}])\s*\d|_\d\d/.test(other))return
    rest=rest.replace(/\\mathrm\{([A-Z][A-Za-z]*)\}/g,'$1')
  }
  rest=rest.replace(/\^\{([1-9]\d{0,2}[+-]?|[+-])\}/g,'^$1')
  let unicode='',tex='',arrow=false
  const add=(text:string,source=text)=>{unicode+=text;tex+=source}
  const consume=(length:number)=>{rest=rest.slice(length).trimStart()}
  while(rest){
    const coefficient=rest.match(/^[1-9]\d{0,2}/)?.[0]
    if(coefficient){add(coefficient);consume(coefficient.length)}
    const stack:string[]=[]
    let complete=false
    while(rest){
      if(rest[0]==='('||rest[0]==='['){
        if(stack.length>=8)return
        stack.push(rest[0]==='('?')':']')
        add(rest[0]);consume(1);complete=false;continue
      }
      if(rest[0]===')'||rest[0]===']'){
        if(!complete||stack.pop()!==rest[0])return
        add(rest[0]);consume(1)
      }else{
        const atom=rest.match(/^(?:\^([1-9]\d{0,2}))?([A-Z][a-z]?)/)
        if(!atom)break
        if(!elements.has(atom[2]))return
        if(atom[1])add(script(atom[1],true),'{}^{'+atom[1]+'}')
        add(atom[2],'\\mathrm{'+atom[2]+'}');consume(atom[0].length)
      }
      complete=true
      const count=rest.match(explicit?/^([1-9]\d{0,2})/:/^_(?:\{([1-9]\d{0,2})\}|([1-9]))/)
      if(count){
        const n=count[1]??count[2]
        add(script(n,false),'_{'+n+'}');consume(count[0].length)
      }
    }
    if(!complete||stack.length)return
    const charge=rest.match(/^\^((?:[1-9]\d{0,2})?[+-])/)
    if(charge){add(script(charge[1],true),'^{'+charge[1]+'}');consume(charge[0].length)}
    if(!rest)break
    if(rest[0]==='+'){add(' + ');consume(1)}
    else if(rest[0]==='·'){add('·','\\cdot ');consume(1)}
    else if(!arrow&&rest.startsWith('->')){add(' → ',' \\rightarrow ');consume(2);arrow=true}
    else if(!arrow&&rest.startsWith('<=>')){add(' ⇌ ',' \\rightleftharpoons ');consume(3);arrow=true}
    else return
    if(!rest)return
  }
  if(unicode)return {kind:'chemistry',unicode,...(explicit?{tex}:{})}
}

export function textFormula(expression:string):TextFormula|undefined{
  const value=expression.trim()
  if(!value||value.length>160)return
  if(value.startsWith('\\ce{')||value.includes('\\mathrm{'))return chemistry(value)
  const unicode=mathText(value)
  if(unicode)return {kind:'math',unicode}
}

/** Match the EPUB's selectable text without rewriting the editable or protected source. */
export function readingText(value:string){
  return notation(value).map(p=>'text' in p?p.text:textFormula(p.expression)?.unicode??p.source).join('')
}
