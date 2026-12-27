import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'

/** Owned by the DSH process itself. A surviving child must not let a replacement
 * host recover its running jobs, even if the separate profile launcher died. */
export function reserveProjects(root:string) {
  const lease = new DatabaseSync(join(root,'executor-lock.sqlite'))
  try {
    lease.exec('BEGIN EXCLUSIVE')
    return ()=>{if(lease.isOpen) lease.close()}
  } catch (error) {
    lease.close()
    if ((error as {errcode?:number}).errcode===5) throw Error('项目仍由其他宿主管理，请先退出该实例。')
    throw error
  }
}
