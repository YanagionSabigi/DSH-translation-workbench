import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formulaInput} from '../../packages/math/formula-input.ts'

test('the formula editor previews the same TeX used for the publication copy',()=>{
  for(const [syntax,expression,expected] of [
    ['tex','\\[\\frac{x}{y}\\]','\\frac{x}{y}'],
    ['typst','$ frac(1, sqrt(2)) $','\\frac{1}{\\sqrt{2}}'],
    ['typst','(a + b) / (c - d)','\\frac{a+b}{c-d}'],
    ['typst','sum_(i=1)^n x_i^2','\\sum_{i=1}^{n}x_{i}^{2}'],
    ['typst','x^(2 i) <= alpha + pi','x^{2i}\\le\\alpha+\\pi'],
    ['typst','mat(1,2;3,4)','\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}'],
    ['typst','vec(1,2)','\\begin{pmatrix}1\\\\2\\end{pmatrix}'],
    ['typst','sqrt(a^2+b^2)','\\sqrt{a^{2}+b^{2}}'],
    ['typst','frac(a, b) + beta x','\\frac{a}{b}+\\betax'],
  ] as const){
    const output=formulaInput({syntax,expression},true)
    assert.equal(output.tex.replaceAll(' ',''),expected)
    assert.match(output.graphic.svg,/^<svg/)
    assert.equal(output.expression,expression)
  }
})
test('no evaluation of Typst scripts, unknown constructs or invalid TeX',()=>{
  for(const expression of ['#read("private")','a /','a//b','x_y_z','frac(a)','a ** 2','sum_(i=1','unknown(x)','\\input{a}','x^{',' '.repeat(4200)+'a','x#foo','mat(x;y,z)','('.repeat(200)+'x'+')'.repeat(200)]){
    assert.throws(()=>formulaInput({syntax:'typst',expression},false),/Typst|公式/)
  }
  for(const expression of ['\\input{a}','x{','\\newcommand{\\foo}{z}','\\notacommand','$$x$$ $$y$$','a%evil','\\[\\]']){
    assert.throws(()=>formulaInput({syntax:'tex',expression},true))
  }
})
