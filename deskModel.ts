import {Minute,byStrike,sum} from './analytics'
import {cdf} from './options'

export type SizeInputs={capital:number,risk:number,entry:number,stop:number,lot:number,cost:number,slip:number}
export function sizePosition({capital,risk,entry,stop,lot,cost,slip}:SizeInputs){
  if(![capital,risk,entry,stop,lot,cost,slip].every(Number.isFinite)||
    capital<=0||risk<=0||risk>100||entry<=0||stop<0||stop>=entry||cost<0||slip<0||
    !Number.isSafeInteger(lot)||lot<=0)return
  // Work in paise. Round the risk allowance down and costs up.
  const money=(n:number)=>Math.round(n*100)
  if([capital,risk,entry,stop,cost,slip].some(v=>Math.abs(money(v)-v*100)>1e-6))return
  const numerator=money(capital)*money(risk)
  if(!Number.isSafeInteger(numerator))return
  const budget=Math.floor(numerator/10000)
  const debit=money(entry)*lot+money(cost)
  const loss=(money(entry)-money(stop)+money(slip))*lot+money(cost)
  if(![money(capital),budget,debit,loss].every(Number.isSafeInteger)||loss<1||debit<1)return
  const lots=Math.min(Math.floor(budget/loss),Math.floor(money(capital)/debit))
  return {lots,units:lots*lot,budget:budget/100,loss:loss/100,planned:lots*loss/100,
    debit:lots*debit/100,unused:(budget-lots*loss)/100}
}

export function gammaLevels(m:import("./liveGamma").PriceFrame){
  const call=m.rows.reduce((a,b)=>a.callGex>b.callGex?a:b).strike
  const put=m.rows.reduce((a,b)=>a.putGex<b.putGex?a:b).strike
  let flip:number|undefined
  let last=m.rows[0].strike
  const total=(s:number)=>sum(m.rows.map(r=>r.shocked(s)))
  let prev=total(last)
  const step=(m.rows.at(-1)!.strike-last)/160
  for(let i=1;i<=160;i++){
    const s=m.rows[0].strike+i*step
    const value=total(s)
    if(value===0)continue
    if(prev*value<0){
      const root=last-prev*(s-last)/(value-prev)
      if(flip===undefined||Math.abs(root-m.spot)<Math.abs(flip-m.spot)) flip=root
    }
    last=s
    prev=value
  }
  return {call,put,flip}
}

export function pinStats(log:Minute[]){
  const m=log.at(-1)!
  const k=m.pin.strike
  const row=byStrike(m,k)!
  const step=m.rows[1].strike-m.rows[0].strike
  const sigma=m.spot*m.iv/100*Math.sqrt(m.days/365)
  let held=0
  const totals=new Map<number,number>()
  for(const frame of log){
    totals.set(frame.pin.strike,(totals.get(frame.pin.strike)??0)+1)
    held=frame.pin.strike===k?held+1:0
  }
  const margin=m.pin.share?(1-m.runner.share/m.pin.share):0
  const score=Math.round(100*(.45*Math.min(held/60,1)+.35*margin+.2*Math.min(1,m.pin.share*4)))
  const state=score>=80?'Locked':score>=50?'Stable':score>=25?'Shifting':'Weak'
  const years=m.days/365
  const z=(p:number)=>(Math.log(p/m.spot)-(.06-row.iv**2/2)*years)/(row.iv*Math.sqrt(years))
  const band=cdf(z(k+step))-cdf(z(k-step))
  const nextTime=Math.max(.01,m.days-1)/365
  const d1=(Math.log(m.spot/k)+.06*nextTime)/(row.iv*Math.sqrt(nextTime))+row.iv*Math.sqrt(nextTime)/2
  const tomorrow=Math.exp(-d1*d1/2)/(Math.sqrt(2*Math.PI)*m.spot*row.iv*Math.sqrt(nextTime))
  const gamma=row.callGex*1e7/(m.spot**2*.01*m.lot*row.callOI)
  return {k,step,held,totals,margin,score,state,band,sigma,distance:Math.abs(k-m.spot)/sigma,
    lift:tomorrow/gamma-1,boost:Math.sqrt(5/m.days),row}
}

export type Measure='Gamma'|'OI'|'Fresh'
export function distribution(m:Minute,base:Minute,metric:Measure){
  const legs=m.rows.map(r=>{
    const old=byStrike(base,r.strike)
    if(metric==='Fresh'&&!old)return {strike:r.strike,c:undefined,p:undefined}
    const c=metric==='Gamma'?r.callGex:metric==='OI'?r.callOI:r.callOI-old!.callOI
    const p=metric==='Gamma'?-r.putGex:metric==='OI'?r.putOI:r.putOI-old!.putOI
    return {strike:r.strike,c,p}
  }).reverse()
  const gross=sum(legs.map(r=>Math.abs(r.c??0)+Math.abs(r.p??0)))
  const hhi=(values:number[])=>{
    const total=sum(values)
    return total?sum(values.map(v=>(v/total)**2)):undefined
  }
  const calls=legs.map(r=>Math.abs(r.c??0)), puts=legs.map(r=>Math.abs(r.p??0))
  let cumulative=0
  const rows=legs.map((r,i)=>{
    const share=gross&&r.c!==undefined&&r.p!==undefined?100*(r.c-r.p)/gross:undefined
    cumulative+=gross?100*(calls[i]+puts[i])/gross:0
    return {...r,value:share,cumulative:share===undefined?undefined:cumulative}
  })
  return {rows,hhi:hhi(calls.map((c,i)=>c+puts[i])),calls:hhi(calls),puts:hhi(puts)}
}

export type FlowMode='Positioning'|'Charm'|'Vanna'|'Hedging'
export function flows(m:Minute,base:Minute){
  return m.rows.map(r=>{
    const old=byStrike(base,r.strike)
    if(!old)return {strike:r.strike}
    const years=m.days/365
    const delta=(spot:number,iv:number,t:number)=>{
      const vol=iv*Math.sqrt(t)
      return cdf((Math.log(spot/r.strike)+.06*t)/vol+vol/2)
    }
    // Reprice the opening book in time, IV, spot, then change its OI.
    const time=delta(base.spot,old.iv,years)
    const vol=delta(base.spot,r.iv,years)
    const units=(old.callOI+old.putOI)*m.lot
    return {strike:r.strike,Positioning:m.lot*(r.delta*(r.callOI-old.callOI)+(r.delta-1)*(r.putOI-old.putOI)),
      Charm:units*(time-old.delta),Vanna:units*(vol-time),Hedging:-units*(r.delta-vol)}
  }).reverse()
}
