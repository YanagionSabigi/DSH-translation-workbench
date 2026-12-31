import {lstatSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {DatabaseSync} from 'node:sqlite'
import {ensure} from '../../contracts/index.ts'
import type {Action} from '../../contracts/flow.ts'
import {isTemplateLogo} from './bundled.ts'
import {child,type ProjectShelf} from './shelf.ts'

type Target=Action<'archive'>['target']
type Flags={hasProduct?:boolean,archived?:boolean,sample?:boolean}
const projectKey=(name:string|undefined,fallback:string)=>name?'folder:'+name:fallback
const ignored=/^(?:[.~]|试译|选页试译|试读|预览|样章|样张|临时|(?:preview|sample|trial|temp|tmp)(?:[ ._-]|$))|(?:试读版|试译版|预览版|[._ -](?:preview|sample|trial|tmp))(?=\.|$)/i
const support=/^(?:media|assets|images|fonts|node_modules|__pycache__|ocr|原图|图片|插图|封面|素材|校验|报告|证据|重绘|候选)$/i
const attachment=/(?:报告|校验|核查|封面|预览|[._ -]report|^report|^cover|^assets|^media|^images|^图片|^素材)(?:[._ -]\d+)?\.[^.]+$/i

// Only look inside 成品. Do not crawl the source tree or read entire books on
// sidebar refresh. Never follow links. The flag controls a link, not approval.
function published(shelf:ProjectShelf,name:string){
  let left=20000
  function visit(dir:string,depth:number):boolean{
    for(const item of readdirSync(dir,{withFileTypes:true})){
      if(--left<0)return false
      const file=item.name
      if(ignored.test(file))continue
      try{
        if(item.isDirectory()&&depth>0&&!support.test(file)){
          if(visit(child(dir,file),depth-1))return true
        }else if(item.isFile()&&/\.(?:epub|pdf|tex|zip)$/i.test(file)&&!attachment.test(file)){
          const path=join(dir,file),stat=lstatSync(path)
          if(stat.isFile()&&stat.nlink===1&&stat.size>0&&!isTemplateLogo(path,file,stat.size))return true
        }
      }catch{/* An inaccessible or changing entry does not hide other editions. */}
    }
    return false
  }
  try{
    const root=shelf.productRoot(name)
    return !!root&&visit(root,4)
  }catch{return false}
}

// Archive the project, not a transient PDF upload or a particular cache
// version. An unbound legacy project still has its own persistent record id.
export class ProjectList{
  private db:DatabaseSync
  private shelf?:ProjectShelf
  constructor(db:DatabaseSync,shelf?:ProjectShelf){
    this.db=db
    this.shelf=shelf
    db.exec('CREATE TABLE IF NOT EXISTS project_archives(project TEXT PRIMARY KEY)')
    // A legacy project can be archived before its first workspace export.
    // Transfer that decision atomically with the first binding, even for PDFs.
    if(shelf)db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS bind_project_archive
      AFTER INSERT ON workspace_books WHEN NEW.kind IN ('book','pdf') AND
        EXISTS(SELECT 1 FROM project_archives WHERE project=NEW.kind||':'||NEW.id)
      BEGIN
        INSERT OR IGNORE INTO project_archives VALUES('folder:'||NEW.name);
        DELETE FROM project_archives WHERE project=NEW.kind||':'||NEW.id;
      END`)
  }
  archive({kind,id}:Target,archived:boolean){
    if(kind==='indexed')ensure(this.shelf,'STALE','请先打开当前工作区。')
    else{
      const sql=kind==='pdf'?'SELECT 1 FROM editions WHERE id=?':'SELECT 1 FROM flow_projects WHERE id=?'
      ensure(this.db.prepare(sql).get(id),'STALE','项目已变化，请刷新项目列表。')
    }
    const name=this.shelf?.projectName(kind,id)
    const key=projectKey(name,kind+':'+id)
    this.db.prepare(archived?'INSERT OR IGNORE INTO project_archives VALUES(?)':
      'DELETE FROM project_archives WHERE project=?').run(key)
    return {archived}
  }
  private flags(){
    const archived=new Set(this.db.prepare('SELECT project FROM project_archives').all().map(r=>r.project))
    const products=new Map<string,boolean>()
    return (row:Flags,name:string|undefined,fallback:string)=>{
      if(archived.has(projectKey(name,fallback)))row.archived=true
      if(name&&this.shelf&&!row.sample&&!row.hasProduct){
        if(!products.has(name))products.set(name,published(this.shelf,name))
        if(products.get(name))row.hasProduct=true
      }
    }
  }
  indexed(){
    const items=this.shelf?.list()??[],mark=this.flags()
    for(const item of items)mark(item,item.title,'indexed:'+item.key)
    return items
  }
  mark<T extends Flags&{id:string}>(kind:'book'|'pdf',rows:T[]){
    const mark=this.flags()
    for(const row of rows)mark(row,this.shelf?.projectName(kind,row.id),kind+':'+row.id)
    return rows
  }
}
