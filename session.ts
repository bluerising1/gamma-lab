import {openingSpots} from './options'

export type Run={seed:number,minutes:number}
const key='gamma-lab:simulation:v1'
export function bookmarks():Run[]{
  try{
    const runs=JSON.parse(localStorage.getItem(key)??'[]')
    return runs.filter((r:Run)=>Number.isSafeInteger(r.seed)&&Number.isInteger(r.minutes)&&r.minutes>0&&r.minutes<=375).slice(0,30)
  }catch{return []}
}
export function saveRun(run:Run){
  const saved=bookmarks()
  const minutes=Math.max(run.minutes,saved.find(r=>r.seed===run.seed)?.minutes??0)
  const list=[{seed:run.seed,minutes},...saved.filter(r=>r.seed!==run.seed)].sort((a,b)=>b.seed-a.seed).slice(0,30)
  localStorage.setItem(key,JSON.stringify(list))
  return list
}

// A versioned seed is enough to reconstruct the synthetic session without storing credentials or broker data.
export function pathFor(seed:number,index:number){
  let state=(seed^(Math.imul(index+1,2654435761)))>>>0
  function random(){
    state=(Math.imul(1664525,state)+1013904223)>>>0
    return state/4294967296
  }
  let close=openingSpots[index]
  return Array.from({length:375},(_,i)=>{
    const open=close
    const move=(random()-.49)*.0018
    close=open*(1+move+(random()-.5)*.0007)
    return {time:Date.UTC(2026,0,1,3,45)/1000+i*60,open,close,
      high:Math.max(open,close)+open*random()*.0005,
      low:Math.min(open,close)-open*random()*.0005}
  })
}
export const timeOf=(minute:number)=>{
  const total=555+minute-1
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0')
}
