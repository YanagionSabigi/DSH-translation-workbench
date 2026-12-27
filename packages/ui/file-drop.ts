import {useState,type DragEvent} from 'react'

// Harness listens on document, including the events *before* drop. Let the
// target handle its own copy, then fence only external files at the panel.
function files(e:DragEvent){
  const data=e.dataTransfer
  return !!data&&(Array.from(data.types).includes('Files')||data.files.length>0)
}
function boundary(e:DragEvent){
  if(!files(e))return
  if(e.type==='dragover'&&!e.defaultPrevented)e.dataTransfer.dropEffect='none'
  e.preventDefault()
  e.stopPropagation()
}
export const panelFileEvents={onDragEnter:boundary,onDragOver:boundary,onDragLeave:boundary,onDrop:boundary}

export function useFileDrop(accept:(file:File)=>void,disabled=false){
  const [over,setOver]=useState(false)
  const [problem,warn]=useState('')
  function hover(e:DragEvent){
    if(!files(e))return
    e.preventDefault()
    e.dataTransfer.dropEffect=disabled?'none':'copy'
    setOver(!disabled)
  }
  return {over,problem,events:{
    onDragEnter:hover,onDragOver:hover,
    onDragLeave(e:DragEvent){
      if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false)
    },
    onDrop(e:DragEvent){
      setOver(false)
      if(!files(e))return
      e.preventDefault()
      e.stopPropagation()
      if(disabled)return
      const data=e.dataTransfer
      if(data.files.length!==1||Array.from(data.items).some(item=>item.webkitGetAsEntry?.()?.isDirectory)){
        warn('请一次拖入一个文件。项目文件夹请从导入页选择。')
        return
      }
      warn('')
      accept(data.files[0])
    }
  }}
}
