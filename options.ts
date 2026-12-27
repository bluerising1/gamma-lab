// Browser-only synthetic European index options. No broker inputs.
export const colors=['#38d7ac','#ff647b','#ad87ff','#f3b758','#539aff']
export const labels=['Call wall','Put wall','Gamma flip','Max pain','ATM strike']
export const exposure=(v:number)=>v.toLocaleString('en-IN',{maximumFractionDigits:2,minimumFractionDigits:2,signDisplay:'exceptZero'})+' Cr'

function cdf(x:number){
  const t=1/(1+.2316419*Math.abs(x))
  const tail=Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*
    (.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))))
  return x<0?tail:1-tail
}

export const openingSpots=[25000,81000]
export const windows=[1,5,15] as const
export type Lookback=0 | typeof windows[number]

// Absolute strike and session minute determine OI, even after a strike leaves
// and re-enters the rolling 41-strike window.
function interest(strike:number,index:number,step:number,minute:number){
  const distance=(strike-openingSpots[index])/step
  const peak=(center:number)=>Math.exp(-((distance-center)**2)/10)
  const phase=minute/37+strike/step
  return {
    callOI:Math.round(3200+27000*peak(3)+1400*Math.cos(phase)),
    putOI:Math.round(3200+26000*peak(-3)+1500*Math.sin(phase))
  }
}

export function chain(spot:number,index:number,minute:number){
  const step=index?100:50
  const lot=index?20:65
  const atm=Math.round(spot/step)*step
  const days=2+(375-minute)/1440
  const years=days/365
  const rate=.06
  const discount=Math.exp(-rate*years)
  // Hold strike IV and OI fixed during hypothetical spot shocks.
  const rows=Array.from({length:41},(_,i)=>{
    const offset=i-20
    const strike=atm+offset*step
    const iv=.145+.002*Math.abs(offset)-offset*.0008
    const vol=iv*Math.sqrt(years)
    const {callOI,putOI}=interest(strike,index,step,minute)
    function d1(s:number){return (Math.log(s/strike)+rate*years)/vol+vol/2}
    function unit(s:number){
      const gamma=Math.exp(-.5*d1(s)**2)/(Math.sqrt(2*Math.PI)*s*vol)
      return gamma*s*s*.01*lot/1e7
    }
    const d=d1(spot)
    const call=Math.max(0,spot*cdf(d)-strike*discount*cdf(d-vol))
    const put=Math.max(0,call-spot+strike*discount)
    const callGex=unit(spot)*callOI
    const putGex=-unit(spot)*putOI
    return {strike,iv,call,put,callOI,putOI,callGex,putGex,net:callGex+putGex,
      shocked:(s:number)=>unit(s)*(callOI-putOI)}
  })
  const net=rows.reduce((sum,r)=>sum+r.net,0)
  const pain=(s:number)=>rows.reduce((sum,r)=>sum+r.callOI*Math.max(s-r.strike,0)+r.putOI*Math.max(r.strike-s,0),0)
  const maxPain=rows.reduce((best,r)=>pain(r.strike)<pain(best)?r.strike:best,atm)
  const total=(s:number)=>rows.reduce((sum,r)=>sum+r.shocked(s),0)
  let flip:number|undefined
  let low=rows[0].strike
  let left=total(low)
  for(let n=1;n<=160;n++){
    const high=rows[0].strike+n*step/4
    const right=total(high)
    if(right===0) continue
    if(left*right<0){
      const root=low-left*(high-low)/(right-left)
      if(flip===undefined || Math.abs(root-spot)<Math.abs(flip-spot)) flip=root
    }
    low=high
    left=right
  }
  const callWall=rows.reduce((a,b)=>a.callGex>b.callGex?a:b).strike
  const putWall=rows.reduce((a,b)=>a.putGex<b.putGex?a:b).strike
  return {rows,lot,days,net,atm,flip,levels:[callWall,putWall,flip,maxPain,atm]}
}
export type Chain=ReturnType<typeof chain>

export type GexFrame={minute:number,atm:number,values:Map<number,number>}

// One instance per simulated index and session. Share the strike maps with the heatmap.
export function createHistory(){
  const history=new Map<number,GexFrame>()
  let peak=0
  return (minute:number,options:Chain)=>{
    const current=new Map(options.rows.map(r=>[r.strike,r.net]))
    history.set(minute,{minute,atm:options.atm,values:current})
    for(const value of current.values()) peak=Math.max(peak,Math.abs(value))
    const changes=new Map<Lookback,Map<number,number>>([[0,current]])
    for(const window of windows){
      const previous=history.get(minute-window)?.values
      const delta=new Map<number,number>()
      for(const [strike,value] of current){
        const before=previous?.get(strike)
        if(before!==undefined) delta.set(strike,value-before)
      }
      changes.set(window,delta)
    }
    return {...options,changes,frames:[...history.values()],peak}
  }
}
export type Snapshot=ReturnType<ReturnType<typeof createHistory>>
