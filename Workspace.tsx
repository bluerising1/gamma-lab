import React,{useMemo,useState} from 'react'
import {Layers,ArrowUpRight} from 'lucide-react'
import {chain,cdf,exposure} from './options'
import {PriceGamma} from './PriceGamma'
import {DeskPane,panels} from './Desk'
import {Run,timeOf,pathFor} from './session'
import {buildSeries,Minute,byStrike,buildup,difference,expiries,density,instruments,pressure,
  realized,strikeVolume,sum,volumeRatio} from './analytics'

const groups=[
  ['Open interest','Option chain','Minute tape','Strike history','Top builds & unwinds','Flow now','Index futures build-up','Synthetic vs actual future','Walls · series + today','ΔOI × VOLEX'],
  ['Delta','Positioning','By strike','Aggressor','Net delta · session','Price × delta'],
  ['Gamma','Price × gamma','Cumulative net gamma','Day-wise net gamma','Strike profile'],
  ['Volatility','ATM IV, straddle & RV','Smile, term & ledger','Smile × OI','Straddle ladder','Straddle by time slot','Decay clock'],
  ['Concentration','Pin pressure','Pin session log','Density by strike','HHI · session','HHI · by expiry','HHI · 30 sessions'],
  ['Volume & flows','Unusual volume','Unusual volume · both indices','Flows by strike','Net by Greek','Hedge ladder','Strike × expiry grid'],
  ['F&O stocks','ATM IV & straddle','Stock screener'],
  ['Research','Ask Claude','Session replay']
]
// Count of Essential entries at the beginning of each group in the requested comparison.
const essential=[8,3,3,4,0,0,1,1]
type Cell=string|number|undefined
type Table=Cell[][]
type Props={seed:number,minute:number,index:number,select:(i:number)=>void,runs:Run[],start:()=>void,seek:(n:number)=>void}
const format=(x:Cell)=>typeof x==='number'&&Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:3}):typeof x==='string'?x:'—'
const pct=(v:number)=>v.toFixed(2)+'%'
const dateOf=(seed:number)=>new Date(seed).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})

function Grid({headers,rows,action}:{headers:string[],rows:Table,action?:(row:Cell[])=>void}){
  return <div className="labScroll"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>
      {!j&&action?<button onClick={()=>action(r)}>{format(v)}<ArrowUpRight size={13}/></button>:format(v)}
    </td>)}</tr>)}</tbody></table>
    {!rows.length&&<p>No matching observations in this window.</p>}</div>
}

function Trace({title,values,seek}:{title:string,values:(number|undefined)[],seek:(n:number)=>void}){
  const valid=values.filter((v):v is number=>v!==undefined&&Number.isFinite(v))
  if(!valid.length)return <p>{title} · Waiting for observations</p>
  const lo=Math.min(...valid),hi=Math.max(...valid)
  const x=(i:number)=>1000*i/Math.max(1,values.length-1)
  const y=(v:number)=>hi===lo?50:95-90*(v-lo)/(hi-lo)
  const path=values.map((v,i)=>v===undefined?'':(values[i-1]===undefined?'M':'L')+x(i)+' '+y(v)).join(' ')
  return <div className="trace">
    <div>{title}<strong>{format(values.at(-1))}</strong><small>Low {format(lo)} · High {format(hi)}</small></div>
    <svg role="img" aria-label={title} viewBox="0 0 1000 100" preserveAspectRatio="none" onClick={e=>{
      const rect=e.currentTarget.getBoundingClientRect()
      seek(1+Math.round((e.clientX-rect.left)/rect.width*(values.length-1)))
    }}>
      {lo<0&&hi>0&&<line x1="0" x2="1000" y1={y(0)} y2={y(0)} stroke="#6d7790" strokeDasharray="5 5"/>}
      <path d={path} fill="none" stroke="#65b6ff" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
    </svg><small>09:15 · Click to replay<span>{timeOf(values.length)} IST</span></small>
  </div>
}

function Ask({context}:{context:string}){
  const [question,ask]=useState('Which strikes changed most and what could explain it?')
  const [copied,copy]=useState(false)
  const [sending,send]=useState(false)
  const [answer,reply]=useState('')
  const [frozen,freeze]=useState(context)
  const prompt=frozen+'\nUse only this simulation. Explain uncertainty and avoid trading instructions.\n'+question
  async function submit(){
    send(true)
    try{
      const result=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})})
      const data=await result.json()
      reply(result.ok?data.answer:String(data.detail??'Request failed'))
    }catch{reply('Local server unavailable.')}
    finally{send(false)}
  }
  return <div className="ask"><p>Review this frozen simulation snapshot. Sending shares the displayed prompt with Anthropic and uses your configured API billing.</p>
    <button disabled={sending} onClick={()=>{freeze(context);reply('');copy(false)}}>Capture current minute</button>
    <textarea disabled={sending} aria-label="Question for Claude" value={question} onChange={e=>{ask(e.target.value);copy(false);reply('')}}/>
    <pre>{prompt}</pre><button disabled={sending} onClick={submit}>{sending?'Waiting for Claude…':'Send to Claude'}</button>
    <button onClick={async()=>{await navigator.clipboard.writeText(prompt);copy(true)}}>{copied?'Copied':'Copy prompt'}</button>
    <a href="https://claude.ai/new" target="_blank" rel="noreferrer">Open Claude ↗</a>
    {answer&&<pre aria-live="polite">{answer}</pre>}</div>
}

export function Workspace({seed,minute,index,select,runs,start,seek}:Props){
  const [group,setGroup]=useState(0)
  const [pane,setPane]=useState(1)
  const [expiry,choose]=useState(0)
  const [period,windowSize]=useState(5)
  const [fixed,pin]=useState<number>()
  const [metric,measure]=useState('GEX')
  const [sort,order]=useState('IV')
  const [stock,pick]=useState(2)
  const [compare,showPlans]=useState(false)
  const instrument=group===6?stock:index
  const load=useMemo(()=>buildSeries(seed,instrument,expiry),[seed,instrument,expiry])
  const log=useMemo(()=>load(minute),[load,minute])
  if(!minute)return <section className="card labIntro"><h2><Layers/>Analytics workspace</h2>
    <p>Explore positioning, volatility, concentration and flows on a shared simulation clock. The Kotak archive currently contains index prices only.</p>
    <button onClick={start}>Start simulation</button></section>
  const current=log[minute-1]
  const open=log[0]
  const prior=log[Math.max(0,minute-1-(period||minute))]
  const previous=new Map(prior.rows.map(r=>[r.strike,r]))
  const {rows,spot,atm,lot,days}=current
  const strike=fixed??atm
  const units='₹ Cr per 1% move'
  const startMinute=prior.minute
  const scope=log.slice(period?Math.max(0,minute-period):0)
  const title=groups[group][pane]
  const series=(label:string,get:(sample:Minute)=>number|undefined)=><Trace title={label} values={log.map(get)} seek={seek}/>
  const price=()=>series('Spot · ₹',m=>m.spot)
  const history=(headers:string[],values:(m:Minute)=>Cell[])=>
    <Grid headers={['Minute',...headers]} rows={log.map(m=>[timeOf(m.minute),...values(m)]).reverse()}
      action={row=>seek(log.find(m=>timeOf(m.minute)===row[0])!.minute)}/>
  function pickStrike(row:Cell[]){
    pin(Number(row[0]))
    setGroup(0)
    setPane(3)
  }
  const strikes=(headers:string[],values:Table)=><Grid headers={['Strike',...headers]} rows={values} action={pickStrike}/>
  function render(){
    switch(title){
      case 'Option chain':return strikes(['Call ₹','Call OI','Δ call','IV','Put ₹','Put OI','Δ put','Net GEX'],rows.map(r=>{
        const d=difference(r,previous.get(r.strike))
        return [r.strike,r.call,r.callOI,d.calls,pct(r.iv*100),r.put,r.putOI,d.puts,r.net]
      }))
      case 'Minute tape':return history(['Spot','Call OI','Put OI','Δ call OI','Δ put OI','Net GEX'],m=>{
        const last=log[m.minute-2]
        const common=m.rows.filter(r=>last&&byStrike(last,r.strike))
        return [m.spot,sum(m.rows.map(r=>r.callOI)),sum(m.rows.map(r=>r.putOI)),
          last?sum(common.map(r=>r.callOI-byStrike(last,r.strike)!.callOI)):undefined,
          last?sum(common.map(r=>r.putOI-byStrike(last,r.strike)!.putOI)):undefined,m.net]
      })
      case 'Strike history':return <>
        {series('Net GEX · '+strike,m=>byStrike(m,strike)?.net)}
        {history(['Call OI','Put OI','Call ₹','Put ₹','IV','Net GEX'],m=>{
          const r=byStrike(m,strike)
          return [r?.callOI,r?.putOI,r?.call,r?.put,r&&pct(r.iv*100),r?.net]
        })}</>
      case 'Top builds & unwinds':{
        const legs=rows.flatMap(r=>{
          const d=difference(r,previous.get(r.strike))
          return [[r.strike,'CE',d.calls,d.callState],[r.strike,'PE',d.puts,d.putState]]
        }).filter(r=>r[2]!==undefined).sort((a,b)=>Number(b[2])-Number(a[2]))
        return strikes(['Leg','ΔOI','Price/OI estimate'],[...legs.filter(r=>Number(r[2])>0).slice(0,10),...legs.filter(r=>Number(r[2])<0).slice(-10).reverse()])
      }
      case 'Flow now':case 'ΔOI × VOLEX':return strikes(['Δ call','Δ put','Call estimate','Put estimate','ΔOI × vega (₹ / IV pt)'],rows.map(r=>{
        const d=difference(r,previous.get(r.strike))
        return [r.strike,d.calls,d.puts,d.callState,d.putState,d.volex===undefined?undefined:d.volex*lot]
      }).sort((a,b)=>title==='Flow now'?0:Math.abs(Number(b[5]??0))-Math.abs(Number(a[5]??0))))
      case 'Index futures build-up':case 'Synthetic vs actual future':return <>
        <p>Listed future is simulated. Synthetic forward = strike + (call − put) × exp(0.06 × years). Matched maturity.</p>
        {series('Listed future − spot · points',m=>m.future-m.spot)}
        {history(['Listed','Synthetic','Listed − synthetic','Basis','Futures OI','ΔOI','Estimate'],m=>{
          const r=m.rows[20],synthetic=m.atm+(r.call-r.put)*Math.exp(.06*m.days/365)
          const ref=log[Math.max(0,m.minute-1-(period||m.minute))]
          return [m.future,synthetic,m.future-synthetic,m.future-m.spot,m.futureOI,m.futureOI-ref.futureOI,buildup(m.future-ref.future,m.futureOI-ref.futureOI)]
        })}</>
      case 'Walls · series + today':{
        const byCall=rows.filter(r=>byStrike(open,r.strike))
        return <><p>Standing OI versus changes since 09:15. Session walls use the largest positive addition on each side.</p>
          <Grid headers={['Side','Standing wall','OI','Today wall','Added']} rows={(['callOI','putOI'] as const).map(key=>{
            const standing=rows.reduce((a,b)=>a[key]>b[key]?a:b)
            const additions=byCall.map(r=>({k:r.strike,v:r[key]-byStrike(open,r.strike)![key]})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v)
            return [key==='callOI'?'Call':'Put',standing.strike,standing[key],additions[0]?.k,additions[0]?.v]
          })}/></>
      }
      case 'Positioning':return <>
        {series('Delta notional · ₹ Cr',m=>m.delta)}
        <Grid headers={['Leg','Standing ₹ Cr','Change from '+timeOf(startMinute),'OI effect · matched ₹ Cr']} rows={(['deltaCall','deltaPut','delta'] as const).map((key,i)=>{
          const standing=sum(rows.map(r=>r[key]))
          const matched=rows.filter(r=>previous.has(r.strike))
          const impact=sum(matched.map(r=>{
            const prev=previous.get(r.strike)!
            const ce=r.deltaCall*(r.callOI-prev.callOI)/r.callOI
            const pe=r.deltaPut*(r.putOI-prev.putOI)/r.putOI
            return i===0?ce:i===1?pe:ce+pe
          }))
          return [['Calls','Puts','Total'][i],standing,standing-sum(prior.rows.map(r=>r[key])),impact]
        })}/>
        <p>Standing change includes price, IV and time. OI effect uses current deltas on strikes observed at both endpoints.</p>
      </>
      case 'By strike':return <>
        <p>Delta notional ₹ Cr · Standing {format(current.delta)} · Total change {format(current.delta-prior.delta)} · OI effect uses current deltas on matched strikes.</p>
        {strikes(['Call Δ ₹ Cr','Put Δ ₹ Cr','Net Δ ₹ Cr','Change','OI effect'],rows.map(r=>{
          const old=previous.get(r.strike)
          const oiEffect=old?(r.deltaCall*(r.callOI-old.callOI)/r.callOI+r.deltaPut*(r.putOI-old.putOI)/r.putOI):undefined
          return [r.strike,r.deltaCall,r.deltaPut,r.delta,old?r.delta-old.delta:undefined,oiEffect]
        }))}</>
      case 'Aggressor':return <><p>Simulated buyer- and seller-initiated trades during the current minute. Direction is generated by the simulator.</p>
        {strikes(['CE buys','CE sells','PE buys','PE sells','Δ flow ₹ Cr'],rows.map(r=>{
          const v=r.volume
          return [r.strike,v.askCall,v.call-v.askCall,v.askPut,v.put-v.askPut,r.deltaFlow]
        }))}</>
      case 'Net delta · session':case 'Price × delta':case 'Cumulative net gamma':{
        const gamma=group===2
        return <>{title!=='Net delta · session'&&price()}{series(gamma?'Net GEX · '+units:'Net delta · ₹ Cr',m=>gamma?m.net:m.delta)}
          {title==='Net delta · session'&&series('Delta change since open · ₹ Cr',m=>m.delta-open.delta)}
          {title==='Cumulative net gamma'&&<p>Each minute sums signed GEX across the chain. The cumulative strike profile is below.</p>}
          {gamma&&title==='Cumulative net gamma'?<Cumulative current={current}/>:history(['Spot','Net delta ₹ Cr','Net GEX','Δ GEX · 1m'],m=>[m.spot,m.delta,m.net,m.minute>1?m.net-log[m.minute-2].net:undefined])}</>
      }
      case 'Day-wise net gamma':case 'HHI · 30 sessions':{
        const hhi=title.startsWith('HHI')
        const sessions=runs.filter(r=>r.seed!==seed).slice(0,29)
        return <><p>Up to 30 saved simulations in this browser. Each run uses its own recorded endpoint. Restart adds another run.</p>
          <Grid headers={['Run started (IST)','Minute','Spot',hhi?'HHI':'Net GEX']} rows={[[dateOf(seed),timeOf(minute),spot,hhi?current.hhi:current.net],
            ...sessions.map(r=>{
              const s=pathFor(r.seed,index)[r.minutes-1].close
              const book=chain(s,index,r.minutes,expiry,false)
              return [dateOf(r.seed),timeOf(r.minutes),s,hhi?density(book).hhi:book.net]
            })]}/></>
      }
      case 'Strike profile':case 'Density by strike':return <>
        <p>Share uses |net GEX| across all 41 strikes. Gross absolute net exposure {format(current.gross)} Cr · HHI {format(current.hhi)}</p>
        {strikes(['Call GEX','Put GEX','Net','Share','Distribution'],[...rows].sort((a,b)=>b.share-a.share).map(r=>[r.strike,r.callGex,r.putGex,r.net,pct(100*r.share),'▰'.repeat(Math.round(28*r.share/Math.max(...rows.map(x=>x.share),.001)))]))}</>
      default:return extra()
    }
  }

  function extra(){
    const book=(id:number,e=expiry)=>chain(pathFor(seed,id)[minute-1].close,id,minute,e,false)
    const books=()=>expiries.map((_,i)=>book(instrument,i))
    const ticker=instruments[instrument]
    switch(title){
      case 'ATM IV, straddle & RV':case 'ATM IV & straddle':case 'Decay clock':{
        const anchor=byStrike(current,open.atm)
        const rv=realized(log.slice(-31))
        const remaining=2*open.spot*open.iv/100*Math.sqrt(days/365)/Math.sqrt(2*Math.PI)
        return <>
          <p>ATM IV {pct(current.iv)} · Realized volatility {rv===undefined?'Waiting':pct(rv)} · Current ATM pair ₹{format(current.straddle)} · Opening strike {open.atm}</p>
          {series('Straddle ₹ · rolling ATM',m=>m.straddle)}
          {series('Straddle ₹ · fixed '+open.atm,m=>byStrike(m,open.atm)?.straddle)}
          {title==='Decay clock'?<>
            <p>Time-only ATM approximation: opening spot × opening IV × √(2T/π). Spot and IV held fixed. Current model ₹{format(remaining)} · Observed synthetic pair ₹{format(anchor?.straddle)}.</p>
            <Grid headers={['IST','Days left','Time-only ₹','Fixed pair ₹','Difference ₹']} rows={log.filter(m=>m.minute%15===1||m===current).map(m=>{
              const ref=open.spot*open.iv/100*Math.sqrt(2*m.days/365/Math.PI)
              const actual=byStrike(m,open.atm)?.straddle
              return [timeOf(m.minute),m.days,ref,actual,actual===undefined?undefined:actual-ref]
            })}/></>:history(['ATM','IV %','ATM pair ₹','Opening pair ₹'],m=>[m.atm,m.iv,m.straddle,byStrike(m,open.atm)?.straddle])}
        </>
      }
      case 'Smile, term & ledger':case 'Smile × OI':{
        const maturities=books()
        return <>
          <Grid headers={['Expiry','Days','ATM IV %','Straddle ₹','Δ IV pts vs front']} rows={maturities.map((b,i)=>
            [expiries[i],b.days,b.rows[20].iv*100,b.rows[20].call+b.rows[20].put,(b.rows[20].iv-maturities[0].rows[20].iv)*100])}/>
          <Smile options={rows} showOI={title==='Smile × OI'}/>
          {strikes(['Front IV','Next IV','Far IV','Call OI','Put OI','Δ IV pts'],rows.map((r,i)=>{
            const last=previous.get(r.strike)
            return [r.strike,...maturities.map(b=>pct(b.rows[i].iv*100)),r.callOI,r.putOI,last?(r.iv-last.iv)*100:undefined]
          }))}
          <details><summary>Minute ledger</summary>{history(['ATM IV %','Strike','IV %'],m=>[m.iv,strike,byStrike(m,strike)?.iv&&byStrike(m,strike)!.iv*100])}</details>
        </>
      }
      case 'Straddle ladder':return strikes(['Call','Put','Pair ₹','Lower break-even','Upper break-even','Δ pair ₹'],rows.map(r=>{
        const last=previous.get(r.strike)
        return [r.strike,r.call,r.put,r.straddle,r.strike-r.straddle,r.strike+r.straddle,last?r.straddle-last.straddle:undefined]
      }))
      case 'Straddle by time slot':{
        const size=period||15
        return <Grid headers={['Time slot','Starting ATM','Open pair','High','Low','Last','Change ₹']} rows={Array.from({length:Math.ceil(minute/size)},(_,i)=>{
          const slot=log.slice(i*size,(i+1)*size)
          const k=slot[0].atm
          const pairs=slot.map(m=>byStrike(m,k)?.straddle)
          const end=pairs.at(-1)
          const complete=pairs.every((p):p is number=>p!==undefined)
          return [timeOf(slot[0].minute)+' – '+timeOf(slot.at(-1)!.minute),k,pairs[0],complete?Math.max(...pairs):undefined,complete?Math.min(...pairs):undefined,end,end===undefined?undefined:end-pairs[0]!]
        }).reverse()}/>
      }
      case 'Pin pressure':return <>
        <p>Distance-weighted absolute net GEX. The weight drops to 61% at one implied standard deviation. The share is a concentration measure, not a closing probability.</p>
        {strikes(['Distance','Weighted GEX','Pressure share'],pressure(book(index),spot).map(r=>[r.strike,r.strike-spot,r.weight,pct(100*r.share)]))}</>
      case 'Pin session log':return history(['Spot','Leading strike','Share','Second strike','Lead (pts)'],m=>[m.spot,m.pin.strike,pct(100*m.pin.share),m.runner.strike,(m.pin.share-m.runner.share)*100])
      case 'HHI · session':return <>{series('Concentration · HHI',m=>m.hhi)}
        {history(['HHI','Effective strikes','Top 3 share'],m=>[m.hhi,m.hhi?1/m.hhi:undefined,pct(100*sum(m.rows.map(r=>r.share).sort((a,b)=>b-a).slice(0,3)))])}</>
      case 'HHI · by expiry':return <Grid headers={['Expiry','HHI','Effective strikes','Gross ₹ Cr','Net ₹ Cr']} rows={books().map((b,i)=>{
        const {hhi,gross}=density(b)
        return [expiries[i],hhi,hhi?1/hhi:undefined,gross,b.net]
      })}/>
      case 'Unusual volume':case 'Unusual volume · both indices':{
        const candidates=title==='Unusual volume'?[index]:[0,1]
        const results=candidates.flatMap(i=>{
          const seq=i===index?log:buildSeries(seed,i,expiry)(minute)
          return seq.at(-1)!.rows.map(r=>[instruments[i],r.strike,r.volume.call,r.volume.put,volumeRatio(seq,r.strike),r.net])
        }).sort((a,b)=>Number(b[4]??0)-Number(a[4]??0))
        return <><p>Current minute versus up to 30 prior minutes at the same strike. Minimum 10 observations. A burst is ≥2× this rolling mean.</p>
          <Grid headers={['Index','Strike','Call volume','Put volume','Multiple','Net GEX','Burst']} rows={results.map(r=>[...r,Number(r[4])>=2?'Burst':'—'])}/></>
      }
      case 'Flows by strike':case 'Net by Greek':{
        const totals=rows.map(r=>{
          const seen=scope.map(m=>byStrike(m,r.strike))
          if(seen.some(v=>!v))return [r.strike]
          return [r.strike,strikeVolume(scope,r.strike),...(['deltaFlow','gammaFlow','vegaFlow','thetaFlow'] as const).map(key=>sum(seen.map(v=>v![key])))]
        })
        return <><p>Signed simulated trades · {timeOf(scope[0].minute)} through {timeOf(minute)}, inclusive. ₹ crore exposure at trade time. Gamma per 1% move, vega per IV point, theta per day.</p>
          {title==='Net by Greek'?<>
            {series('Minute delta flow · ₹ Cr',m=>sum(m.rows.map(r=>r.deltaFlow)))}
            <Grid headers={['Greek','Window sum ₹ Cr']} rows={['Delta','Gamma','Vega','Theta'].map((g,i)=>[g,sum(scope.map(m=>sum(m.rows.map(r=>r[(['deltaFlow','gammaFlow','vegaFlow','thetaFlow'] as const)[i]]))))])}/>
          </>:strikes(['Volume','Delta','Gamma','Vega','Theta'],totals)}</>
      }
      case 'Hedge ladder':return <><p>Hypothetical change in delta-neutral hedge for the signed standing book. Current IV, OI and time held fixed. Positive means additional long underlying units.</p>
        <Grid headers={['Shock','Spot','Δ hedge units','Δ hedge ₹ Cr','Net GEX']} rows={[-2,-1,-.5,0,.5,1,2].map(p=>{
          const s=spot*(1+p/100)
          const years=days/365
          const delta=sum(rows.map(r=>{
            const v=r.iv*Math.sqrt(years)
            const d=(Math.log(s/r.strike)+.06*years)/v+v/2
            return (cdf(d)-r.delta)*(r.callOI+r.putOI)
          }))
          return [p+'%',s,-delta*lot,-delta*lot*s/1e7,sum(rows.map(r=>r.shocked(s)))]
        })}/></>
      case 'Strike × expiry grid':{
        const sets=books()
        return <><select aria-label="Grid metric" value={metric} onChange={e=>measure(e.target.value)}>{['GEX','OI','IV'].map(v=><option key={v}>{v}</option>)}</select>
          {strikes(expiries,rows.map((r,i)=>[r.strike,...sets.map(b=>{
            const x=b.rows[i]
            return metric==='GEX'?exposure(x.net):metric==='OI'?x.callOI+x.putOI:pct(100*x.iv)
          })]))}</>
      }
      case 'Stock screener':{
        const stats=instruments.slice(2).map((s,i)=>{
          const b=book(i+2),r=b.rows[20]
          return [s,b.atm,r.iv*100,r.call+r.put,100*(r.call+r.put)/b.atm,b.net]
        })
        const fields=['Stock','ATM','IV %','Pair ₹','Pair % ATM','GEX']
        return <><select aria-label="Rank stocks by" value={sort} onChange={e=>order(e.target.value)}>{fields.slice(2).map(s=><option key={s}>{s}</option>)}</select>
          <Grid headers={fields} rows={stats.sort((a,b)=>Number(b[fields.indexOf(sort)])-Number(a[fields.indexOf(sort)]))} action={r=>{pick(instruments.indexOf(String(r[0])));setPane(1)}}/></>
      }
      case 'Ask Claude':return <Ask key={index+'-'+expiry} context={['Gamma Lab • simulated '+ticker+' • '+timeOf(minute)+' IST • '+expiries[expiry],
        'Spot '+format(spot)+' · net GEX '+format(current.net)+' ₹ Cr/1% · calls positive, puts negative · no observed dealer positions',
        'Strike | Call OI | Put OI | IV | Net GEX | Change since '+timeOf(prior.minute),
        ...rows.map(r=>[r.strike,r.callOI,r.putOI,pct(r.iv*100),r.net,difference(r,previous.get(r.strike)).change].map(format).join(' | '))].join('\n')}/>
      case 'Session replay':return <>{price()}<p>Choose a saved run above to replay from the open. Each minute below jumps the whole simulation to that point.</p>
        {history(['Spot','ATM','Net GEX','Net delta','Leading pin','HHI'],m=>[m.spot,m.atm,m.net,m.delta,m.pin.strike,m.hhi])}</>
      default:throw new Error('Unknown analytics pane')
    }
  }
  return <section className="workbench">
    <details className="card comparison" open={compare} onToggle={e=>showPlans(e.currentTarget.open)}>
      <summary>Compare plans · Essential and Premium</summary>
      <p>Both feature sets are available in this local simulation. Prices have not been set. Choose a pane to open it.</p>
      <div className="labScroll"><table><thead><tr><th>Pane or feature</th><th>Essential</th><th>Premium</th></tr></thead>
        <tbody>{groups.map(([name,...items],i)=><React.Fragment key={name}>
          <tr><th colSpan={3}>{name}</th></tr>{items.map((label,j)=><tr key={label}>
            <td><button onClick={()=>{setGroup(i);setPane(j+1);pin(undefined);showPlans(false)}}>{label} <ArrowUpRight size={12}/></button></td>
            <td>{j<essential[i]?'✓ Included':'—'}</td><td>✓ Included</td>
          </tr>)}</React.Fragment>)}</tbody>
      </table></div>
    </details>
    <aside className="card panes">{groups.map(([name,...items],i)=><React.Fragment key={name}>
      <button aria-expanded={group===i} onClick={()=>{setGroup(i);setPane(1);pin(undefined)}}>{name}<span>{items.length}</span></button>
      {group===i&&items.map((label,j)=><button key={label} className={pane===j+1?'current':''} onClick={()=>setPane(j+1)}>{label}</button>)}
    </React.Fragment>)}</aside>
    {panels.includes(title)?<div className="deskStack">
      {(title===panels[2]||title===panels[3])&&<div className="deskNav"><select aria-label="Change window" value={period} onChange={e=>windowSize(+e.target.value)}>
        {[1,5,15,30,0].map(n=><option key={n} value={n}>{n?n+'m':'Since open'}</option>)}</select></div>}
      <DeskPane key={title} {...{title,seed,minute,index,select,seek,expiry,choose,log,base:prior}}/>
    </div>:title==='Price × gamma'?<PriceGamma seed={seed} minute={minute} index={index} select={select} seek={seek} expiry={expiry} choose={choose}/>:<div className="card readings">
      <h2><Layers/>{title}</h2>
      <div className="labTools">
        <select aria-label="Analytics underlying" value={instrument} onChange={e=>{(group===6?pick:select)(+e.target.value);pin(undefined)}}>
          {instruments.map((s,i)=>(group===6?i>=2:i<2)&&<option key={s} value={i}>{s}</option>)}</select>
        <select aria-label="Simulated expiry" value={expiry} onChange={e=>choose(+e.target.value)}>{expiries.map((s,i)=><option key={s} value={i}>{s}</option>)}</select>
        <select aria-label="Comparison window" value={period} onChange={e=>windowSize(+e.target.value)}>{[1,3,5,10,15,30,0].map(n=><option key={n} value={n}>{n?n+'m':'Since open'}</option>)}</select>
        {title==='Strike history'&&<select aria-label="Fixed strike" value={strike} onChange={e=>pin(+e.target.value)}>
          {[...new Set([...rows.map(r=>r.strike),strike])].sort((a,b)=>a-b).map(k=><option key={k}>{k}</option>)}</select>}
      </div>
      <div className="labMeta">Simulation · {instruments[instrument]} · {timeOf(minute)} IST · Spot {format(spot)} · ATM {atm} · {days.toFixed(2)} days left · {lot} units/lot</div>
      <div className="labBody">{render()}</div>
      <details><summary>Method and coverage · simulation only</summary>
        <p>Illustrative European options, three model expiries and five fictional stocks. OI in contracts. Calls positive and puts negative for GEX. Delta uses long calls and long puts. These are scenarios, not observed participant positions. ₹ Cr = ₹10 million. Full session starts at 09:15 IST. A dash indicates unavailable comparisons.</p>
        <p>VOLEX here means change in contracts × vega × lot. RV uses up to 30 one-minute log returns, annualized at 375 × 252. HHI sums squared absolute net GEX shares. The listed future and trade directions are generated. Window comparisons start at {timeOf(startMinute)} IST. Select a strike to inspect its history.</p>
      </details>
    </div>}
  </section>
}

function Cumulative({current}:{current:Minute}){
  let total=0
  return <Grid headers={['Strike','Net GEX','Running sum']} rows={current.rows.map(r=>[r.strike,r.net,total+=r.net])}/>
}

function Smile({options,showOI}:{options:Minute['rows'],showOI:boolean}){
  const peak=Math.max(...options.flatMap(r=>[r.callOI,r.putOI]))
  const ivs=options.map(r=>r.iv)
  const min=Math.min(...ivs)
  const max=Math.max(...ivs)
  return <div className="trace"><div>IV smile {showOI?'· green calls / red puts':''}<small>IV {pct(min*100)} to {pct(max*100)}</small></div>
    <svg viewBox="0 0 820 120" preserveAspectRatio="none" role="img" aria-label="Implied volatility by strike">
      {showOI&&options.map((r,i)=><g key={r.strike}>{[r.callOI,r.putOI].map((oi,j)=>
        <rect key={j} x={i*20+2+8*j} y={120-oi/peak*100} width="7" height={oi/peak*100} fill={j?'#ff647b88':'#38d7ac88'}/>)}</g>)}
      <polyline points={ivs.map((v,i)=>(10+20*i)+','+(106-100*(v-min)/(max-min||1))).join(' ')} stroke="#bf9cff" strokeWidth="2" fill="none"/>
    </svg><small>{options[0].strike}<span>{options.at(-1)!.strike}</span></small></div>
}
