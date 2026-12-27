import React,{useMemo,useState,useRef,useLayoutEffect} from 'react'
import {ChevronDown,Maximize2,Minimize2,GripVertical,X,ArrowDown,ArrowUp} from 'lucide-react'
import {buildSeries,expiries,Minute,sum} from './analytics'
import {timeOf} from './session'
import {aggressors,comparisons,deltaIndices,positioning,priorClose,reference,universe,WindowType} from './deltaModel'
import './delta.css'

type Props={seed:number,minute:number,index:number,select:(i:number)=>void,seek:(m:number)=>void,start:()=>void}
type Reading=ReturnType<typeof positioning>
type Tape=ReturnType<typeof aggressors>
const signed=(v?:number,d=0)=>v===undefined?'—':v.toLocaleString('en-IN',{signDisplay:'exceptZero',maximumFractionDigits:d})
const price=(v:number)=>v.toLocaleString('en-IN',{maximumFractionDigits:2})
const cr=(v?:number)=>v===undefined?'—':signed(v,1)+' Cr'
const pc=(v?:number)=>v===undefined?'—':signed(v,1)+'%'
const tone=(v?:number)=>v===undefined||!v?'':v>0?'dlUp':'dlDown'
const grossMax=(values:(number|undefined)[])=>Math.max(...values.map(v=>Math.abs(v??0)),.000001)
const time=(n:number)=>timeOf(n).padStart(5,'0')

function Switch({choices,value,onChange}:{choices:string[],value:string,onChange:(s:string)=>void}){
  return <div className="dlSwitch">{choices.map(c=><button key={c} aria-pressed={value===c} onClick={()=>onChange(c)}>{c}</button>)}</div>
}

function PositionSummary({data,period,base,now,chart}:{data:Reading,period:WindowType,base?:Minute,now:Minute,chart:boolean}){
  const {net,calls,puts,share,short,long,coverage,matched,biggest}=data
  const comparison=period==='vs prev close'?'Modelled prior close':base?time(base.minute)+' – '+time(now.minute)+' IST':'Insufficient history'
  const direction=net===undefined?'Unavailable':net>0?'▲ Long Δ added':net<0?'▼ Short Δ added':'Flat Δ'
  return <>
    <div className={'dlSummary '+tone(net)}>
      <div><strong>{direction}</strong><b>{comparison}</b><small>{period}</small></div>
      <div><b>{period} <strong>{cr(net)}</strong></b>
        <div>Calls <strong>{cr(net===undefined?undefined:calls)}</strong> · Puts <strong>{cr(net===undefined?undefined:puts)}</strong></div>
        <div>{share===undefined?'No classified changes yet':Math.round(Math.max(share,1-share)*100)+'% of gross initiated Δ leans '+(share>.5?'long':share<.5?'short':'balanced')}</div>
        {biggest&&<div>Largest move · {biggest.side} {price(biggest.strike)} · {biggest.leg?.label} <strong>{cr(biggest.leg?.initiated)}</strong></div>}
        <small>Price and OI inference · simulation</small>
      </div>
    </div>
    {chart&&<table className="dlSummaryTable" aria-label="Positioning summary"><thead><tr><th>Reading</th><th>Δ · Cr</th><th>Interpretation</th></tr></thead>
      <tbody>
        <tr><th>State</th><td>{cr(data.state)}</td><td>Standing long-option delta</td></tr>
        <tr><th>Flow</th><td>{cr(data.flow)}</td><td>OI change at current delta</td></tr>
        <tr><th>Initiated</th><td className={tone(net)}>{cr(net)}</td><td>{direction}</td></tr>
        <tr><td>Split</td><td colSpan={2}><div className="dlSplit"><b className="dlDown">{cr(-short)}</b><div><i style={{width:(share===undefined?0:100*(1-share))+'%'}}/></div><b className="dlUp">{cr(long)}</b></div></td></tr>
        <tr><td>Read</td><td colSpan={2}>{matched}/41 strikes matched · {coverage===undefined?'No ΔOI':Math.round(100*coverage)+'% of matched |ΔOI| classified'} · {price(data.units)} units</td></tr>
      </tbody>
    </table>}
  </>
}

function useStrikeScroll(){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=ref.current
    const row=box?.querySelector('[data-atm]')
    if(box && row) box.scrollTop+=row.getBoundingClientRect().top-box.getBoundingClientRect().top+(row.clientHeight-box.clientHeight)/2
  },[])
  return ref
}

function Matrix({data,now}:{data:Reading,now:Minute}){
  const max=grossMax(data.rows.flatMap(r=>[r.net,r.call?.initiated,r.put?.initiated]))
  const cell=(n?:number)=><td style={{background:n?'color-mix(in srgb,'+(n<0?'#fc4169':'#12cbb2')+' '+Math.round(60*Math.abs(n)/max)+'%,transparent)':undefined}}>{signed(n,1)}</td>
  const scroll=useStrikeScroll()
  return <div ref={scroll} className="dlMatrix"><table><thead><tr>{['Strike','Calls','ΔOI · units','Initiated Δ','Puts','ΔOI · units','Initiated Δ','Net initiated'].map((h,i)=>
    <th key={i} className={i===1||i===2||i===3?'dlUp':i>=4&&i<7?'dlDown':''}>{h}</th>)}</tr></thead>
    <tbody>{data.rows.map(r=><tr key={r.strike} data-atm={r.strike===now.atm||undefined} className={r.strike===now.atm?'dlAtm':''}>
      <th>{price(r.strike)}</th><td className={tone(r.call?.initiated)}>{r.call?.label??'—'}</td><td>{signed(r.call&&r.call.oi*now.lot)}</td>{cell(r.call?.initiated)}
      <td className={tone(r.put?.initiated)}>{r.put?.label??'—'}</td><td>{signed(r.put&&r.put.oi*now.lot)}</td>{cell(r.put?.initiated)}{cell(r.net)}
    </tr>)}</tbody></table></div>
}

function Bar({v,max}:{v?:number,max:number}){
  const scale=50*Math.abs(v??0)/max
  return <div className="dlAxis" title={cr(v)}>{v===undefined?'—':<b className={tone(v)} style={{width:scale+'%',left:(v<0?50-scale:50)+'%'}}/>}</div>
}

function Ladder({data,now}:{data:Reading,now:Minute}){
  const rows=data.rows
  const maxState=grossMax(rows.map(r=>r.state))
  const maxFlow=grossMax(rows.flatMap(r=>[r.call?.flow,r.put?.flow]))
  const maxInit=grossMax(rows.flatMap(r=>[r.call?.initiated,r.put?.initiated]))
  const step=rows[0].strike-rows[1].strike
  const scroll=useStrikeScroll()
  return <div className="dlStrikeView">
    <div className="dlStrikeHead"><span>State · as bought</span><span>Flow · call | put</span><span>Initiated · call | put</span></div>
    <div ref={scroll} className="dlStrikeScroll"><div className="dlStrikeRows">
      {rows.map(r=><div className="dlStrike" data-atm={r.strike===now.atm||undefined} key={r.strike} title={price(r.strike)+' · State '+cr(r.state)+' · Initiated '+cr(r.net)}>
        <div><strong style={{color:Math.abs(r.strike-now.spot)<step?'#ffb733':undefined}}>{price(r.strike)}</strong><Bar v={r.state} max={maxState}/></div>
        <Bar v={r.call?.flow} max={maxFlow}/><Bar v={r.put?.flow} max={maxFlow}/>
        {[r.call,r.put].map((leg,i)=><div key={i} title={leg?.label??'No matching leg'}><em className={leg?.label.includes('Short')?'dlDown':i?'dlBlue':'dlUp'}/><Bar v={leg?.initiated} max={maxInit}/></div>)}
      </div>)}
      <div className="dlSpot" style={{top:100*((rows[0].strike-now.spot)/step+.5)/rows.length+'%'}}><b>SPOT {price(now.spot)}</b></div>
    </div></div>
    <div className="dlStrikeHead">{[maxState,maxFlow,maxInit].map((v,i)=><span key={i}>±{cr(v).replace('+','')}</span>)}</div>
  </div>
}

function Timeline({data,seek}:{data:Tape,seek:(n:number)=>void}){
  const [depth,zoom]=useState(0)
  const [hover,inspect]=useState<number>()
  const samples=data.times.slice(depth?-depth:0)
  const count=samples.length
  const x=(i:number)=>1000*(i+.5)/count
  const y=(value:number)=>150-1.49*value
  const position=(e:React.MouseEvent<SVGSVGElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect()
    return Math.max(0,Math.min(count-1,Math.floor((e.clientX-rect.left)*count/rect.width)))
  }
  const i=Math.min(hover??count-1,count-1)
  const t=samples[i]
  return <div className="dlTime">
    <div className="dlChartTitle">Bars · interval Δ balance &nbsp; / &nbsp; White line · cumulative
      <button aria-label="Zoom out aggressor" disabled={!depth} onClick={()=>zoom(depth===60?120:0)}>−</button>
      <button aria-label="Zoom in aggressor" disabled={depth===60} onClick={()=>zoom(depth===0?120:60)}>+</button>
    </div>
    <svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label="Delta aggressor balance by minute"
      onMouseMove={e=>inspect(position(e))} onMouseLeave={()=>inspect(undefined)} onClick={e=>seek(samples[position(e)].minute)}>
      {[100,50,0,-50,-100].map(n=><line key={n} x1="0" x2="1000" y1={y(n)} y2={y(n)} stroke={n?'#18181e':'#515569'}/>)}
      {samples.map((s,j)=><rect key={s.minute} x={1000*j/count} width={800/count} y={Math.min(150,y(s.interval??0))}
        height={Math.abs(s.interval??0)*1.49} fill={(s.interval??0)>0?'#397cca':'#a96925'} opacity=".8"/>)}
      <polyline fill="none" stroke="#e9edf6" strokeWidth="1.5" points={samples.map((s,j)=>x(j)+','+y(s.running??0)).join(' ')}/>
      {hover!==undefined&&<line x1={x(i)} x2={x(i)} y1="0" y2="300" stroke="#707b91" strokeDasharray="3 3"/>}
    </svg>
    {[100,50,0,-50,-100].map(v=><span key={v} style={{top:y(v)/3+'%'}}>{pc(v)}</span>)}
    <div className="deskAxis">{Array.from({length:Math.min(8,count)},(_,j)=><span key={j}>{time(samples[Math.round(j*(count-1)/Math.max(1,Math.min(8,count)-1))].minute)}</span>)}</div>
    {hover!==undefined&&<div className="dlTooltip" style={{left:Math.max(0,Math.min(70,x(i)/10-12))+'%'}}>
      <b>{time(t.minute)} IST · Minute ending</b>
      {['Interval Δ','Cumulative Δ','Calls · buy − sell','Puts · buy − sell','Contracts','Spot'].map((label,k)=><div key={label}>{label}<strong>{[pc(t.interval),pc(t.running),pc(t.ce),pc(t.pe),price(t.volume),price(t.spot)][k]}</strong></div>)}
    </div>}
  </div>
}

function Aggressor({log,seek}:{log:Minute[],seek:Props['seek']}){
  const [timeline,set]=useState(true)
  const data=useMemo(()=>aggressors(log),[log])
  const last=data.times.at(-1)!
  // Illustrative book imbalance, independent from the trade classifier.
  const resting=(put:boolean)=>{
    let depth=0,diff=0
    for(const leg of log.at(-1)!.rows){
      const size=put?leg.putOI:leg.callOI
      const imbalance=.7*Math.sin(last.minute/7+leg.strike/500+(put?2:0))
      diff+=imbalance*size
      depth+=size
    }
    return depth?100*diff/depth:undefined
  }
  return <>
    <div className="termBar"><Switch choices={['Timeline','By strike']} value={timeline?'Timeline':'By strike'} onChange={s=>set(s==='Timeline')}/>
      <span>Δ balance <b className="dlBlue">{pc(last.running)}</b> since first tick</span><span>Calls <b className="dlBlue">{pc(data.ce)}</b> buy − sell</span>
      <span>Puts <b className="dlOrange">{pc(data.pe)}</b> buy − sell</span>
      <span>Read <b>100% synthetic</b></span><span>Resting · model <b>{pc(resting(false))} / {pc(resting(true))}</b> CE / PE</span>
    </div>
    {timeline?<Timeline data={data} seek={seek}/>:<div className="dlMatrix"><table><thead><tr><th>Strike</th><th>Contracts</th><th>Call Δ units</th><th>Put Δ units</th><th>Balance</th></tr></thead>
      <tbody>{data.strikes.map(r=><tr key={r.strike}><th>{price(r.strike)}</th><td>{price(r.volume)}</td>
        <td>{signed(r.call*log[0].lot)}</td><td>{signed(r.put*log[0].lot)}</td><td className={tone(r.balance)}>{pc(r.balance)}</td></tr>)}</tbody></table></div>}
    <div className="termFoot">Simulated trade direction · Signed delta divided by gross absolute delta volume · Click a minute to replay.</div>
  </>
}

function Position({data,log,period,close,seek}:{data:Reading,log:Minute[],period:WindowType,close:Minute,seek:Props['seek']}){
  const [style,set]=useState('Table')
  const m=log.at(-1)!
  const base=reference(log,period,close)
  const past=useMemo(()=>style==='History'?log.map((entry,i)=>{
    const ref=reference(log.slice(0,i+1),period,close)
    return {time:entry.minute,...positioning(entry,ref)}
  }).reverse():[],[style,log,period,close])
  return <>
    <div className="termBar"><Switch choices={['Chart','Table','History']} value={style} onChange={set}/>
      <strong className={tone(data.net)}>{cr(data.net)}</strong></div>
    <PositionSummary chart={style==='Chart'} data={data} period={period} base={base} now={m}/>
    {style==='Chart'?null:style==='Table'?<Matrix data={data} now={m}/>:<div className="dlMatrix"><table>
        <thead><tr>{['Minute','State','Flow','Calls','Puts','Initiated'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{past.map(r=><tr key={r.time}><td><button onClick={()=>seek(r.time)}>{time(r.time)}</button></td><td>{cr(r.state)}</td><td>{cr(r.flow)}</td>
          <td>{cr(r.net===undefined?undefined:r.calls)}</td><td>{cr(r.net===undefined?undefined:r.puts)}</td><td className={tone(r.net)}>{cr(r.net)}</td></tr>)}</tbody>
      </table></div>}
  </>
}

export function Delta({seed,minute,index,select,seek,start}:Props){
  const [expiry,choose]=useState(0)
  const [period,compare]=useState<WindowType>('Since open')
  const [hidden,hide]=useState<number[]>([])
  const [single,stack]=useState(false)
  const [reverse,swap]=useState(false)
  const [split,resize]=useState(50)
  const [max,expand]=useState<number>()
  const [collapsed,fold]=useState<number[]>([])
  const series=useMemo(()=>universe.map(i=>buildSeries(seed,i,expiry)),[seed,expiry])
  const books=useMemo(()=>series.map(load=>load(minute)),[series,minute])
  const closes=useMemo(()=>universe.map(i=>priorClose(i,expiry)),[expiry])
  const [selected,pick]=useState(index?2:0)
  const log=books[selected]
  const now=log.at(-1)
  const base=reference(log,period,closes[selected])
  const data=useMemo(()=>now?positioning(now,base):undefined,[now,base])
  const titles=['Delta · positioning','Delta · by strike','Delta · aggressor']
  const visible=(n:number)=>!hidden.includes(n)
  function change(i:number){pick(i);if(i!==1)select(i===2?1:0)}
  function card(i:number){
    if(!visible(i)||!now||!data)return null
    return <section key={i} className={'terminal dlWindow '+(max===i?'termFull':'')} onKeyDown={e=>{if(e.key==='Escape')expand(undefined)}}>
      <div className="terminalTitle"><button aria-expanded={!collapsed.includes(i)} onClick={()=>fold(collapsed.includes(i)?collapsed.filter(n=>n!==i):[...collapsed,i])}>
        <GripVertical/><small>{'ABC'[i]}</small>{titles[i]}<ChevronDown/></button>
        <button aria-label={'Expand '+titles[i]} onClick={()=>{fold(collapsed.filter(n=>n!==i));expand(max===i?undefined:i)}}>{max===i?<Minimize2/>:<Maximize2/>}</button>
        <button aria-label={'Remove '+titles[i]} onClick={()=>{hide([...hidden,i]);expand(undefined)}}><X/></button>
      </div>
      {!collapsed.includes(i)&&<>
        <div className="termBar"><select aria-label={titles[i]+' index'} value={selected} onChange={e=>change(+e.target.value)}>{deltaIndices.map((s,j)=><option key={s} value={j}>{s}</option>)}</select>
          <select aria-label={titles[i]+' expiry'} value={expiry} onChange={e=>choose(+e.target.value)}>{expiries.map((s,j)=><option key={s} value={j}>{s}</option>)}</select>
          {i!==2&&<Switch choices={i?comparisons.slice(-2):comparisons} value={period} onChange={v=>compare(v as WindowType)}/>}
          {i===1&&!comparisons.slice(-2).includes(period)&&<small>{period} change</small>}
        </div>
        {i===0?<Position key={selected} data={data} log={log} period={period} close={closes[selected]} seek={seek}/>:
          i===1?<Ladder key={selected} data={data} now={now}/>:<Aggressor log={log} seek={seek}/>}
      </>}
    </section>
  }
  if(!now)return <section className="card labIntro">This workspace needs option data. Only simulation currently provides it.<button onClick={start}>Start simulation</button></section>
  const paired=visible(0)&&visible(1)&&!single
  return <div className="deltaBoard">
    <div className="dlTicker">{books.map((book,i)=>{
      const f=book.at(-1)!
      const move=(f.spot/closes[i].spot-1)*100
      return <button key={i} aria-pressed={i===selected} title="Change from simulated previous close" onClick={()=>change(i)}>{deltaIndices[i]} <b>{price(f.spot)}</b>
        <strong className={tone(move)}>{pc(move)}</strong><small>GEX {cr(f.net)}</small></button>
    })}<span>ATM IV <b>{now.iv.toFixed(2)}%</b></span><small>vs model close · expiry GEX</small></div>
    <div className="dlTools"><span>Simulated · {time(minute)} IST · {expiries[expiry]}</span>
      <button onClick={()=>stack(!single)}>{single?'Two columns':'Stack panels'}</button>
      <button onClick={()=>swap(!reverse)}>{reverse?'Move timeline down':'Move timeline up'}</button>
      {paired&&<><input type="range" min="32" max="68" aria-label="Top panel split" value={split} onChange={e=>resize(+e.target.value)}/>
        <button onClick={()=>resize(50)}>Even sizes</button></>}
      {hidden.map(i=><button key={i} onClick={()=>hide(hidden.filter(n=>n!==i))}>+ {titles[i]}</button>)}
    </div>
    {reverse&&card(2)}
    <div className={'dlPair '+(paired?'dlPaired':'')} style={{'--split':split+'%'} as React.CSSProperties}>{card(0)}{card(1)}</div>
    {!reverse&&card(2)}
    <details className="termFoot"><summary>How to read Delta · model assumptions</summary>
      <p>All panels follow the selected model expiry and replay minute. ₹ crore = delta × contracts × lot × current spot / 10 million. State assumes long options. Flow applies change in OI to current leg deltas. Initiated uses premium direction to sign absolute OI changes. Unchanged premium leaves nonzero changes unclassified. Only matched strikes contribute to comparisons.</p>
      <p>Previous close is a model reference using the opening price and overnight time adjustment. The simulator generates bid- and ask-side trades. OI and premium changes cannot identify actual participants. Resting imbalance is a separate synthetic depth scenario. No live order book is used.</p>
    </details>
  </div>
}
