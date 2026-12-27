import {Minute,Strike,byStrike,buildup,sum,snapshot} from './analytics'
import {chain,openingSpots} from './options'

export const deltaIndices=['NIFTY','BANKNIFTY','SENSEX']
export const universe=[0,7,1]
export type WindowType='Since open'|'vs prev close'|'3m'|'5m'|'10m'|'15m'|'30m'
export const comparisons:WindowType[]=['3m','5m','10m','15m','30m','Since open','vs prev close']
export function priorClose(id:number,expiry:number){
  // The synthetic session starts at its reference price. This separate scenario
  // prices the prior close with the additional overnight time to expiry.
  const spot=openingSpots[id]
  return snapshot(chain(spot,id,-1065,expiry,false),spot,id,-1065,expiry)
}
export function reference(log:Minute[],period:WindowType,close:Minute){
  if(period==='vs prev close')return close
  if(period==='Since open')return log[0]
  return log[log.length-1-parseInt(period)]
}

export function legChange(oi:number,premium:number,delta:number,unit:number){
  const label=buildup(premium,oi)
  const flow=oi*delta*unit
  const initiated=!oi?0:premium===0?undefined:Math.sign(premium)*Math.abs(oi)*delta*unit
  return {oi,label,flow,initiated}
}
export function positioning(now:Minute,base?:Minute){
  const factor=now.spot*now.lot/1e7
  const rows=now.rows.map(r=>{
    const earlier=base&&byStrike(base,r.strike)
    const call=earlier&&legChange(r.callOI-earlier.callOI,r.call-earlier.call,r.unitDelta,factor)
    const put=earlier&&legChange(r.putOI-earlier.putOI,r.put-earlier.put,r.unitDelta-1,factor)
    return {strike:r.strike,state:r.delta,call,put,
      net:call?.initiated!==undefined&&put?.initiated!==undefined?call.initiated+put.initiated:undefined}
  }).reverse()
  const matched=rows.flatMap(r=>r.call&&r.put?[r.call,r.put]:[])
  const read=matched.filter(v=>v.initiated!==undefined)
  const calls=sum(rows.map(r=>r.call?.initiated??0))
  const puts=sum(rows.map(r=>r.put?.initiated??0))
  const long=sum(read.map(v=>Math.max(0,v.initiated!)))
  const short=sum(read.map(v=>Math.max(0,-v.initiated!)))
  const gross=long+short
  const total=sum(matched.map(v=>Math.abs(v.oi)))
  const classified=sum(read.map(v=>Math.abs(v.oi)))
  const biggest=rows.flatMap(r=>[r.call,r.put].map((leg,i)=>({leg,strike:r.strike,side:i?'Put':'Call'})))
    .filter(v=>v.leg?.initiated!==undefined&&v.leg.initiated!==0)
    .sort((a,b)=>Math.abs(b.leg!.initiated!)-Math.abs(a.leg!.initiated!))[0]
  return {rows,calls,puts,net:read.length?calls+puts:undefined,state:now.delta,
    flow:matched.length?sum(matched.map(v=>v.flow)):undefined,long,short,share:gross?long/gross:undefined,
    coverage:total?classified/total:undefined,units:classified*now.lot,matched:matched.length/2,biggest}
}
type Bucket={call:number,put:number,callGross:number,putGross:number,buyCall:number,buyPut:number,volume:number}
function empty():Bucket{return {call:0,put:0,callGross:0,putGross:0,buyCall:0,buyPut:0,volume:0}}
function include(t:Bucket,r:Strike){
  const v=r.volume
  t.call+=(2*v.askCall-v.call)*r.unitDelta
  t.put+=(2*v.askPut-v.put)*(r.unitDelta-1)
  t.callGross+=v.call*r.unitDelta
  t.putGross+=v.put*(1-r.unitDelta)
  t.buyCall+=2*v.askCall-v.call
  t.buyPut+=2*v.askPut-v.put
  t.volume+=v.call+v.put
}
function balance(b:Bucket){
  const total=b.callGross+b.putGross
  return total?100*(b.call+b.put)/total:undefined
}
export function aggressors(log:Minute[]){
  const session=empty()
  let totalCalls=0,totalPuts=0
  const strikes=new Map<number,Bucket>()
  const times=log.map(m=>{
    const tick=empty()
    let calls=0,puts=0
    for(const r of m.rows){
      const leg=strikes.get(r.strike)??empty()
      include(leg,r)
      strikes.set(r.strike,leg)
      include(tick,r)
      include(session,r)
      calls+=r.volume.call
      puts+=r.volume.put
    }
    totalCalls+=calls
    totalPuts+=puts
    return {minute:m.minute,spot:m.spot,interval:balance(tick),running:balance(session),
      ce:calls?100*tick.buyCall/calls:undefined,pe:puts?100*tick.buyPut/puts:undefined,volume:tick.volume}
  })
  return {times,strikes:[...strikes].sort(([a],[b])=>b-a).map(([strike,b])=>({
    strike,call:b.call,put:b.put,balance:balance(b),volume:b.volume
  })),ce:totalCalls?100*session.buyCall/totalCalls:undefined,
    pe:totalPuts?100*session.buyPut/totalPuts:undefined}
}
