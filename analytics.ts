import {chain,Chain,steps,openingSpots} from './options'
import {pathFor} from './session'

export const instruments=['NIFTY 50','SENSEX','Stock A','Stock B','Stock C','Stock D','Stock E']
export const expiries=['Front · 2D','Next · 9D','Far · 30D']
export const sum=(numbers:number[])=>numbers.reduce((a,b)=>a+b,0)
type Leg=Chain['rows'][number]

// Simulated minute trades, independent of the signed OI view.
export function trades(k:number,index:number,minute:number,expiry:number){
  const step=steps[index]
  const distance=(k-openingSpots[index])/step
  const wave=minute*.19+distance*.64+expiry+index
  const base=(110+700*Math.exp(-distance*distance/55))/(1+expiry)
  const burst=Math.sin(wave*.8)>.96?4:1
  const call=Math.round(80+base*burst*(1+.4*Math.cos(wave)))
  const put=Math.round(80+base*burst*(1+.4*Math.sin(wave)))
  const askCall=Math.round(call*(.5+.32*Math.sin(wave*1.3)))
  const askPut=Math.round(put*(.5+.31*Math.cos(wave*1.7)))
  return {call,put,askCall,askPut}
}

export function density(book:Chain){
  const gross=sum(book.rows.map(r=>Math.abs(r.net)))
  const shares=book.rows.map(r=>gross?Math.abs(r.net)/gross:0)
  const hhi=gross?sum(shares.map(v=>v*v)):undefined
  return {shares,hhi,gross}
}
export function pressure(book:Chain,spot:number){
  const sigma=spot*book.rows[20].iv*Math.sqrt(book.days/365)
  const weights=book.rows.map(r=>Math.abs(r.net)*Math.exp(-.5*((r.strike-spot)/sigma)**2))
  const total=sum(weights)
  return book.rows.map((r,i)=>({strike:r.strike,weight:weights[i],share:total?weights[i]/total:0}))
    .sort((a,b)=>b.weight-a.weight)
}

export function snapshot(book:Chain,spot:number,index:number,minute:number,expiry:number){
  const {shares,hhi,gross}=density(book)
  const pin=pressure(book,spot)
  const atm=book.rows[20]
  const future=spot*Math.exp(.06*book.days/365)+steps[index]*.12*Math.sin(minute/23+index)
  const futureOI=Math.round(48000+5000*Math.sin(minute/54+index)+minute*9)
  const factor=spot*book.lot/1e7
  const rows=book.rows.map((r,i)=>{
    const volume=trades(r.strike,index,minute,expiry)
    const buyCalls=2*volume.askCall-volume.call
    const buyPuts=2*volume.askPut-volume.put
    const deltaCall=r.delta*r.callOI*factor
    const deltaPut=(r.delta-1)*r.putOI*factor
    const deltaFlow=(r.delta*buyCalls+(r.delta-1)*buyPuts)*factor
    const gammaFlow=(r.callGex*buyCalls/r.callOI-r.putGex*buyPuts/r.putOI)
    const vegaFlow=(buyCalls+buyPuts)*book.lot*r.vega/1e7
    const thetaFlow=(buyCalls*r.callTheta+buyPuts*r.putTheta)*book.lot/1e7
    return {...r,volume,deltaCall,deltaPut,unitDelta:r.delta,delta:deltaCall+deltaPut,deltaFlow,gammaFlow,
      vegaFlow,thetaFlow,share:shares[i],straddle:r.call+r.put}
  })
  return {minute,spot,rows,hhi,gross,pin:pin[0],runner:pin[1],net:book.net,
    future,futureOI,atm:book.atm,iv:atm.iv*100,straddle:atm.call+atm.put,
    delta:sum(rows.map(r=>r.delta)),lot:book.lot,days:book.days}
}
export type Minute=ReturnType<typeof snapshot>
export type Strike=Minute['rows'][number]

export function buildSeries(seed:number,index:number,expiry:number){
  const prices=pathFor(seed,index)
  const log:Minute[]=[]
  return (count:number)=>{
    while(log.length<count){
      const i=log.length
      const spot=prices[i].close
      log.push(snapshot(chain(spot,index,i+1,expiry,false),spot,index,i+1,expiry))
    }
    return log.slice(0,count)
  }
}
export function realized(log:Minute[]){
  if(log.length<3)return undefined
  const returns=log.slice(1).map((r,i)=>Math.log(r.spot/log[i].spot))
  const mean=sum(returns)/returns.length
  return 100*Math.sqrt(sum(returns.map(v=>(v-mean)**2))/(returns.length-1)*375*252)
}
export function buildup(change:number,oi:number){
  if(!change||!oi)return 'Mixed'
  return oi>0?(change>0?'Long build':'Short build'):(change>0?'Covering':'Unwind')
}
export function difference(row:Strike,prior?:Strike){
  if(!prior)return {}
  const calls=row.callOI-prior.callOI
  const puts=row.putOI-prior.putOI
  return {calls,puts,volex:(calls+puts)*row.vega,change:row.net-prior.net,
    callState:buildup(row.call-prior.call,calls),putState:buildup(row.put-prior.put,puts)}
}
export function byStrike(m:Minute,k:number){
  return m.rows.find(r=>r.strike===k)
}
export function sameStrikeChange(log:Minute[],k:number){
  const rows=log.map(m=>byStrike(m,k))
  if(!rows.length||rows.some(r=>!r))return undefined
  return rows.at(-1)!.net-rows[0]!.net
}
export function volumeRatio(log:Minute[],strike:number){
  const history=log.slice(-31,-1).map(m=>byStrike(m,strike)).filter(r=>!!r)
  const current=byStrike(log.at(-1)!,strike)
  if(!current||history.length<10)return undefined
  return (current.volume.call+current.volume.put)*history.length/sum(history.map(r=>r.volume.call+r.volume.put))
}
export function strikeVolume(log:Minute[],strike:number){
  const rows=log.map(m=>byStrike(m,strike))
  if(rows.some(r=>!r))return undefined
  return sum(rows.map(r=>r!.volume.call+r!.volume.put))
}
export function openingStraddle(book:Minute,strike:number){
  return byStrike(book,strike)?.straddle
}
export function hhiAt(seed:number,index:number,minute:number,expiry:number){
  const spot=pathFor(seed,index)[minute-1].close
  return density(chain(spot,index,minute,expiry,false)).hhi
}
