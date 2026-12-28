import type {PriceFrame as Minute} from './liveGamma'

export type Point={x:number,y:number}
export function profile(frame:Minute,scale=1){
  const step=Math.min(...frame.rows.slice(1).map((r,i)=>r.strike-frame.rows[i].strike))
  const radius=step*20/scale
  const low=frame.atm-radius
  const high=frame.atm+radius
  const points:Point[]=[]
  const roots:Point[]=[]
  let prior:Point|undefined
  for(let i=0;i<=400;i++){
    const x=low+2*radius*i/400
    const y=frame.rows.reduce((sum,row)=>sum+row.shocked(x),0)
    if(prior && prior.y*y<0){
      let a=prior.x,b=x
      for(let j=0;j<25;j++){
        const mid=(a+b)/2
        const value=frame.rows.reduce((sum,row)=>sum+row.shocked(mid),0)
        if(value*prior.y>0)a=mid
        else b=mid
      }
      const root={x:(a+b)/2,y:0}
      roots.push(root)
      points.push(root)
    }
    const point={x,y}
    if(y!==0) prior=point
    points.push(point)
  }
  const peak=points.reduce((a,b)=>a.y>b.y?a:b)
  const trough=points.reduce((a,b)=>a.y<b.y?a:b)
  const flip=roots.reduce<Point|undefined>((best,p)=>!best||Math.abs(p.x-frame.spot)<Math.abs(best.x-frame.spot)?p:best,undefined)
  return {points,low,high,peak,trough,roots,flip,step}
}

export function railValue(frame:Minute,row:Minute['rows'][number],delta:boolean){
  return delta?row.delta:row.net
}
