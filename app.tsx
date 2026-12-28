import {Updates} from './Updates'
import React, {useEffect, useMemo, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {createChart, CandlestickSeries, HistogramSeries, ColorType, UTCTimestamp} from 'lightweight-charts'
import {chain,Chain,colors,labels,exposure,createHistory,openingSpots,windows,Lookback,Snapshot} from './options'
import {Layers,LayoutGrid,Activity,Radio,Clock3,Maximize2,Minimize2,ChartCandlestick,SlidersHorizontal,ChevronDown,Database,BookOpen,Terminal,Check,Copy,Settings2,RefreshCw} from 'lucide-react'
import './app.css'
import {Heatmap} from './Heatmap'
import {Workspace} from './Workspace'
import {PriceGamma} from './PriceGamma'
import {pathFor,bookmarks,saveRun,Run} from './session'
import './workspace.css'
import {Desk} from './Desk'
import './night.css'
import './type.css'
import {Volatility} from './Volatility'
import {Delta} from './Delta'
import {ArrowUpRight} from 'lucide-react'

type Bar = {time:number, open:number, high:number, low:number, close:number,gex?:number}
type Feed = {bars:Bar[], last:number|null,options?:Snapshot}
type Status = {indices:Record<string,Feed>, closed:boolean, configured:boolean, now:number}
const symbols = ['NIFTY','SENSEX']
const names = ['NIFTY 50','SENSEX']
const clock = (ms:number) => new Date(ms).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})
const date = () => new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})
const price = (x?:number) => x?.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}) ?? '—'

function Terrain({id}:{id:number}){
  const color = id ? '#ae80ff' : '#418aff'
  return <svg className="art" viewBox="0 0 360 144" preserveAspectRatio="none" aria-hidden>
    <defs><linearGradient id={'tone'+id}><stop stopColor={color} stopOpacity="0"/><stop offset=".56" stopColor={color}/><stop offset="1" stopColor={color} stopOpacity=".48"/></linearGradient></defs>
    {Array.from({length:36},(_,i)=>{
      const t=i/35
      const path=Array.from({length:181},(_,j)=>{
        const x=j*2
        const peak=(center:number,width:number)=>Math.exp(-(((x-center)/width)**2))
        const y=101+45*t-(83-33*t)*peak(230+78*t,48+16*t)-34*peak(100+90*t,42)-48*peak(395-42*t,40)+12*Math.sin(x/32+5*t+id)
        return (j?'L':'M')+x+' '+y.toFixed(2)
      }).join('')
      return <path key={i} d={path} fill="none" stroke={'url(#tone'+id+')'} strokeWidth=".95" opacity={1-t*.73}/>
    })}
  </svg>
}
const art=[<Terrain id={0}/>,<Terrain id={1}/>]

function simulation(seed:number){
  const histories=symbols.map(()=>createHistory())
  const sessions=symbols.map((_,i)=>pathFor(seed,i))
  const cache:Record<string,Feed>[]=[]
  return (minute:number)=>{
    while(cache.length<minute){
      const n=cache.length
      const indices:Record<string,Feed>={}
      symbols.forEach((s,i)=>{
        const bar=sessions[i][n]
        const options=histories[i](n+1,chain(bar.close,i,n+1))
        indices[s]={bars:[...(cache[n-1]?.[s].bars??[]),{...bar,gex:options.net}],last:bar.time,options}
      })
      cache.push(indices)
    }
    return cache[minute-1]
  }
}

function Chart({feed,interval,levels}:{feed?:Feed,interval:number,levels:boolean}){
  const el=useRef<HTMLDivElement>(null)
  const bars=feed?.bars
  useEffect(()=>{
    if(!bars?.length || !el.current) return
    const chart=createChart(el.current,{autoSize:true,layout:{fontSize:11,fontFamily:getComputedStyle(el.current).fontFamily,background:{type:ColorType.Solid,color:'#070709'},textColor:'#98a7bd'},grid:{vertLines:{color:'#17171b'},horzLines:{color:'#17171b'}},timeScale:{timeVisible:true,secondsVisible:false}})
    const data=new Map<number,Bar>()
    for(const b of bars){
      const time=Math.floor((b.time+19800)/(60*interval))*60*interval
      const p=data.get(time)
      data.set(time,p?{...b,time,open:p.open,high:Math.max(p.high,b.high),low:Math.min(p.low,b.low)}:{...b,time})
    }
    const candles=chart.addSeries(CandlestickSeries)
    const points=[...data.values()] as (Bar & {time:UTCTimestamp})[]
    candles.setData(points)
    if(feed?.options){
      const lines=levels?feed.options.levels:[]
      const prices=lines.filter((v):v is number=>v!==undefined)
      candles.applyOptions({autoscaleInfoProvider:(base:()=>import('lightweight-charts').AutoscaleInfo|null)=>{
        const info=base()
        if(info?.priceRange && prices.length){
          info.priceRange.minValue=Math.min(info.priceRange.minValue,...prices)
          info.priceRange.maxValue=Math.max(info.priceRange.maxValue,...prices)
        }
        return info
      }})
      candles.priceScale().applyOptions({scaleMargins:{top:.09,bottom:.34}})
      prices.forEach((value,i)=>{
        if(prices.indexOf(value)!==i) return
        const title=labels.filter((_,j)=>lines[j]===value).join(' / ')
        candles.createPriceLine({price:value,color:colors[lines.indexOf(value)],lineWidth:1,lineStyle:2,title})
      })
      const histogram=chart.addSeries(HistogramSeries,{priceScaleId:'gex',title:'GEX',priceFormat:{type:'custom',formatter:exposure}})
      histogram.priceScale().applyOptions({scaleMargins:{top:.74,bottom:.01}})
      histogram.setData(points.map(b=>({time:b.time,value:b.gex!,color:b.gex!>=0?colors[0]:colors[1]})))
      chart.applyOptions({localization:{timeFormatter:(t:UTCTimestamp)=>new Date(Number(t)*1000).toISOString().slice(11,16)}})
    }
    chart.timeScale().fitContent()
    return ()=>chart.remove()
  },[bars,interval,levels])
  return <div ref={el} className="plot">{!bars?.length && <>
    <div className="empty"><span><ChartCandlestick size={27}/></span><strong>Waiting for market data</strong><small>Prices will appear when the local feed records ticks.</small></div>
    <div className="axis">{['09:15','10:15','11:15','12:15','13:15','14:15','15:30'].map(t=><small key={t}>{t}</small>)}</div></>}</div>
}

function StrikeGex({options,name}:{options:Snapshot,name:string}){
  const [all,setAll]=useState(false)
  const [period,choose]=useState<Lookback>(0)
  const rows=all?options.rows:options.rows.slice(14,27)
  const values=options.changes.get(period)!
  const peak=Math.max(0,...Array.from(values.values(),v=>Math.abs(v)))
  return <aside className="card strikes" aria-label={name+' simulated GEX by strike'}>
    <h2><Layers/>GEX by strike<button onClick={()=>setAll(!all)}>{all?'Near ATM':'All strikes'}</button></h2>
    <div className="gexPeriod" role="group" aria-label="Simulated GEX comparison">
      <button aria-pressed={!period} onClick={()=>choose(0)}>Net GEX</button>
      <span>Change</span>
      {windows.map(n=><button key={n} aria-pressed={period===n} aria-label={'GEX change over '+n+' simulated minutes'} onClick={()=>choose(n)}>{n}m</button>)}
    </div>
    <div className="scale"><span>Strike</span><span>{period?'Decrease':'Negative'}<span>0</span>{period?'Increase':'Positive'}</span><span>₹ Cr / 1%</span></div>
    <div className="distribution">
      {[...rows].reverse().map(r=>{
        const value=values.get(r.strike)
        const positive=(value??0)>=0
        const width=50*Math.abs(value??0)/(peak||1)
        const detail=period?value===undefined?'No matching strike '+period+'m ago':
          'Net '+exposure(r.net)+' · '+period+'m ago '+exposure(r.net-value)+' · Change '+exposure(value):
          'Call '+exposure(r.callGex)+' · Put '+exposure(r.putGex)
        return <div key={r.strike} className={'strike '+(r.strike===options.atm?'atMoney':'')}
          title={name+' · '+r.strike+' · '+detail}>
          <span>{r.strike.toLocaleString('en-IN')}</span>
          <div><b style={{width:width+'%',left:(positive?50:50-width)+'%',background:colors[positive?0:1]}}/></div>
          <span style={{color:value?colors[positive?0:1]:'#98a7bd'}}>{value===undefined?'—':exposure(value).replace(' Cr','')}</span>
        </div>
      })}
    </div>
    <div className="strikeNote">{period?'Simulated Δ GEX · '+period+'m ago → now':'Simulated net GEX · ATM highlighted'}
      {period>0&&values.size<options.rows.length&&<div>— No matching strike at that minute</div>}
    </div>
  </aside>
}

function OptionTable({options,name}:{options:Chain,name:string}){
  const [full,setFull]=useState(false)
  const rows=full?options.rows:options.rows.slice(13,28)
  const peak=Math.max(...options.rows.map(r=>Math.abs(r.net)))
  return <section className="card chain">
    <h2><Layers/>{name} · Simulated option chain
      <button onClick={()=>setFull(!full)}>{full?'Around ATM':'All 41 strikes'}</button>
    </h2>
    <p>Single expiry · {options.days.toFixed(2)} days left · Assumed lot {options.lot} · OI in contracts · GEX in ₹ crore per 1% spot move</p>
    <div className="scroll"><table>
      <thead><tr>{['Call OI','Call ₹','Call GEX','Strike','IV','Put ₹','Put OI','Put GEX','Net GEX by strike'].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.strike} className={r.strike===options.atm?'atm':''}>
        <td>{r.callOI.toLocaleString('en-IN')}</td><td>{price(r.call)}</td>
        <td style={{color:colors[0]}}>{r.callGex.toFixed(2)}</td>
        <th>{r.strike.toLocaleString('en-IN')}{r.strike===options.atm?' ATM':''}</th>
        <td>{(100*r.iv).toFixed(2)}%</td><td>{price(r.put)}</td><td>{r.putOI.toLocaleString('en-IN')}</td>
        <td style={{color:colors[1]}}>{r.putGex.toFixed(2)}</td>
        <td><div className="profile"><span><b style={{background:colors[r.net>=0?0:1],
          width:50*Math.abs(r.net)/(peak||1)+'%',left:50+50*Math.min(0,r.net)/(peak||1)+'%'}}/></span>{r.net.toFixed(2)}</div></td>
      </tr>)}</tbody>
    </table></div>
    <details><summary>Simulation assumptions</summary>
      <p>All 41 strikes contribute. Simulated open interest evolves by strike around fixed opening levels. GEX change subtracts the same strike’s earlier net GEX and includes changes in spot, IV, time and open interest. Missing comparisons show a dash.</p>
      <p>European Black–Scholes pricing uses 6% annual interest, zero dividends and ACT/365. Signed GEX = gamma × contracts × lot × spot² × 0.01, divided by 10 million for ₹ crore. Calls count positive and puts negative by assumption. Dealer positions are unknown.</p>
      <p>Walls mark the largest absolute exposure on each side. The flip is the closest interpolated sign change over the strike range with fixed IV and OI. Max pain minimizes total intrinsic payout. Histogram bars show end-of-interval net exposure. Candles use the simulated clock.</p>
    </details>
  </section>
}

function Guide(){
  const command=String.raw` .\.venv\Scripts\python.exe probe.py --check-live`.trim()
  const [copied,set]=useState(false)
  return <><p>During market hours, open PowerShell in the gamma-lab folder. Run this command and enter your TOTP, then MPIN.</p>
    <button className="code" onClick={async()=>{await navigator.clipboard.writeText(command);set(true)}}>{command} {copied?<Check/>:<Copy/>}</button>
    <p>The check stops after two fresh timestamps per index or 90 seconds. The chart reads accepted local records for today. Use probe.py without flags for continuous single-index collection.</p></>
}

function ticksOf(indices:Status['indices']){
  return [...new Set(Object.values(indices).flatMap(f=>f.bars.map(b=>b.time)))].sort((a,b)=>a-b)
}

function App(){
  const [data,set]=useState<Status>()
  const [error,fail]=useState(false)
  const [now,setNow]=useState(Date.now())
  const [index,select]=useState(0)
  const [interval,change]=useState(1)
  const [page,navigate]=useState(location.hash.split('?')[0]==='#delta'?6:location.hash.startsWith('#volatility')?7:0)
  const [large,expand]=useState(false)
  const [help,show]=useState(false)
  const [busy,spin]=useState(false)
  async function refresh(){
    spin(true)
    try{
      const response=await fetch('/api/status',{cache:'no-store'})
      if(!response.ok) throw Error()
      const next:Status=await response.json()
      set(old=>JSON.stringify(old?.indices)===JSON.stringify(next.indices)?{...next,indices:old!.indices}:next)
      fail(false)
    }catch{fail(true)}finally{spin(false)}
  }
  useEffect(()=>{
    refresh()
    const poll=setInterval(refresh,5000)
    const timer=setInterval(()=>setNow(Date.now()),1000)
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){expand(false);show(false)}}
    window.addEventListener('keydown',close)
    return ()=>{clearInterval(poll);clearInterval(timer);window.removeEventListener('keydown',close)}
  },[])
  const [demo,simulate]=useState<Record<string,Feed>>()
  const [archive,view]=useState<{day:string,indices:Status['indices']}>()
  const [dates,list]=useState<string[]>()
  const [archiveError,warn]=useState(false)
  const request=useRef(0)
  async function recordings(day=''){
    const ticket=++request.current
    warn(false)
    try{
      const response=await fetch('/api/archive'+(day?'?day='+encodeURIComponent(day):''),{cache:'no-store'})
      if(!response.ok)throw Error()
      const result=await response.json()
      if(ticket!==request.current)return
      list(result.dates)
      if(day){
        const session={day,indices:result.indices}
        if(!ticksOf(session.indices).length)throw Error()
        engine.current=null
        simulate(undefined)
        view(session)
        position(1)
        pause(true)
        navigate(1)
      }
    }catch{if(request.current===ticket)warn(true)}
  }
  const [point,position]=useState(1)
  const stamps=useMemo(()=>archive?ticksOf(archive.indices):[],[archive])
  const [runs,remember]=useState(bookmarks)
  const [seed,setSeed]=useState(0)
  const [limit,setLimit]=useState(0)
  const [storageError,setStorageError]=useState(false)
  const [speed,setSpeed]=useState(1)
  const [paused,pause]=useState(false)
  const [levels,toggle]=useState(true)
  const engine=useRef<ReturnType<typeof simulation>|null>(null)
  function start(run?:Run){
    request.current++
    view(undefined)
    const id=run?.seed??Date.now()
    engine.current=simulation(id)
    setSeed(id)
    setLimit(run?.minutes??151)
    simulate(engine.current(run?1:151))
    pause(!!run)
  }
  useEffect(()=>{
    if(['#delta','#volatility'].includes(location.hash.split('?')[0])){
      const params=new URLSearchParams(location.hash.split('?')[1])
      const run=runs.find(r=>r.seed===Number(params.get('run')))
      const at=Number(params.get('at'))
      start(run)
      if(run&&Number.isInteger(at)&&at>0&&at<=run.minutes)simulate(engine.current!(at))
      if(params.get('index')==='1')select(1)
      pause(true)
    }
  },[])
  const enabled=!!demo
  const cursor=archive?point:demo?.NIFTY.bars.length??0
  const end=archive?stamps.length:limit
  function seek(n:number){
    if(archive){pause(true);position(Math.min(end,Math.max(1,n)));return}
    if(!engine.current)return
    pause(true)
    simulate(engine.current(Math.min(limit,Math.max(1,n))))
  }
  useEffect(()=>{
    if(!enabled || !limit)return
    try{remember(saveRun({seed,minutes:limit}))}catch{setStorageError(true)}
  },[seed,limit,enabled])
  useEffect(()=>{
    if((!enabled&&!archive) || paused || cursor>=(archive?end:375)) return
    const timer=setTimeout(()=>{
      if(archive)position(cursor+1)
      else if(engine.current){
        simulate(engine.current(cursor+1))
        setLimit(old=>Math.max(old,cursor+1))
      }
    },2000/speed)
    return ()=>clearTimeout(timer)
  },[enabled,paused,cursor,speed,archive,end])
  const recorded=useMemo(()=>{
    if(!archive)return undefined
    const entries:Record<string,Feed>={}
    for(const name of symbols){
      const bars=archive.indices[name].bars.filter(b=>b.time<=stamps[point-1])
      entries[name]={bars,last:bars.at(-1)?.time??null}
    }
    return entries
  },[archive,point,stamps])
  const source=recorded??demo??data?.indices
  const feed=source?.[symbols[index]]
  const options=feed?.options
  const titles=['Market overview','Price chart','Data monitor','Analytics workspace','Gamma explorer','Gamma desk','Delta workspace','Volatility workspace']
  useEffect(()=>{document.title='Gamma Lab · '+titles[page]},[page])
  const state=error?'Server offline':!data?'Connecting':data.closed?'Market closed':'Session hours'
  return <>
  <header><div className="wrap top"><div className="brand"><span><Layers size={23}/></span>Gamma Lab</div>
  <nav>{[0,5,4,1,3,2].map(i=>{
    const Icon=[LayoutGrid,ChartCandlestick,Activity,Layers,Activity,LayoutGrid][i]
    return <button key={i} className={page===i?'active':''} onClick={()=>navigate(i)}><Icon/>{['Overview','Price chart','Data monitor','Analytics','Price × gamma','Gamma desk'][i]}</button>
  })}<a className={'dlLink '+(page===6?'active':'')} href={demo?'#delta?run='+seed+'&at='+cursor+'&index='+index:'#delta'} target="_blank" rel="noopener" title="Open simulated Delta in a new tab">Delta <ArrowUpRight size={14}/></a><a className={"dlLink "+(page===7?"active":"")} href={demo?"#volatility?run="+seed+"&at="+cursor+"&index="+index:"#volatility"} target="_blank" rel="noopener">Volatility <ArrowUpRight size={14}/></a></nav>
  <div className="right"><span className="status"><i/>{state}</span><button title="Feed setup" onClick={()=>show(true)}><Settings2/></button></div></div></header>
  <Updates/>
  <main className={'wrap '+(page===4?'gammaPage':page===5?'deskPage':page>=6?'deltaPage':'')}><div className="heading"><h1>{titles[page]}</h1><div><Clock3/>{date()} <b>{clock(now)} IST</b><button title="Refresh local data" onClick={refresh}><RefreshCw className={busy?'spin':''}/></button></div></div>
  <div className="mode">
    <button aria-pressed={!demo&&!archive} onClick={()=>{request.current++;view(undefined);simulate(undefined);engine.current=null}}>Kotak feed</button>
    <button aria-pressed={enabled} onClick={()=>{if(!demo)start()}}>Simulation</button>
    <button aria-pressed={!!archive} onClick={()=>recordings()}>Recordings</button>
    {dates&&<select aria-label="Recorded session" value={archive?.day??''} onChange={e=>{if(e.target.value)recordings(e.target.value)}}>
      <option value="">{dates.length?'Select IST date':'No archived ticks'}</option>
      {dates.map(day=><option key={day}>{day}</option>)}</select>}
    {archiveError&&<span>Archive unavailable · restart dashboard.cmd</span>}
    {archive&&<><span>Recorded index bars · {archive.day} · {clock(stamps[point-1]*1000)} IST</span>
      <button onClick={()=>{if(point===end)position(1);pause(point!==end&&!paused)}}>{point===end?'Replay':paused?'Play':'Pause'}</button></>}
    {demo&&<><span>Simulated prices · {clock(demo.NIFTY.last!*1000)} IST</span>
    {demo.NIFTY.bars.length===375?<b>Session ended</b>:<button onClick={()=>pause(!paused)}>{paused?'Resume':'Pause'}</button>}
    <button onClick={()=>start()}>Restart</button></>}
  </div>
  {(demo||archive)&&<div className="replay">
    {demo&&<select aria-label="Saved simulation" value={seed} onChange={e=>start(runs.find(r=>r.seed===+e.target.value))}>
      {runs.map(r=><option key={r.seed} value={r.seed}>{new Date(r.seed).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})} IST · {r.minutes}m</option>)}
    </select>}
    <button onClick={()=>seek(cursor-1)} disabled={cursor===1}>{archive?'Previous':'−1m'}</button>
    <input type="range" aria-label="Replay session" min={1} max={end} value={cursor} onChange={e=>seek(+e.target.value)}/>
    <button onClick={()=>seek(cursor+1)} disabled={cursor===end}>{archive?'Next':'+1m'}</button>
    <button onClick={()=>{seek(end);pause(false)}}>Latest</button>
    <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[1,2,5,10].map(s=><option key={s} value={s}>{s}×</option>)}</select>
    {storageError&&<span>Browser storage unavailable</span>}
  </div>}
  {page===7&&<Volatility key={seed} seed={seed} minute={demo?cursor:0} index={index} seek={seek}/>}
  {page===6&&<Delta key={seed} seed={seed} minute={demo?cursor:0} index={index} select={select} seek={seek} start={()=>start()}/>}
  {page===5&&<Desk key={seed} seed={seed} minute={demo?cursor:0} index={index} select={select} seek={seek} start={()=>start()}/>}
  {page===4&&<PriceGamma key={seed} seed={seed} minute={demo?cursor:0} index={index} select={select} seek={seek} start={()=>start()}/>}
  {page===3&&<Workspace key={seed} seed={seed} minute={demo?cursor:0} index={index} select={select} runs={runs} start={()=>start()} seek={seek}/>}
  {page===0&&<section className="indices">{symbols.map((s,i)=>{
    const f=source?.[s]
    return <button key={s} className={'card index '+(index===i?'selected':'')} onClick={()=>select(i)}>
      {art[i]}<div className="symbol"><span className="badge">{i?'B':'N'}</span>{names[i]}<small>{i?'BSE':'NSE'}</small></div>
      <div className="price">{price(f?.bars.at(-1)?.close)} <small>{demo?'Simulated':f?.last?'Last recorded · '+clock(f.last*1000):archive?'No ticks yet':'No ticks today'}</small></div>
      <div className="metrics">{['ATM strike','Net GEX / 1%','Gamma flip'].map((label,j)=><div key={label}>{label}<strong>{f?.options?[f.options.atm,exposure(f.options.net),f.options.flip?.toFixed(1)??'Not found'][j]:'—'}</strong></div>)}</div>
    </button>
  })}</section>}
  {page<2&&<div className={'layout '+(options?'paired':page?'solo':'')}>
    <section className={'card chart '+(large?'large':'')}><div className="toolbar"><ChartCandlestick/><select aria-label="Index" value={index} onChange={e=>select(+e.target.value)}>{names.map((n,i)=><option key={n} value={i}>{n}</option>)}</select><ChevronDown/>
    <div className="period">{[1,5,15,30].map(n=><button key={n} className={interval===n?'chosen':''} onClick={()=>change(n)}>{n}m</button>)}</div>
    <button title="Expand or restore chart" onClick={()=>expand(!large)}>{large?<Minimize2/>:<Maximize2/>}</button></div>
    {options&&<div className="gex"><span>Simulated GEX · ₹ crore / 1% move</span><strong style={{color:colors[options.net>=0?0:1]}}>{exposure(options.net)}</strong><label><input type="checkbox" checked={levels} onChange={()=>toggle(!levels)}/> Gamma levels</label></div>}
    <Chart feed={feed} interval={interval} levels={levels}/>
    <footer><span><i/>{demo?'Simulation · '+clock(feed!.last!*1000)+' IST':feed?.last?'Last tick '+clock(feed.last*1000)+' IST':'Awaiting feed'}</span><a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Lightweight Charts™ by TradingView</a></footer></section>
    {options&&<StrikeGex options={options} name={names[index]}/>}
    {(!page||options)&&<aside className={'card '+(options?'levelStrip':'')}><h2><Layers/>Gamma levels</h2>
    {labels.map((label,i)=><div className="row" key={label}><em style={{background:colors[i]}}/>{label}<strong>{options?options.levels[i]?.toLocaleString('en-IN',{maximumFractionDigits:2})??'Not found':'—'}</strong></div>)}
    <p>{options?'Simulation · Calls positive, puts negative':'Estimated from option chains · Analytics pending'}</p></aside>}
  </div>}
  {options&&page<2&&<>
    <Heatmap key={index} options={options} name={names[index]} seek={seek}/>
    <OptionTable options={options} name={names[index]}/>
  </>}
  {(page===0||page===2)&&<section className="card monitor"><h2><Radio/>Kotak feed status<button onClick={()=>show(true)}>Feed setup <Terminal/></button></h2>
    <div className="feeds">{['Kotak Neo','NIFTY 50','SENSEX','Chain snapshots'].map((s,i)=>{
      const last=data?.indices[symbols[i-1]]?.last
      return <div key={s}>{s}<strong><i/>{error?'Offline':i===0?data?.configured?'Config found':'Check setup':i===3?'Pending':last?(now/1000-last>60?'Stale':'Recent tick'):'Waiting'}</strong></div>
    })}</div></section>}
  {page===2&&<section className="card detail"><h2><Database/>Local archive</h2>{symbols.map(s=><div className="row" key={s}>{s}<strong>{data?.indices[s].bars.length} recorded minutes today</strong></div>)}<Guide/></section>}
  </main>
  {help&&<dialog open><h2>Feed setup<button onClick={()=>show(false)}>Close</button></h2><Guide/></dialog>}
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
