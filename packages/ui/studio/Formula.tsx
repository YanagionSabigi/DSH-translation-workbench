import React from 'react'
import {notation} from '../../math/notation.ts'
import {renderFormula} from '../../math/renderer.ts'
import {textFormula} from '../../math/unicode.ts'

// A reviewer needs to see the actual proposed notation, including the source
// if typesetting fails. Keep the reading view's compact EPUB substitutions.
export const FormulaText=React.memo(function FormulaText({text,proof=false}:{text:string,proof?:boolean}){
  return <>{notation(text).map((part,index)=>{
    if ('text' in part) return part.text
    try {
      const plain=textFormula(part.expression)
      if(plain&&!proof)return <span key={index} className={part.display?'s-equation':'s-text-formula'}
        data-kind={plain.kind} title={plain.kind==='chemistry'?'化学式 · EPUB 文字':'数学式 · EPUB 文字'}>{plain.unicode}</span>
      const {svg,width,height,baseline,alt}=renderFormula(plain?.tex??part.expression,part.display)
      const graphic=<img className="s-formula" alt={alt} title={proof?part.source:undefined}
        src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}
        style={{width:width+'em',height:'auto',maxWidth:'100%',aspectRatio:width/height,
          verticalAlign:part.display?'middle':baseline+'em'}}/>
      return part.display?<span key={index} className="s-equation">{graphic}</span>:
        <React.Fragment key={index}>{graphic}</React.Fragment>
    } catch {
      if(proof)return <code key={index} className="warn" title="公式未能排版，请核对源码">{part.source}</code>
      return <span key={index} className="warn" title="请检查数学符号和命令">〔公式待核对〕</span>
    }
  })}</>
})
