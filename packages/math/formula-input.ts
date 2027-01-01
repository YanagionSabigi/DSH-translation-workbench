import {textFormula} from './unicode.ts'
import {displayExpression} from './notation.ts'
import {renderFormula} from './renderer.ts'

export type FormulaInput={syntax:'tex'|'typst',expression:string}

// A deliberately small math grammar. It never evaluates a Typst document,
// imports a package, or passes unrecognised markup through to TeX.
const names=new Set(('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega '+
  'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega sum prod int lim log ln exp sin cos tan cot sec csc '+
  'arcsin arccos arctan sinh cosh tanh max min sup inf det gcd mod partial nabla in notin forall exists approx subset supset').split(' '))
const symbols=new Map(Object.entries({
  '->':'rightarrow','<-':'leftarrow','=>':'Rightarrow','<=>':'Leftrightarrow','<->':'leftrightarrow',
  '<=':'le','>=':'ge','!=':'ne','+-':'pm','-+':'mp','*':'ast','...':'ldots',infinity:'infty','oo':'infty',
  times:'times','dot':'cdot','dots.h':'ldots','dots.v':'vdots','dots.down':'ddots',union:'cup',inter:'cap',
  '→':'rightarrow','∞':'infty','×':'times','≤':'le','≥':'ge','≠':'ne','±':'pm','∑':'sum','∫':'int','·':'cdot',
}))
const operators=new Set(['+','-','=','<','>',':','|','*','->','<-','=>','<=>','<->','<=','>=','!=','+-','-+'])
const scanner=/\s+|[A-Za-z]+(?:\.[A-Za-z]+)*|\d+(?:\.\d+)?|<=>|<->|<=|>=|!=|->|<-|=>|\+-|-\+|\.{3}|./gsu
type Term={tex:string,group?:string}
function typst(source:string){
  const tokens=Array.from(source.matchAll(scanner),m=>m[0]).filter(s=>s.trim())
  let index=0,depth=0
  function invalid():never{throw Error('无法识别 Typst 数学式。请检查括号和参数，或改用 TeX。')}
  if(source.includes('**'))invalid()
  const next=()=>tokens[index]
  function group(name:string):string{
    if(++depth>40||tokens[index++]!=='(')invalid()
    const rows:string[][]=[[]]
    do{
      const row=rows[rows.length-1]
      row.push(sequence())
      const end=tokens[index++]
      if(end===')')break
      if(end===';'&&name==='mat')rows.push([])
      else if(end!==',')invalid()
    }while(true)
    depth--
    const args=rows[0]
    if(!name)return args.join(',')
    if(name==='vec')return '\\begin{pmatrix}'+args.join('\\\\')+'\\end{pmatrix}'
    if(name==='mat'){
      if(rows.some(r=>r.length!==args.length))invalid()
      return '\\begin{pmatrix}'+rows.map(r=>r.join('&')).join('\\\\')+'\\end{pmatrix}'
    }
    if(args.length===2){
      if(name==='frac'||name==='binom')return '\\'+name+'{'+args[0]+'}{'+args[1]+'}'
      if(name==='root')return '\\sqrt['+args[0]+']{'+args[1]+'}'
    }
    if(args.length!==1)invalid()
    const a=args[0]
    if(['sqrt','hat','bar','tilde','overline','underline','arrow'].includes(name))
      return '\\'+(name==='arrow'?'vec':name)+'{'+a+'}'
    if(name==='abs')return '\\left|'+a+'\\right|'
    if(name==='norm')return '\\left\\|'+a+'\\right\\|'
    return invalid()
  }
  function atom():Term{
    const t=next()
    if(t==='('){
      const inner=group('')
      return {tex:'\\left('+inner+'\\right)',group:inner}
    }
    index++
    if(!t)invalid()
    if(/^(?:[a-zA-Z]|\d+(?:\.\d+)?|[+\-=<>:|!'])$/.test(t))return {tex:t}
    if(symbols.has(t)||names.has(t))return {tex:'\\'+(symbols.get(t)??t)+' '}
    if(/^(NN|ZZ|RR|CC|QQ)$/.test(t))return {tex:'\\mathbb{'+t[0]+'}'}
    if(/^[\u0391-\u03a9\u03b1-\u03c9]$/.test(t))return {tex:t}
    if(/^[a-z]+$/.test(t)&&next()==='(')return {tex:group(t)}
    return invalid()
  }
  function scripted():Term{
    let item=atom()
    const seen=new Set<string>()
    while(next()==='_'||next()==='^'){
      const marker=tokens[index++]
      if(seen.has(marker)||operators.has(next()))invalid()
      seen.add(marker)
      const value=atom()
      item={tex:item.tex+marker+'{'+(value.group??value.tex)+'}'}
    }
    return item
  }
  function sequence(){
    let value=''
    while(index<tokens.length&&![')',',',';'].includes(next())){
      const operator=operators.has(next())
      let item=scripted()
      while(next()==='/'){
        index++
        if(operator||operators.has(next()))invalid()
        const denominator=scripted()
        item={tex:'\\frac{'+(item.group??item.tex)+'}{'+(denominator.group??denominator.tex)+'}'}
      }
      value+=item.tex
      if(value.length>4096)invalid()
    }
    if(!value)invalid()
    return value
  }
  const tex=sequence()
  if(index!==tokens.length)invalid()
  return tex.trim()
}

/** The editor, incoming AI results and publication use the very same conversion. */
export function formulaInput(input:FormulaInput,display:boolean){
  const raw=input.expression
  if(!raw.trim()||raw.length>4096||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw))
    throw Error('请填写一条不超过 4096 字的公式。')
  const text=raw.trim()
  const expr=input.syntax==='typst'?typst(text.startsWith('$')&&text.endsWith('$')?text.slice(1,-1):text):text
  const expression=displayExpression(expr)
  const tex=expression&&(textFormula(expression)?.tex??expression)
  if(!tex||/(?<!\\)%/.test(tex))throw Error('请检查公式定界符、括号和长度。')
  return {...input,tex,graphic:renderFormula(tex,display)}
}
