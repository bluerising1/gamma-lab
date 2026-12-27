import React,{useLayoutEffect,useRef,useState} from 'react'
import {Grid3X3,ChevronsRight} from 'lucide-react'
import {colors,exposure,Snapshot} from './options'

const rowHeight=11
const formatTime=(minute:number)=>{
  const t=9*60+15+minute-1
  return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')
}
const formatStrike=(strike:number)=>strike.toLocaleString('en-IN')

export function Heatmap({options,name,seek}:{options:Snapshot,name:string,seek:(minute:number)=>void}){
  const {frames,peak}=options
  const [range,setRange]=useState(60)
  const [offset,scrollToMinute]=useState<number|null>(null)
  const [cursor,inspect]=useState<{x:number,y:number}>()
  const canvas=useRef<HTMLCanvasElement>(null)
  const viewport=useRef<HTMLDivElement>(null)
  const [width,resize]=useState(0)
  const limit=range?Math.max(0,frames.length-range):0
  const start=Math.min(limit,offset??limit)
  const visible=frames.slice(start,start+(range||frames.length))
  const strikes=[...new Set(frames.flatMap(f=>[...f.values.keys()]))].sort((a,b)=>b-a)
  const height=strikes.length*rowHeight
  const cell=width/visible.length
  const last=visible[visible.length-1]
  const column=cursor?Math.floor(cursor.x/cell):visible.length-1
  const frame=visible[column]??last
  const strike=cursor?strikes[Math.floor(cursor.y/rowHeight)]??frame.atm:frame.atm
  const reading=frame.values.get(strike)

  useLayoutEffect(()=>{
    const watcher=new ResizeObserver(([entry])=>resize(entry.contentRect.width))
    watcher.observe(viewport.current!)
    return ()=>watcher.disconnect()
  },[])

  useLayoutEffect(()=>{
    if(!width) return
    const el=canvas.current!
    const ratio=window.devicePixelRatio||1
    el.width=Math.round(width*ratio)
    el.height=Math.round(height*ratio)
    const ctx=el.getContext('2d')!
    ctx.scale(ratio,ratio)
    visible.forEach((sample,x)=>{
      strikes.forEach((k,y)=>{
        const value=sample.values.get(k)
        if(value===undefined) return
        ctx.fillStyle=value>=0?colors[0]:colors[1]
        ctx.globalAlpha=.055+.945*Math.sqrt(Math.abs(value)/(peak||1))
        ctx.fillRect(x*cell,y*rowHeight,Math.max(.6,cell-.45),rowHeight-1)
        if(sample.atm===k){
          ctx.globalAlpha=1
          ctx.fillStyle='#d9e8ff'
          ctx.fillRect(x*cell,y*rowHeight+4,cell,2)
        }
      })
    })
  },[options,width,range,start])

  function move(startMinute:number){
    scrollToMinute(startMinute>=limit?null:Math.max(0,startMinute))
    inspect(undefined)
  }
  const stride=[5,10,15,30,60,120,375].find(n=>n*cell>=62)??375
  return <section className="card heat">
    <h2><Grid3X3/>GEX heatmap · {name}
      <div className="heatRange">{[30,60,120,0].map(n=>
        <button key={n} aria-pressed={range===n} onClick={()=>{setRange(n);scrollToMinute(null);inspect(undefined)}}>{n?n+'m':'Session'}</button>)}</div>
    </h2>
    <div className="heatInfo">
      <span>Simulated · {formatTime(frame.minute)} IST</span>
      <strong>{formatStrike(strike)} {strike===frame.atm?'ATM':''}</strong>
      <strong style={{color:reading===undefined?'#9ba9bd':colors[reading>=0?0:1]}}>{reading===undefined?'Outside chain':exposure(reading)}</strong>
      <span>per 1% move</span>
      <div className="heatLegend">−{Math.ceil(peak)}<i/>+{Math.ceil(peak)} Cr</div>
    </div>
    <div className="heatBody">
      <div className="heatAxis">{strikes.map((k,i)=>i%2===0&&<span key={k} style={{top:i*rowHeight}}>{formatStrike(k)}</span>)}</div>
      <div className="heatView" ref={viewport}>
        <canvas ref={canvas} aria-label={name+' simulated net GEX by strike and minute'} title="Click a minute to replay all panels" style={{height}}
          onClick={e=>{
            const selected=visible[Math.floor(e.nativeEvent.offsetX/cell)]
            if(selected){scrollToMinute(null);inspect(undefined);seek(selected.minute)}
          }}
          onPointerMove={e=>inspect({x:e.nativeEvent.offsetX,y:e.nativeEvent.offsetY})}
          onPointerLeave={()=>inspect(undefined)}
          onWheel={e=>{
            const delta=e.deltaX||(e.shiftKey?e.deltaY:0)
            if(delta&&limit){e.preventDefault();move(start+Math.sign(delta)*Math.max(1,Math.round(Math.abs(delta)/cell)))}
          }}/>
        {cursor&&<><div className="heatX" style={{left:(column+.5)*cell}}/><div className="heatY" style={{top:(strikes.indexOf(strike)+.5)*rowHeight}}/></>}
        <div className="heatTimes">{visible.map((f,i)=>i%stride===0&&i<visible.length-1&&
          <span key={f.minute} style={{left:i*cell}}>{formatTime(f.minute)}</span>)}</div>
      </div>
    </div>
    <div className="timeRail">
      <span>{formatTime(visible[0].minute)} – {formatTime(last.minute)} IST</span>
      <input type="range" aria-label="Scroll simulated time" min={0} max={limit} value={start} disabled={!limit}
        aria-valuetext={formatTime(visible[0].minute)+' to '+formatTime(last.minute)+' IST'}
        onChange={e=>move(+e.target.value)}/>
      <button disabled={offset===null} onClick={()=>move(limit)}>{offset===null?'Following latest':'Jump to latest'}<ChevronsRight/></button>
    </div>
    <div className="heatKey">Click a minute to replay all panes &nbsp; / &nbsp; White line · ATM &nbsp; / &nbsp; Dark gaps · outside chain &nbsp; / &nbsp; Brighter cells · larger absolute net GEX</div>
  </section>
}
