import React,{useState,useMemo} from 'react'
import {buildSeries,Minute,expiries,realized,byStrike} from './analytics'
import {deltaIndices,universe} from './deltaModel'
import './volatility.css'

const palette=['#459fff','#a77dff','#00d7c2','#a6b4ce']
const time=(minute:number)=>new Date((554+minute)*60000).toISOString().slice(11,16)
const fmt=(x:number)=>x.toLocaleString('en-IN',{maximumFractionDigits:2})
type Point={x:number,label:string,values:number[]}
function Plot({points,names,dual=false,spot,click}:{points:Point[],names:string[],dual?:boolean,spot?:number,click?:(x:number)=>void}){
  const [hover,set]=useState<number>()
  const first=points[0].x,last=points.at(-1)!.x
  const x=(v:number)=>65+610*(v-first)/(last-first||1)
  const axis=(i:number)=>dual&&i>=2?1:0
  const scales=[0,1].map(a=>{
    const vals=points.flatMap(p=>p.values.filter((v,i)=>axis(i)===a&&Number.isFinite(v)))
    const lo=Math.min(...vals),hi=Math.max(...vals),pad=(hi-lo||1)*.12
    return {min:lo-pad,range:hi-lo+2*pad}
  })
  const y=(v:number,i:number)=>420-380*(v-scales[axis(i)].min)/scales[axis(i)].range
  const p=points[hover??points.length-1]??points.at(-1)!
  return <><div className="vlLegend">{names.map((n,i)=>n&&<span key={n} style={{color:palette[i]}}>{n}  {Number.isFinite(p.values[i])?fmt(p.values[i]):'—'}</span>)}</div>
  <svg viewBox="0 0 740 465" preserveAspectRatio="none" onMouseLeave={()=>set(undefined)} onMouseMove={e=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const pos=first+((e.clientX-rect.left)*740/rect.width-65)/610*(last-first)
    set(points.reduce((best,r,i)=>Math.abs(r.x-pos)<Math.abs(points[best].x-pos)?i:best,0))
  }} onClick={()=>click?.(p.x)}>
    {Array.from({length:6},(_,i)=><g key={i}>
      <path d={'M65 '+(40+i*76)+'h610'} stroke="#191b23"/>
      {scales.map((s,j)=>Number.isFinite(s.min)&&<text key={j} x={j?682:58} y={44+i*76} textAnchor={j?'start':'end'} fill={j?'#00d7c2':'#90a6c6'}>{dual&&!j?'₹':''}{(s.min+s.range*(1-i/5)).toFixed(2)}{j||!dual?'%':''}</text>)}
    </g>)}
    {points.map((r,i)=>i%Math.ceil(points.length/6)===0&&<text key={i} x={x(r.x)} y="445" textAnchor="middle" fill="#8fa7cc">{r.label}</text>)}
    {names.map((n,i)=>n&&<g key={n} stroke={palette[i]} fill="none">
      <path strokeWidth="1.7" strokeDasharray={dual&&i===1?'3 3':dual&&i===3?'7 4':undefined} d={points.map((r,k)=>Number.isFinite(r.values[i])?((k&&Number.isFinite(points[k-1].values[i])?'L':'M')+x(r.x)+' '+y(r.values[i],i)):'').join(' ')}/>
      {points.map((r,k)=>Number.isFinite(r.values[i])&&(points.length<50||r===p)&&<circle key={k} cx={x(r.x)} cy={y(r.values[i],i)} r={r===p?4:2} fill="#06070a"/>)}
    </g>)}
    {spot!==undefined&&<g stroke="#db9e21"><path d={'M'+x(spot)+' 35v385'} strokeDasharray="4 4"/><text x={x(spot)+4} y="26" stroke="none" fill="#ffbd37">{fmt(spot)}</text></g>}
    <path d={'M'+x(p.x)+' 40v380'} stroke="#8991a8" strokeDasharray="2 5"/>
    <text x={x(p.x)} y="461" textAnchor="middle" fill="white">{p.label}</text>
  </svg></>
}

export function sessionIV(log:Minute[],fixed:boolean,window:number){
  let value=0,volume=0
  return log.map((m,i)=>{
    const row=byStrike(m,fixed?log[0].atm:m.atm)
    const weight=row?row.volume.call+row.volume.put:0
    const premium=row?row.call+row.put:NaN
    if(weight){value+=premium*weight;volume+=weight}
    const rv=realized(log.slice(Math.max(0,i-window),i+1))
    return {x:i+1,label:time(i+1),values:[premium,volume?value/volume:NaN,row?row.iv*100:NaN,rv??NaN]}
  })
}
function tabs(labels:string[],current:string,change:(s:string)=>void){
  return labels.map(l=><button key={l} aria-pressed={current===l} onClick={()=>change(l)}>{l}</button>)
}
export function Volatility({seed,minute,index,seek}:{seed:number,minute:number,index:number,seek:(n:number)=>void}){
  const [id,setId]=useState(index===1?1:0)
  const [exp,setExp]=useState(0)
  const [fixed,fix]=useState(false),[vwap,weight]=useState(true),[rv,show]=useState(true)
  const [period,periodSet]=useState('20m'),[mode,modeSet]=useState('Smile'),[view,viewSet]=useState('Chart')
  const [full,expand]=useState(-1)
  const series=useMemo(()=>expiries.map((_,i)=>buildSeries(seed,id,i)),[seed,id])
  if(!minute)return <p>Start simulation to view volatility.</p>
  const logs=series.map(f=>f(minute)),books=logs.map(l=>l[minute-1])
  const now=books[exp],log=logs[exp]
  const history=sessionIV(log,fixed,parseInt(period))
  const atm=(m:Minute)=>byStrike(m,m.atm)!
  const term=mode==='Term'||mode==='By expiry'
  const ledger=mode==='Ledger'
  const points=term?books.map((m,i)=>({x:[2,9,30][i],label:[2,9,30][i]+'D',values:[atm(m).iv*100]})):
    ledger?log.map((m,i)=>({x:i+1,label:time(i+1),values:[atm(m).iv*100]})):
    now.rows.map(r=>({x:r.strike,label:fmt(r.strike),values:books.map(m=>byStrike(m,r.strike)!.iv*100)}))
  const names=term||ledger?['ATM IV %']:expiries.map((n,i)=>mode==='All smiles'||i===exp?n+' IV %':'')
  const chart=view==='Chart'&&mode!=='By expiry'
  const picker=<><select aria-label="Underlying" value={id} onChange={e=>setId(+e.target.value)}>{universe.map((u,i)=><option key={u} value={u}>{deltaIndices[i]}</option>)}</select>
    <select aria-label="Expiry" value={exp} onChange={e=>setExp(+e.target.value)}>{expiries.map((n,i)=><option value={i} key={n}>{n}</option>)}</select></>
  return <div className="vl">
    {['ATM IV, straddle & realized volatility','Volatility smile, term & ledger'].map((title,i)=>
      <section key={title} className={full===i?'vlFull':''}>
        <header>IV · {title}<button onClick={()=>expand(full===i?-1:i)}>{full===i?'Restore':'Expand ↗'}</button></header>
        {i===0?<><div>{picker}<button aria-pressed={rv} onClick={()=>show(!rv)}>RV</button>
          {tabs(['10m','20m','30m','60m'],period,periodSet)}
          <button aria-pressed={fixed} onClick={()=>fix(!fixed)}>At-open strike</button>
          <button aria-pressed={vwap} onClick={()=>weight(!vwap)}>VWAP</button></div>
          <small>Strike {fmt(fixed?log[0].atm:now.atm)} · Annualized RV from minute returns · VWAP uses combined leg volume</small>
          <Plot points={history} names={['Straddle ₹',vwap?'VWAP ₹':'','IV %',rv?'RV '+period+' %':'']} dual click={seek}/>
        </>:<><div>{picker}{tabs(['Smile','All smiles','Term','By expiry','Ledger'],mode,modeSet)}
          {mode!=='By expiry'&&tabs(['Chart','Table'],view,viewSet)}</div>
          <small>ATM <b>{fmt(atm(now).iv*100)}%</b> · {fmt(now.atm)}　 Spot {fmt(now.spot)}　 {now.rows.length} simulated strikes · {time(minute)} IST</small>
          {chart?<Plot key={mode} points={points} names={names} spot={term||ledger?undefined:now.spot} click={ledger?seek:undefined}/>:
            <div className="vlTable"><table><thead><tr><th>{term?'Expiry':ledger?'IST':'Strike'}</th>{names.map(n=>n&&<th key={n}>{n}</th>)}<th>Straddle ₹</th><th>Call ₹</th><th>Put ₹</th></tr></thead>
            <tbody>{points.map((p,k)=>{
              const row=term?atm(books[k]):ledger?atm(log[k]):now.rows[k]
              return <tr key={p.x} onClick={()=>ledger&&seek(p.x)}><td>{p.label}</td>{names.map((n,j)=>n&&<td key={n}>{fmt(p.values[j])}</td>)}<td>{fmt(row.call+row.put)}</td><td>{fmt(row.call)}</td><td>{fmt(row.put)}</td></tr>
            })}</tbody></table></div>}
        </>}
      </section>)}
  </div>
}
