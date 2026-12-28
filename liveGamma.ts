import {cdf} from './options'

type Quote={price:number,oi:number,stamp:number}
type Pair={strike:number,CE:Quote,PE:Quote}
export type ChainData={now:number,state:string,rows:Pair[],spot:number,stamp:number,expiry:number,expected:number}
export type PriceFrame={spot:number,atm:number,net:number,minute:number,rows:{
  strike:number,net:number,delta:number,callGex:number,putGex:number,shocked:(s:number)=>number
}[]}

export type KotakFrame=Omit<PriceFrame,'rows'>&{expiry:number,now:number,rows:(PriceFrame['rows'][number]&{iv:number,callOI:number,putOI:number})[]}
export function fromKotak(d:ChainData):{frame?:KotakFrame,label:string}{
  const {spot,rows,now,expiry}=d
  if(!d.stamp)return {label:d.state}
  if(now-d.stamp>60||d.stamp>now+5)return {label:'Index price is stale. Waiting for fresh Kotak trades.'}
  if(!d.expected)return {label:d.state}
  const coverage=rows.length+'/'+d.expected+' fresh strike pairs'
  if(rows.length<5)return {label:d.state+" · "+coverage+' · Waiting for recent CE and PE trades with OI'}
  if(!(rows[0].strike<spot&&rows.at(-1)!.strike>spot))return {label:coverage+' · Spot outside fresh strikes. Reconnect to recenter.'}
  const t=(expiry-now)/(365*86400)
  if(!(t>0))return {label:'Expiry passed. Reconnect to refresh instruments.'}
  const discount=Math.exp(-.06*t)
  const atm=rows.reduce((a,b)=>Math.abs(a.strike-spot)<Math.abs(b.strike-spot)?a:b).strike
  const forwards=rows.slice().sort((a,b)=>Math.abs(a.strike-spot)-Math.abs(b.strike-spot)).slice(0,3)
    .map(r=>r.strike+(r.CE.price-r.PE.price)/discount).sort((a,b)=>a-b)
  const f=forwards[1]
  if(!Number.isFinite(f)||Math.abs(f/spot-1)>.05)return {label:'Inconsistent call and put prices'}
  const carry=f/spot
  const strikes=rows.flatMap(({strike,CE,PE})=>{
    if([CE,PE].some(q=>now-q.stamp>90||q.stamp>now+15||q.price<=0||!Number.isFinite(q.price)||!Number.isSafeInteger(q.oi)||q.oi<0))return []
    // Solve the OTM Black-76 premium for total volatility sigma * sqrt(T).
    const sign=strike>=f?1:-1
    const price=sign>0?CE.price:PE.price
    const log=Math.log(f/strike)
    const premium=(v:number)=>{
      const d=log/v+v/2
      return discount*sign*(f*cdf(sign*d)-strike*cdf(sign*(d-v)))
    }
    let lo=.000001,hi=5*Math.sqrt(t)
    if(price<=premium(lo)||price>=premium(hi))return []
    for(let i=0;i<42;i++){
      const mid=(lo+hi)/2
      if(premium(mid)>price)hi=mid
      else lo=mid
    }
    const vol=(lo+hi)/2
    const d1=(s:number)=>Math.log(s*carry/strike)/vol+vol/2
    const unit=(s:number)=>discount*carry*Math.exp(-.5*d1(s)**2)*s*.01/(Math.sqrt(2*Math.PI)*vol*1e7)
    const callGex=unit(spot)*CE.oi,putGex=-unit(spot)*PE.oi
    return [{strike,callGex,putGex,net:callGex+putGex,delta:discount*carry*(cdf(d1(spot))*CE.oi+(cdf(d1(spot))-1)*PE.oi)*spot/1e7,iv:vol/Math.sqrt(t),callOI:CE.oi,putOI:PE.oi,shocked:(s:number)=>unit(s)*(CE.oi-PE.oi)}]
  })
  if(strikes.length<5||!strikes.some(r=>r.strike===atm)||!strikes.some(r=>r.strike<spot)
    ||!strikes.some(r=>r.strike>spot)||!strikes.some(r=>r.callGex)&&!strikes.some(r=>r.putGex)){
    return {label:coverage+' · Insufficient valid IV or OI near spot'}
  }
  const date=new Date((now+19800)*1000)
  const exp=new Date((expiry+19800)*1000).toISOString().slice(0,10)
  return {frame:{spot,atm,expiry,now,minute:date.getUTCHours()*60+date.getUTCMinutes()-555,rows:strikes,
    net:strikes.reduce((sum,r)=>sum+r.net,0)},
    label:'Kotak '+exp+' · '+strikes.length+'/'+d.expected+' strikes · Partial estimate · OI assumed in units · 6% rate · trades ≤90s'}
}
