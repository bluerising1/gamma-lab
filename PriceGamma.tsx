import React,{useEffect,useId,useMemo,useRef,useState} from 'react'
import {ChevronDown,Maximize2,Minimize2,Minus,Plus} from 'lucide-react'
import {buildSeries,expiries} from './analytics'
import {fromKotak,PriceFrame as Minute} from './liveGamma'
import {timeOf} from './session'
import {profile,railValue,Point} from './gammaProfile'
import './gamma.css'

const mint='#17e4c1',rose='#ff466a',gold='#efab18',white='#eaf3ff',grey='#8199b6'
const number=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:0})
const signed=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:2,minimumFractionDigits:2,signDisplay:'exceptZero'})
const short=(n:number)=>(n>0?'+':'')+(Math.abs(n)>=1000?(n/1000).toFixed(1)+'K':number(n))
const nearest=(rows:Minute['rows'],value:number)=>rows.reduce((a,b)=>Math.abs(a.strike-value)<Math.abs(b.strike-value)?a:b)
type Props={seed:number,minute:number,index:number,select:(i:number)=>void,seek:(m:number)=>void,
  live?:boolean,login?:()=>void,expiry?:number,choose?:(n:number)=>void,start?:()=>void}

function Stat({label,value,color=white,spot}:{label:string,value?:number,color?:string,spot?:number}){
  return <span className="pgStat">{label}<strong style={{color}}>{value===undefined?'—':number(value)}</strong>
    {value!==undefined&&spot&&<small>{signed(value-spot)} ({signed(100*(value/spot-1))}%)</small>}</span>
}

export function PriceGamma({live,login,seed,minute,index,select,seek,expiry,choose,start}:Props){
  const [session,mode]=useState(false)
  const [hidden,hide]=useState<string[]>(['Heat'])
  const [duration,period]=useState(0)
  const [dex,metric]=useState(false)
  const [zoom,scale]=useState(1)
  const [full,expand]=useState(false)
  const [collapsed,fold]=useState(false)
  const [month,switchMonth]=useState(0)
  const [cursor,hover]=useState<{x:number,y:number}>()
  const [size,resize]=useState({w:1200,h:580})
  const box=useRef<HTMLDivElement>(null)
  const id=useId().replace(/:/g,'')
  const series=useMemo(()=>buildSeries(seed,index,expiry??month),[seed,index,expiry,month])
  const [quote,setQuote]=useState<{symbol:string,frame?:Minute,label:string}>()
  const symbol=index?'SENSEX':'NIFTY'
  useEffect(()=>{
    if(!live)return
    let stopped=false
    let timer:number
    const controller=new AbortController()
    async function poll(){
      try{
        const res=await fetch('/api/gamma/'+symbol,{cache:'no-store',signal:controller.signal})
        if(!res.ok)throw Error()
        const result=fromKotak(await res.json())
        if(!stopped)setQuote({symbol,...result})
      }catch{if(!stopped)setQuote({symbol,label:'Unable to read option feed'})}
      if(!stopped)timer=window.setTimeout(poll,5000)
    }
    poll()
    return ()=>{stopped=true;controller.abort();clearTimeout(timer)}
  },[live,symbol])
  const current=live&&quote?.symbol===symbol?quote:undefined
  const history:Minute[]=useMemo(()=>live?(current?.frame?[current.frame]:[]):series(minute),[live,current,series,minute])
  const frame=history.at(-1)
  const model=useMemo(()=>frame?profile(frame,session?1:zoom):undefined,[frame,zoom,session])
  useEffect(()=>{
    if(!box.current)return
    const watch=new ResizeObserver(([e])=>resize({w:Math.round(e.contentRect.width),h:Math.round(e.contentRect.height)}))
    watch.observe(box.current)
    return ()=>watch.disconnect()
  },[collapsed,!!frame])
  useEffect(()=>{
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape')expand(false)}
    window.addEventListener('keydown',close)
    return ()=>window.removeEventListener('keydown',close)
  },[])
  const enabled=(s:string)=>!hidden.includes(s)
  const flag=(s:string,color=mint)=><button key={s} aria-pressed={enabled(s)} style={{'--tone':color} as React.CSSProperties}
    onClick={()=>hide(enabled(s)?[...hidden,s]:hidden.filter(x=>x!==s))}><i/>{s}</button>
  const {w,h}=size
  function plot(m:Minute,curve:ReturnType<typeof profile>){
    const {spot,rows}=m
    const {low,high,step,points,peak,trough,roots,flip}=curve
    const top=23,bottom=h-28
    const right=w-(w<650?50:65)
    const x=(s:number)=>8+(s-low)/(high-low)*(right-8)
    const zero=top+(bottom-top)*.73
    const extent=Math.max(1,...points.map(p=>Math.abs(p.y)))
    const y=(v:number)=>zero/2+top/2-v*(zero-top)*.43/extent
    const nodes=rows.filter(r=>r.strike>=low&&r.strike<=high)
    const maxNode=Math.max(1,...nodes.map(r=>Math.abs(r.net)))
    const barY=(n:number)=>(bottom+zero)/2-n/maxNode*(bottom-zero)*.43
    const calls=rows.reduce((a,b)=>a.callGex>b.callGex?a:b).strike
    const puts=rows.reduce((a,b)=>a.putGex<b.putGex?a:b).strike
    const visible=history.slice(-(duration||history.length))
    const rail=enabled('Rail')
    const end=w-(rail?Math.max(135,Math.round(w*.18)):62)
    const timeX=(i:number)=>10+(end-20)*i/Math.max(1,visible.length-1)
    const spots=visible.map(v=>v.spot)
    const max=Math.max(...spots,spot+3*step,...(enabled('Walls')?[calls]:[]),enabled('Flip')?flip?.x??spot:spot)+step*.7
    const min=Math.min(...spots,spot-3*step,...(enabled('Walls')?[puts]:[]),enabled('Flip')?flip?.x??spot:spot)-step*.7
    const sy=(value:number)=>top+(max-value)*(bottom-top)/(max-min)
    const strikes=rows.filter(r=>r.strike<=max&&r.strike>=min)
    const center=(end+w-58)/2
    const railMax=Math.max(1,...strikes.map(r=>Math.abs(railValue(m,r,dex))))
    const path=points.map((p,i)=>(i?'L':'M')+x(p.x)+' '+y(p.y)).join(' ')
    const tick=Math.max(1,Math.ceil((high-low)*95/(right-8)/step))*step
    const priceAt=cursor?low+(cursor.x-8)/(right-8)*(high-low):spot
    const atSpot=rows.reduce((total,r)=>total+r.shocked(priceAt),0)
    const node=nearest(rows,priceAt)
    const sample=Math.max(0,Math.min(visible.length-1,Math.round(((cursor?.x??end)-10)/(end-20)*(visible.length-1))))
    const hovered=visible[sample]
    const focus=nearest(rows,max-((cursor?.y??sy(spot))-top)*(max-min)/(bottom-top))
    const historic=hovered.rows.find(r=>r.strike===focus.strike)
    const value=dex?historic?.delta:historic?.net
    const line=(x1:number,y1:number,x2:number,y2:number,stroke='#16181e',dash?:string)=>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeDasharray={dash}/>
    const mark=(point:Point,color:string,offset:number)=><g>
      <circle cx={x(point.x)} cy={y(point.y)} r="3.4" fill={color} stroke="#09090c"/>
      <text x={Math.max(28,Math.min(right-24,x(point.x)))} y={y(point.y)+offset} fill={white} textAnchor="middle">{number(point.x)}</text>
    </g>
    const railRows=strikes.map(r=>({strike:r.strike,gex:railValue(m,r,dex)}))
    const tickCount=Math.max(2,Math.floor((end-16)/91))
    return <>
      <div className="pgTools">
        <select aria-label="Gamma index" value={index} onChange={e=>select(+e.target.value)}><option value="0">NIFTY</option><option value="1">SENSEX</option></select>
        <button aria-pressed={!session} onClick={()=>mode(false)}>Profile</button>
        {!live&&<button aria-pressed={session} onClick={()=>mode(true)}>Session</button>}
        {!session?<>{flag('Peak',mint)}{flag('Trough',rose)}{flag('0-cross',gold)}{flag('Fill')}</>:<>
          {['Walls','Flip','Rail','Heat'].map(s=>flag(s))}
          <div>{[60,120,0].map(n=><button key={n} aria-pressed={duration===n} onClick={()=>period(n)}>{n?n/60+'h':'Day'}</button>)}</div>
          <div>{['GEX','DEX'].map((n,i)=><button key={n} aria-pressed={dex===!!i} onClick={()=>metric(!!i)}>{n}</button>)}</div>
        </>}
        <Stat label={symbol} value={spot} color={gold}/>
        {session?<><Stat label="C wall" value={calls} color={mint} spot={spot}/>
          <Stat label="Flip" value={flip?.x} spot={spot}/><Stat label="P wall" value={puts} color={rose} spot={spot}/></>:
          <><span className="pgStat">Net GEX at spot <strong style={{color:m.net>=0?mint:rose}}>{signed(m.net)} Cr</strong></span>
          <Stat label="Zero gamma" value={flip?.x} spot={spot}/></>}
        {!live&&<select aria-label="Gamma expiry" value={expiry??month} onChange={e=>(choose??switchMonth)(+e.target.value)}>{expiries.map((s,i)=><option key={s} value={i}>{s}</option>)}</select>}
      </div>
      <div ref={box} className="pgCanvas" onPointerLeave={()=>hover(undefined)}
        onClick={e=>{
          if(!session)return
          const pos=e.clientX-e.currentTarget.getBoundingClientRect().left
          if(pos<10||pos>end-10)return
          seek(visible[Math.round((pos-10)/(end-20)*(visible.length-1))].minute)
          hover(undefined)
        }}
        onPointerMove={e=>{const rect=e.currentTarget.getBoundingClientRect();hover({x:e.clientX-rect.left,y:e.clientY-rect.top})}}>
        {!session&&<div className="pgZoom"><button aria-label="Zoom out" disabled={zoom<=1} onClick={()=>scale(zoom/2)}><Minus/></button>
          <button aria-label="Zoom in" disabled={zoom>=4} onClick={()=>scale(zoom*2)}><Plus/></button></div>}
        <svg width="100%" height="100%" viewBox={'0 0 '+w+' '+h} role="img" aria-label={symbol+(session?' intraday spot and exposure rail':' hypothetical net gamma exposure by price')}>
          {!session?<><defs>
            {[mint,rose].map((color,i)=><clipPath id={id+i} key={color}><rect x="0" width={right} y={i?y(0):0} height={i?zero-y(0):y(0)}/></clipPath>)}
          </defs>
          {Array.from({length:Math.ceil((high-low)/tick)+1},(_,i)=>Math.ceil(low/tick)*tick+i*tick).filter(k=>k<=high).map(k=><g key={k}>
            {line(x(k),top,x(k),bottom)}<text x={x(k)} textAnchor={x(k)<30?'start':'middle'} y={h-9}>{number(k)}</text></g>)}
          {[-1,-.66,-.33,0,.33,.66,1].map(a=><g key={a}>{line(4,y(a*extent),right,y(a*extent),a?'#15161b':'#646774',a?undefined:'3 3')}
            <text x={right+6} y={y(a*extent)+4}>{short(a*extent)}</text></g>)}
          {[mint,rose].map((color,i)=><g key={color} clipPath={'url(#'+id+i+')'}>
            {enabled('Fill')&&<path d={path+' L'+x(high)+' '+y(0)+' L'+x(low)+' '+y(0)+' Z'} fill={color} opacity=".145"/>}
            <path d={path} stroke={color} strokeWidth="1.7" fill="none"/>
          </g>)}
          {line(0,zero,w,zero)}{line(4,barY(0),right,barY(0),'#454855','3 3')}
          <text x="9" y={zero+15}>Strike nodes · net GEX at current spot · ₹ Cr</text>
          {[1,-1].map(n=><text key={n} x={right+6} y={barY(maxNode*n)+4}>{short(maxNode*n)}</text>)}
          {nodes.map(r=>{
            const width=(right-8)*step/(high-low)*.45
            return <rect key={r.strike} x={x(r.strike)-width/2} y={Math.min(barY(0),barY(r.net))} width={width} height={Math.abs(barY(r.net)-barY(0))} fill={r.net>=0?mint:rose} opacity=".85"/>
          })}
          {enabled('0-cross')&&roots.map(root=><g key={root.x}>
            {line(x(root.x),top,x(root.x),bottom,'#aaaabd','3 3')}{mark(root,gold,-9)}</g>)}
          {line(x(spot),top,x(spot),bottom,'#8d6919')}
          <text fill={gold} x={x(spot)+6} y="16">spot {number(spot)}</text>
          {flip&&enabled('0-cross')&&<text fill={white} textAnchor={flip.x<spot?'end':'start'} x={x(flip.x)+(flip.x<spot?-6:6)} y={flip.x<spot?16:32}>zero gamma {number(flip.x)}</text>}
          {enabled('Peak')&&mark(peak,mint,-9)}
          {enabled('Trough')&&mark(trough,rose,16)}
          {cursor&&<>{line(cursor.x,top,cursor.x,bottom,'#59616e','3 4')}<circle cx={cursor.x} cy={y(atSpot)} r={4} fill={atSpot>=0?mint:rose}/></>}
          </>:<>
            {enabled('Heat')&&visible.map((v,i)=><g key={v.minute}>{v.rows.map(r=>{
              if(r.strike<min||r.strike>max)return null
              const val=railValue(v,r,dex)
              return <rect key={r.strike} x={timeX(i)} width={(end-20)/Math.max(1,visible.length-1)} y={sy(r.strike+step/2)}
                height={sy(0)-sy(step)} fill={val>=0?mint:rose} opacity={Math.min(.36,Math.abs(val/railMax)*.26)}/>
            })}</g>)}
            {strikes.map((r,i)=>i%Math.max(1,Math.ceil(40/(sy(0)-sy(step))))===0&&<g key={r.strike}>
              {line(10,sy(r.strike),w-58,sy(r.strike))}
              {Math.abs(sy(r.strike)-sy(spot))>18&&(!enabled('Walls')||![calls,puts].includes(r.strike))&&
                <text x={w-11} textAnchor="end" y={sy(r.strike)+4}>{number(r.strike)}</text>}
            </g>)}
            {Array.from({length:Math.min(tickCount,visible.length)},(_,i)=>Math.floor(i*visible.length/tickCount)).map(i=>
              <text key={i} x={timeX(i)} y={h-9}>{timeOf(visible[i].minute)}</text>)}
            <polyline fill="none" stroke={gold} strokeWidth="1.55" points={visible.map((r,i)=>timeX(i)+','+sy(r.spot)).join(' ')}/>
            {rail&&<>
              {line(end,6,end,bottom,'#22232b')}{line(center,top,center,bottom,'#232630')}
              <text x={center} textAnchor="middle" y="15">NET {dex?'DEX':'GEX'} · ₹ Cr</text>
              {railRows.map(r=>{
                const len=(center-end-7)*Math.abs(r.gex)/railMax
                const wall=r.strike===calls||r.strike===puts
                return <rect key={r.strike} x={r.gex<0?center-len:center} width={len} y={sy(r.strike)-4} height={8} rx="1" opacity={wall?1:.64} fill={r.gex>=0?mint:rose}/>
              })}
              <text x={end+5} y={h-9}>{short(-railMax)}</text>
              <text x={w-59} y={h-9} textAnchor="end">{short(railMax)}</text>
            </>}
            {[[calls,'C WALL',mint],[puts,'P WALL',rose],[flip?.x,'FLIP',grey],[spot,'',gold]].map(([value,label,color],i)=>{
              if(typeof value!=='number'||(i<2&&!enabled('Walls'))||(i===2&&!enabled('Flip')))return null
              const pos=sy(value)
              const tag=i===3&&enabled('Walls')?[calls,puts].reduce((y,wall)=>{
                const gap=y-sy(wall)
                return Math.abs(gap)<20?sy(wall)+(gap>0?20:-20):y
              },pos):pos
              return <g key={i}>
                {i<3&&line(10,pos,end-8,pos,String(color),i===2?'3 3':undefined)}
                <text x={end-12} y={pos-6} fill={String(color)} textAnchor="end">{label} {i===2?number(value):''}</text>
                {i!==2&&<>{i===3&&line(end-13,pos,w-56,tag,gold,'2 3')}<rect x={w-56} y={tag-9} width="52" height="18" rx="2" fill={String(color)}/><text fill="#07080a" fontWeight="700" x={w-30} y={tag+4} textAnchor="middle">{number(value)}</text></>}
              </g>
            })}
            {cursor&&<>{line(timeX(sample),top,timeX(sample),bottom,'#7a8496','3 4')}{line(10,sy(focus.strike),w-59,sy(focus.strike),'#7a8496','3 4')}</>}
          </>}
        </svg>
        {cursor&&<div className="pgTip" style={{left:Math.max(0,Math.min(w-252,cursor.x+(cursor.x>w-268?-258:14))),top:Math.max(0,Math.min(h-125,cursor.y+12))}}>
          {session?<><b>{timeOf(hovered.minute)} IST · {number(hovered.spot)}</b>
            <div>Strike <strong>{number(focus.strike)}</strong></div><div>Net {dex?'DEX':'GEX'} <strong>{value===undefined?'Outside chain':signed(value)+' Cr'}</strong></div>
          </>:<><b>Price {number(priceAt)}</b>
            <div>GEX at this price <strong>{signed(atSpot)} Cr</strong></div>
            <div>{number(node.strike)} node at spot <strong>{signed(node.net)} Cr</strong></div>
            <div>vs spot <strong>{signed(priceAt-spot)} pts</strong></div></>}
        </div>}
      </div>
      <div className="pgInfo">{live?current?.label:"Simulation"} · {timeOf(m.minute)} IST · {dex&&session?'DEX in ₹ crore':'GEX in ₹ crore per 1% move'} · {session?'Current levels and strike rail · Click the price trace to replay':'Fixed strike IV and OI · Calls positive, puts negative'}</div>
    </>
  }
  return <section className={'pg '+(full?'pgFull':'')}>
    <div className="pgHeader"><button aria-expanded={!collapsed} onClick={()=>fold(!collapsed)}>Price × gamma <ChevronDown size={13}/></button>
      <button title="Expand or restore gamma panel" onClick={()=>{expand(!full);fold(false)}}>{full?<Minimize2/>:<Maximize2/>}</button>
    </div>
    {!collapsed&&(frame&&model?plot(frame,model):live?<div className="pgStart"><div style={{display:'grid',gap:16,textAlign:'center'}}>
        <strong>{symbol} · Kotak options</strong>
        <span role="status">{current?.label??'Checking option feed…'}</span>
        <span>Requires fresh index prices, call and put premiums and open interest.</span>
        <div><button onClick={()=>select(index?0:1)}>Switch to {index?'NIFTY':'SENSEX'}</button> <button onClick={login}>Kotak session</button> <button onClick={start}>Start simulation</button></div>
      </div></div>:<div className="pgStart">Gamma profiles require option snapshots. <button onClick={start}>Start simulation</button></div>)}
  </section>
}
