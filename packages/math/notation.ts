/** Shared notation for the on-screen proof and both publication backends. */
export type Notation={text:string}|{expression:string,source:string,display:boolean}
// Both the rules pass and the renderer must skip currency before pairing $.
// A price followed by prose must not consume the next formula's opening marker.
// Tight delimiters close only after non-space content. Also allow $ x $
// when padded on both sides. A price before a new opener must leave that
// opener available, even if the prose contains an article or punctuation.
export const inlineDollar=/(?<!\\)\$(?!\$|\d+(?:[,.]\d+)*(?:[，。！？、；：]|\p{Script=Han}))(?:(?![ \t])(?:[^\n$`\\]|\\[^\n])+(?<!\s)\$(?!\d)|(?=[ \t])(?:[^\n$`\\]|\\[^\n])+(?<=[ \t])\$(?![\dA-Za-z\\{]))/u
const special=/(?<!\\)(?:`[^`\n]*`|https?:\/\/[^\s，。；！？]+|⟦AT:math:[^⟦⟧\n]+⟧|\\\((.+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)(?<!\\)\$\$|\$\s*\n([^$]+?)\n\s*\$)/u
const tokens=new RegExp(special.source+'|('+inlineDollar.source+')','gu')
export function notation(text:string):Notation[]{
  const parts:Notation[]=[]
  let at=0
  for(const match of text.matchAll(tokens)){
    const [source,inline,bracket,double,multiline,single]=match
    if (source.startsWith('`') || source.startsWith('http')) continue
    const expression=(inline??bracket??double??multiline??single?.slice(1,-1)??'').trim()
    // Two adjacent prices or escaped currency must remain prose.
    if(single!==undefined && (!expression || /^\d+(?:\.\d+)?\s+(and|or|to|至|或|和)\s*$/i.test(expression)))continue
    if (at<match.index) parts.push({text:text.slice(at,match.index)})
    parts.push({source,expression,display:!!(bracket||double||multiline)})
    at=match.index+source.length
  }
  if (at<text.length) parts.push({text:text.slice(at)})
  return parts
}

/** Extract one outer pair independently of validation. A malformed formula
 * from an old book must still be editable without acquiring two wrappers. */
export function standaloneBody(value:string){
  const raw=value.trim()
  for(const [left,right] of [['\\[','\\]'],['\\(','\\)'],['$$','$$'],['$','$']])
    if(raw.startsWith(left)&&raw.endsWith(right)&&raw.length>=left.length+right.length)
      return raw.slice(left.length,-right.length).trim()
  return raw
}

/** A transcribed formula may be bare or delimited. Consume each escaped
 * character once so a matrix row break followed by [2pt] isn't a new \[.
 * The native exporter validates the full TeX subset independently. */
export function displayExpression(value:string){
  const body=standaloneBody(value)
  if(!body||body.length>4096||body.includes('^^'))return
  let depth=0
  for(const match of body.matchAll(/\\.|[{}$\\]/gs)){
    const token=match[0]
    if(token==='$'||token==='\\'||/^\\[\[\]()]$/.test(token))return
    if(token==='\\\\'){
      const tail=body.slice(match.index+2).trimStart()
      if(tail.startsWith('*'))return // TeX can also parse a row gap after a starred break.
      if(tail.startsWith('[')){
        const gap=tail.match(/^\[ *(\d{1,2}(?:\.\d{1,2})?) *(pt|em|ex) *\]/)
        if(!gap||Number(gap[1])>(gap[2]==='pt'?12:gap[2]==='em'?1:2))return
      }
    }
    if(token==='{')depth++
    if(token==='}')depth--
    if(depth<0||depth>52)return
  }
  if(!depth)return body
}
