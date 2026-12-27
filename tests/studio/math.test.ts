import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import seed from '../fixtures/case.json' with {type:'json'}
import {displayExpression,notation} from '../../packages/math/notation.ts'
import {renderFormula} from '../../packages/math/renderer.ts'
import {textFormula,readingText} from '../../packages/math/unicode.ts'
import {proofCopy,sampleText,example} from '../../packages/ui/studio/example.ts'
import {fromText,applyBook} from '../../packages/core/rules/book.ts'

test('simple math becomes complete Unicode or stays on the existing renderer',()=>{
  for(const [input,unicode] of [
    ['a^2+b^2=c^2','a²+b²=c²'],['x_{12}-10^{-3}','x₁₂−10⁻³'],['x_i^2+y_n','xᵢ²+yₙ'],
    ['SO_4^{2-}','SO₄²⁻'],['Fe^{3+}','Fe³⁺'],
    ['\\alpha \\leq \\pi','α ≤ π'],['a \\times b \\pm 2','a × b ± 2'],['E=mc^2','E=mc²'],
    ['CO2','CO2'],['f(x)=x^2+1','f(x)=x²+1'],["h'=h+0.12","h′=h+0.12"],["f''(x)","f″(x)"]
  ])assert.deepEqual(textFormula(input),{kind:'math',unicode})
  for(const bad of ['','x^12','x^2^3','x_{k+1}','x^{ab}','{x+y}^2','[a)','a^','_2','x^^5cinput',
    '\\frac{1}{2}','\\sqrt{x}','\\input{a}','\\href{x}{y}','\\mathbf{F}','\\alphaBeta','\\text{H2O}',
    '\\begin{matrix}a&b\\end{matrix}', 'a'.repeat(161)])assert.equal(textFormula(bad),undefined,bad)
  assert.equal(readingText('型号 CO2，价格 $12，$x^2$ 和 $\\frac{1}{2}$。'),'型号 CO2，价格 $12，x² 和 $\\frac{1}{2}$。')
})

test('explicit chemistry keeps stoichiometry, charges and isotopes apart from mathematical indices',()=>{
  for(const [input,unicode] of [
    ['H2O','H₂O'],['Ca(OH)2','Ca(OH)₂'],['SO4^2-','SO₄²⁻'],['Fe^{3+}','Fe³⁺'],['^14C','¹⁴C'],
    ['CuSO4·5H2O','CuSO₄·5H₂O'],['2H2 + O2 -> 2H2O','2H₂ + O₂ → 2H₂O'],
    ['Na^+ + Cl^- -> NaCl','Na⁺ + Cl⁻ → NaCl'],['N2 + 3H2 <=> 2NH3','N₂ + 3H₂ ⇌ 2NH₃']
  ]){
    const result=textFormula('\\ce{'+input+'}')
    assert.equal(result?.kind,'chemistry',input)
    assert.equal(result?.unicode,unicode,input)
    assert.ok(result?.tex)
    assert.match(result.tex,/\\mathrm\{/)
    assert.doesNotMatch(result.tex,/\\ce\b/)
  }
  for(const [input,unicode] of [['\\mathrm{H}_{2}\\mathrm{O}','H₂O'],
    ['\\mathrm{H_2O}','H₂O'],['\\mathrm{C_6H_{12}O_6}','C₆H₁₂O₆'],
    ['\\mathrm{SO_4^{2-}}','SO₄²⁻'],
    ['2\\mathrm{H}_{2}+\\mathrm{O}_{2}\\rightarrow 2\\mathrm{H}_{2}\\mathrm{O}','2H₂ + O₂ → 2H₂O']]){
    assert.deepEqual(textFormula(input),{kind:'chemistry',unicode})
  }
  for(const invalid of ['SO42-','Xx2','H0','H(OH','H()2','2.5O','H2 +','H2 ->','\\input{x}','H2{}','x^2']){
    assert.equal(textFormula('\\ce{'+invalid+'}'),undefined,invalid)
  }
  assert.equal(textFormula('\\mathrm{m}'),undefined)
  assert.equal(textFormula('\\mathrm{CO2}'),undefined) // a baseline digit must stay a baseline digit
  assert.equal(readingText('CO2 与 H2O，$\\ce{CO2}$，$H_2O$。'),'CO2 与 H2O，CO₂，H₂O。')
})

test('standalone formulas distinguish escaped row breaks, currency and nested delimiters',()=>{
  const body=String.raw`\begin{matrix}a\\[2pt]b\end{matrix}`
  for(const value of [body,'$$'+body+'$$','\\['+body+'\\]', ' \\('+body+'\\) ', '$'+body+'$']){
    assert.equal(displayExpression(value),body)
    assert.ok(renderFormula(displayExpression(value)!,true).height>0)
  }
  assert.equal(displayExpression('x+\\$'),'x+\\$')
  for(const value of ['x\\\\$', '$x$ $$b$$','\\[x\\[y\\]\\]', 'x\\', '\\(x\\]\\)','x\\\\\\[2pt]',
    body.replace('[2pt]','*[13pt]'),body.replace('[2pt]',' * [9cm]'),
    body.replace('2pt','13pt'),body.replace('2pt','2em'),body.replace('2pt','\\input{x}')])
    assert.equal(displayExpression(value),undefined,value)
})

test('both math delimiter styles, multiline equations and code boundaries agree',()=>{
  const body='价格 $12 与 $15。`$x$` 和 https://example.org/a$b$c ，保留 \\$3。'
  assert.deepEqual(notation(body),[{text:body}])
  const tokens=notation('示例 $ x+1 $，\\(b\\)；$$\na+b\n$$ 和 \\[c\\]。')
  assert.deepEqual(tokens.flatMap(t=>'expression' in t?[[t.expression,t.display]]:[]),
    [['x+1',false],['b',false],['a+b',true],['c',true]])
  const raw=fromText(sampleText,'潮汐',randomUUID)
  const {book}=applyBook(raw,example().settings.rules)
  assert.equal(raw.chapters.length,3)
  const math=(book:typeof raw)=>book.chapters.flatMap(c=>c.blocks.flatMap(b=>
    b.inline.flatMap(part=>notation(part.text??'').flatMap(m=>'source' in m?[m.source]:[]))))
  assert.equal(math(raw).length,6)
  assert.deepEqual(math(book),math(raw))
})

test('the abstract algebra sample can resolve its own math token without inventing any other resource',()=>{
  const token='⟦AT:math:m01⟧'
  assert.equal(proofCopy(seed.project_id,token),'\\(f(x)=x^2+1\\)')
  assert.equal(proofCopy(randomUUID(),token),token)
  assert.equal(proofCopy(seed.project_id,'⟦AT:math:m02⟧'),'⟦AT:math:m02⟧')
})
test('offline math gives independent paths and measured baselines, never loads extensions or script',()=>{
  for (const text of ['f(x, y)',String.raw`\int_0^1 x^2\,dx`,String.raw`\sqrt{a^2+b^2}`,
    String.raw`\begin{pmatrix}a&b\\c&d\end{pmatrix}`,String.raw`\frac{1}{2}\,\mathrm{m}`]){
    const graphic=renderFormula(text,true)
    assert.match(graphic.svg,/<path /)
    assert.doesNotMatch(graphic.svg,/<use\b|href=|<script|<foreignObject/)
    assert.doesNotMatch(graphic.alt,/mathrm|\\\\|frac/)
    assert.ok(graphic.width>0 && graphic.height>0 && Number.isFinite(graphic.baseline))
  }
  for (const text of ['\\input{local}','\\href{https://example.invalid}{x}','\\def\\bad{1}',
    '\\require{color}','\\write18{example}','\\madeUpOperator{4}','\\frac{a}', 'x'.repeat(4097)])
    assert.throws(()=>renderFormula(text,false))
  assert.equal(renderFormula('x^2',false).alt,'x²')
})

test('display closers with punctuation preserve surrounding words and later chapters',()=>{
  const body=String.raw`# 测速 $v$
## $x$
$$x^2$$。
\[a\]，后文
$$
x+2
$$。结尾
# 下一章
书价 $12 每册，记作 $p(t, x)$。`
  const raw=fromText(body,'记录',randomUUID)
  assert.equal(raw.chapters.length,2)
  assert.deepEqual(raw.chapters[0].blocks.map(b=>b.kind),['heading','paragraph','paragraph','paragraph'])
  const {book}=applyBook(raw,example().settings.rules)
  const expressions=book.chapters.flatMap(c=>[c.title,...c.blocks.map(b=>b.inline[0].text!)]).flatMap(text=>
    notation(text).flatMap(v=>'expression' in v?[v.expression]:[]))
  assert.deepEqual(expressions,['v','x','x^2','a','x+2','p(t, x)'])
  assert.match(book.chapters[0].blocks[2].inline[0].text!,/后文/)
  assert.match(book.chapters[0].blocks[3].inline[0].text!,/结尾/)
  assert.equal(book.chapters[1].title,'下一章')
})

test('currency never consumes the following math opener during formatting or rendering',()=>{
  for(const prose of ['Cost $12 per book. Formula ','Cost $12 a book. Formula ','票价 $12元，公式为','Cost $12.50. Formula ',
    'Discount $12, final price $15, then ','$3.00 and $4.00. ','金额 $12，']){
    const text=prose+'$f(x,y)=x+1$.'
    assert.deepEqual(notation(text),[{text:prose},{source:'$f(x,y)=x+1$',display:false,expression:'f(x,y)=x+1'},{text:'.'}])
    const input=fromText(text,'试算',randomUUID)
    const out=applyBook(input,example().settings.rules).book
    const actual=notation(out.chapters[0].blocks[0].inline[0].text!)
    assert.deepEqual(actual.flatMap(v=>'expression'in v?[v.expression]:[]),['f(x,y)=x+1'])
  }
  assert.deepEqual(notation('Cost $12 per book. Formula $x+1$.').map(v=>'text'in v?v.text:v.expression),
    ['Cost $12 per book. Formula ','x+1','.'])
  for(const expression of ['2 xy','1, 2, 3','2x+1','12','2 x','12.50']){
    const line='$'+expression+'$ and $z$'
    assert.deepEqual(notation(line).flatMap(v=>'expression'in v?[v.expression]:[]),[expression,'z'])
    const raw=fromText(line,'行内公式',randomUUID)
    const changed=applyBook(raw,example().settings.rules).book.chapters[0].blocks[0].inline[0].text!
    assert.deepEqual(notation(changed).flatMap(v=>'expression'in v?[v.expression]:[]),[expression,'z'])
  }
  assert.deepEqual(notation('$2x+1$ 及 $2 x$').flatMap(v=>'expression'in v?[v.expression]:[]),['2x+1','2 x'])
})
