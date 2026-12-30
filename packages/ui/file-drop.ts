import {createContext,useContext,useState,type DragEvent} from 'react'

const hostType='application/x-dsh-file'
export const FileDragReader=createContext<((data:DataTransfer)=>File|undefined)|undefined>(undefined)

// The host can expose only types or items during protected drag events.
// A text drag (including a path) is never permission to open a local file.
function files(e:DragEvent){
  const data=e.dataTransfer
  return !!data&&(Array.from(data.types).some(type=>type==='Files'||type===hostType)||
    data.files.length>0||Array.from(data.items).some(item=>item.kind==='file'))
}
function boundary(e:DragEvent){
  if(!files(e))return
  if(e.type==='dragover'&&!e.defaultPrevented)e.dataTransfer.dropEffect='none'
  e.preventDefault()
  e.stopPropagation()
}
export const panelFileEvents={onDragEnter:boundary,onDragOver:boundary,onDragLeave:boundary,onDrop:boundary}

export function useFileDrop(accept:(file:File)=>void,disabled=false){
  const hostFile=useContext(FileDragReader)
  const [over,setOver]=useState(false)
  const [problem,warn]=useState('')
  // Claim a file at its drop zone before a nested button or the outer
  // panel can reject it. The document's chat listener must never get it.
  function hover(e:DragEvent){
    if(!files(e))return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect=disabled?'none':'copy'
    setOver(!disabled)
  }
  return {over,problem,events:{
    onDragEnterCapture:hover,onDragOverCapture:hover,
    onDragLeave(e:DragEvent){
      if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false)
    },
    onDropCapture(e:DragEvent){
      setOver(false)
      if(!files(e))return
      e.preventDefault()
      e.stopPropagation()
      if(disabled)return
      const data=e.dataTransfer
      const entries=Array.from(data.items).filter(item=>item.kind==='file')
      let file:File|undefined
      try{
        if(data.files.length>1||entries.length>1||entries[0]?.webkitGetAsEntry?.()?.isDirectory){
          warn('请一次拖入一个文件。项目文件夹请从导入页选择。')
          return
        }
        file=data.files[0]??entries[0]?.getAsFile()??(Array.from(data.types).includes(hostType)?hostFile?.(data):undefined)
      }catch{/* A protected entry may be unreadable in the embedded browser. */}
      if(!file){warn('没有读到文件，请重新拖入或点击选择。');return}
      warn('')
      accept(file)
    }
  }}
}
