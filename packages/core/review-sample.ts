import {spanFromUtf16} from '../contracts/index.ts'
import type {Annotation,Project} from '../contracts/model.ts'

export const sample={
  project_id:'9e45a7da-8972-4865-8dcd-1929e6497c69',
  document_id:'e6bf135d-441f-4010-abeb-5efa97cdf84e',
  name:'潮汐笔记 · 审校样例',
  segments:[
    {segment_id:'8169c7b0-5cb3-4e6e-9f46-ac1ce003ef35',node_id:'7a6990db-2d8c-4dd0-a65b-e8a3a5b68a4c',
      source_text:'The tide need not turn at noon.',draft:'潮水一定会在正午转向。',final:'潮水未必会在正午转向。',
      quote:'一定',hint:'need not',comment:'这里是肯定，还是说不一定？请核对原文的否定范围。',
      why:'need not 表示并非必然。把“一定”改为“未必”，保留原文的语气。'},
    {segment_id:'2c07e6b2-e75c-489c-a413-8bcfddbba6f6',node_id:'73d69943-ec91-4100-9629-e2676dcf83ff',
      source_text:'Newton read the scale and recorded 3.14 metres.',draft:'Newton看了看秤,记下了3.14米。',
      final:'Newton 读出刻度，记下了 3.14 米。',quote:'秤',hint:'the scale',
      comment:'这里在记录潮位，scale 指的是秤，还是水尺上的刻度？',
      why:'原文读数以米为单位，结合潮位语境，scale 译为“刻度”更合适。'},
    {segment_id:'749f9fad-e662-4685-8de8-41dc20d37504',node_id:'64a767ba-22ce-4597-8274-39e91f40bf2e',
      source_text:'They stayed on the pier.',draft:'他们留在码头上。',final:'他们留在码头上。',
      quote:'他们',hint:'They',comment:'能否补全他们的姓名？',
      why:'They 没有指明具体姓名。本段缺少足够证据，请结合前文核实。'},
    {segment_id:'c821b038-e688-4dae-b39f-b3592d5d1517',node_id:'aa971000-7336-4126-a105-3c854618a505',
      source_text:'One by one, the lights went out.',draft:'',final:'灯一盏接一盏地熄灭了。',
      quote:'',hint:'One by one',comment:'',why:'保留逐盏熄灭的顺序。'},
  ],
}

export function sampleNotes(p:Project):Annotation[]{
  const keys=['27ff8971-7d2a-4dd3-ae34-083c9aeb341f','5200a9a8-306d-488b-9945-13ee381ba45d','cfd11678-9c9c-4737-b808-0ea3f6b2ba83']
  return sample.segments.slice(0,3).map((r,i)=>{
    const from=r.draft.indexOf(r.quote)
    return {annotation_id:keys[i],version:1,project_id:p.project_id,document_id:p.document_id,base_revision:1,
      author_id:'sample',status:'open',body:r.comment,
      spans:[{segment_id:r.segment_id,text_layer:'target',layer_version:1,source_version:1,
        ...spanFromUtf16(r.draft,from,from+r.quote.length)}]}
  })
}
