export function getLocal(key:string) {
  try {return sessionStorage.getItem('dwt:' + key)} catch {return null}
}
export function setLocal(key:string, value:string) {
  try {
    if (value) sessionStorage.setItem('dwt:' + key, value)
    else sessionStorage.removeItem('dwt:' + key)
    return true
  } catch {return false}
}
