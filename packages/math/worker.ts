import {readFileSync,writeFileSync} from 'node:fs'
import {notation} from './notation.ts'
import {renderFormula,type Graphic} from './renderer.ts'
import {textFormula,type TextFormula} from './unicode.ts'

// A short-lived, offline process. Fixed filenames in a private job scratch directory.
const input:string[]=JSON.parse(readFileSync('input.json','utf8'))
const graphics:((Graphic|TextFormula)&{source:string,display:boolean})[]=[]
const saved=new Map<string,number>()
let volume=0
const parts=input.map(text=>{
  try {
    const row=notation(text).map(item=>{
      if ('text' in item) return item
      const key=item.source
      if (!saved.has(key)){
        const graphic=textFormula(item.expression)??renderFormula(item.expression,item.display)
        volume+='svg' in graphic?graphic.svg.length:graphic.unicode.length
        if (volume>48000000) throw Error('too many formulas')
        saved.set(key,graphics.length)
        graphics.push({...graphic,source:item.source,display:item.display})
      }
      return {formula:saved.get(key)}
    })
    if (row.some(p=>'text' in p && /(?:\$\$|\\\[|\\\]|\\\(|\\\))/.test(p.text.replace(/`[^`]*`/g,'')))) return null
    return row
  } catch {return null}
})
writeFileSync('result.json',JSON.stringify({parts,graphics}),{flag:'wx'})
