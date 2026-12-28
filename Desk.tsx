import {fromKotak,ChainData,KotakFrame,PriceFrame} from './liveGamma'
import React,{useMemo,useState} from 'react'
import {ChevronDown,Maximize2,Minimize2,GripVertical} from 'lucide-react'
import {buildSeries,byStrike,expiries,Minute,pressure,sum} from './analytics'
import {cdf,chain,steps} from './options'
import {timeOf} from './session'
import {distribution,flows,gammaLevels,pinStats,sizePosition,FlowMode,Measure,SizeInputs} from './deskModel'
import './terminal.css'

export const panels=['Cumulative net gamma','Pin pressure','Flows by strike','Density by strike','Position sizing']
const teal='#11e4c8',pink='#ff4568',amber='#f7b52a',white='#eef3ff'
const num=(v?:number,dp=0)=>v===undefined||!Number.isFinite(v)?'—':v.toLocaleString('en-IN',{maximumFractionDigits:dp})
const sign=(v:number,dp=0)=>(v>0?'+':'')+num(v,dp)
const compact=(v:number)=>Math.abs(v)>=1e6?sign(v/1e6,2)+'M':Math.abs(v)>=1000?sign(v/1000,2)+'K':sign(v,1)
const tone=(v:number)=>v<0?pink:teal
const padTime=(m:number)=>timeOf(m).padStart(5,'0')
type Props={live?:boolean,login?:()=>void,seed:number,minute:number,index:number,select:(i:number)=>void,seek:(m:number)=>void,start:()=>void}
type ChartProps={log:Minute[],index:number,expiry:number,seek:Props['seek']}

function Tabs({items,value,change}:{items:string[],value:string,change:(v:string)=>void}){
  return <div className="terminalTabs">{items.map(s=><button key={s} aria-pressed={s===value} onClick={()=>change(s)}>{s}</button>)}</div>
}
function Toggle({name,on,set,color=teal}:{name:string,on:boolean,set:(v:boolean)=>void,color?:string}){
  return <button className="terminalToggle" style={{'--hue':color} as React.CSSProperties} aria-pressed={on} onClick={()=>set(!on)}>{name}</button>
}
function Stat({label,value,color=white,note}:{label:string,value:string,color?:string,note?:string}){
  return <span className="termStat">{label}<b style={{color}}>{value}</b>{note&&<small>{note}</small>}</span>
}
function SeriesSelector({index,select}:{index:number,select:(i:number)=>void}){
  return <select aria-label="Panel index" value={index} onChange={e=>select(+e.target.value)}><option value={0}>NIFTY</option><option value={1}>SENSEX</option></select>
}
function Pane({title,children}:{title:string,children:React.ReactNode}){
  const [open,unfold]=useState(true)
  const [full,expand]=useState(false)
  return <section className={'terminal '+(full?'termFull':'')} onKeyDown={e=>{if(e.key==='Escape')expand(false)}}>
    <div className="terminalTitle"><button aria-expanded={open} onClick={()=>{unfold(!open);expand(false)}}><GripVertical/>{title}<ChevronDown/></button>
      <button aria-label={'Expand or restore '+title} onClick={()=>{unfold(true);expand(!full)}}>{full?<Minimize2/>:<Maximize2/>}</button></div>
    {open&&children}
  </section>
}

function Timeline({log,seek,live}:{log:PriceFrame[],seek:Props['seek'],live?:boolean}){
  const [relative,baseline]=useState(true)
  const [fill,shade]=useState(true)
  const [spot,show]=useState(true)
  const [hover,inspect]=useState<number>()
  const now=log.at(-1)!
  const levels=useMemo(()=>gammaLevels(now),[now])
  const change=now.net-log[0].net
  const values=log.map(m=>m.net-(relative?log[0].net:0))
  const prices=log.map(m=>m.spot)
  const high=Math.max(0,...values),low=Math.min(0,...values)
  const range=high-low||1
  const top=Math.max(...prices),bottom=Math.min(...prices)
  const x=(i:number)=>i/Math.max(1,log.length-1)*1000
  const y=(n:number)=>375-350*(n-low)/range
  const priceY=(n:number)=>375-350*(n-bottom)/(top-bottom||1)
  const path=values.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join(' ')
  const last=values.length-1
  const focus=Math.min(hover??last,last)
  const id=React.useId().replace(/:/g,'')
  const label=(s?:number)=>s===undefined?undefined:sign(s-now.spot)+' pts'
  function position(e:React.MouseEvent<SVGSVGElement>){
    const rect=e.currentTarget.getBoundingClientRect()
    return Math.min(last,Math.max(0,Math.round((e.clientX-rect.left)/rect.width*last)))
  }
  return <>
    <div className="termBar">
      <Toggle name="Fill" on={fill} set={shade}/><Toggle name="Spot" color="#c5cbda" on={spot} set={show}/>
      <Tabs items={['Off open','Absolute']} value={relative?'Off open':'Absolute'} change={v=>baseline(v==='Off open')}/>
      <Stat label="Since first tick" value={compact(change)+' Cr'} color={tone(change)}/>
      <Stat label={'Net gamma now · '+padTime(now.minute)} value={compact(now.net)+' Cr'} color={tone(now.net)}/>
      <Stat label="Flip" value={num(levels.flip)} note={label(levels.flip)}/>
      <Stat label="C wall" value={num(levels.call)} note={label(levels.call)} color={teal}/>
      <Stat label="P wall" value={num(levels.put)} note={label(levels.put)} color={pink}/>
    </div>
    <div className="termChart">
      <svg role="img" aria-label="Minute net gamma and spot" viewBox="0 0 1000 400" preserveAspectRatio="none"
        onMouseMove={e=>inspect(position(e))} onMouseLeave={()=>inspect(undefined)} onClick={e=>seek(position(e)+1)}>
        <defs>{[teal,pink].map((c,i)=><React.Fragment key={c}>
          <linearGradient id={id+'color'+i} x1="0" y1={i} x2="0" y2={1-i}>
            <stop stopColor={c} stopOpacity=".21"/><stop offset="1" stopColor={c} stopOpacity=".018"/>
          </linearGradient>
          <clipPath id={id+'clip'+i}><rect width="1000" y={i?y(0):0} height={i?400-y(0):y(0)}/></clipPath>
        </React.Fragment>)}</defs>
        {spot&&<polyline fill="none" stroke="#778290" opacity=".68" strokeWidth="1" points={prices.map((v,i)=>x(i)+','+priceY(v)).join(' ')}/>}
        <line x1="0" x2="1000" y1={y(0)} y2={y(0)} stroke="#6a7585" strokeDasharray="2 3"/>
        {[teal,pink].map((c,i)=><g key={c} clipPath={'url(#'+id+'clip'+i+')'}>
          {fill&&<path d={path+' L1000 '+y(0)+' L0 '+y(0)+' Z'} fill={'url(#'+id+'color'+i+')'}/>}
          <path d={path} fill="none" strokeWidth="1.6" stroke={c}/>
        </g>)}
        <line x1={x(focus)} x2={x(focus)} y1="0" y2="400" stroke="#bac7df55" strokeDasharray="3 4"/>
        <circle cx={x(focus)} cy={y(values[focus])} fill={tone(values[focus])} r="3"/>
      </svg>
      {Array.from({length:7},(_,i)=>low+i*range/6).map((v,i)=>
        <span className="termY" key={i} style={{top:y(v)/4+'%'}}>{compact(v)}</span>)}
      <b className="termTag" style={{top:y(values[last])/4+'%',background:tone(values[last])}}>{compact(values[last])}</b>
      {hover!==undefined&&<div className="termHover" style={{left:Math.max(0,Math.min(65,x(focus)/10-10))+'%'}}>
        {padTime(log[focus].minute)} IST · {num(prices[focus],2)}<br/>{relative?'Δ GEX':'GEX'} {sign(values[focus],2)} Cr</div>}
      <Axis n={log.length} frames={live?log:undefined}/>
    </div>
    <div className="termFoot">₹ crore per 1% move · Off open = current chain GEX minus first reading · Grey spot uses a separate scale · {live?'Sampled minutes since connection · Tap a point to inspect':'Click to replay.'}</div>
  </>
}

function Axis({n,frames}:{n:number,frames?:PriceFrame[]}){
  const ticks=Math.min(10,n)
  return <div className="deskAxis">{Array.from({length:ticks},(_,i)=><span key={i}>{padTime(frames?.[Math.round((n-1)*i/Math.max(1,ticks-1))]?.minute??(1+Math.round((n-1)*i/Math.max(1,ticks-1))))}</span>)}</div>
}

const pinPalette=['#ff805f','#53acff','#ea78ff','#b7e55a','#60ebd3']
function Pin({log,index,expiry,seek}:ChartProps){
  const [path,trace]=useState(true)
  const [spot,show]=useState(true)
  const m=log.at(-1)!
  const {k,step,held,totals,margin,score,state,band,sigma,distance,lift,boost,row}=pinStats(log)
  const ranked=pressure(chain(m.spot,index,m.minute,expiry,false),m.spot)
  const opening=new Map(log[0].rows.map(r=>[r.strike,r]))
  const first=opening.get(k)
  const [hover,inspect]=useState<number>()
  const center=Math.round((Math.max(...log.map(v=>Math.max(v.spot,v.pin.strike)),k+5*step)+
    Math.min(...log.map(v=>Math.min(v.spot,v.pin.strike)),k-5*step))/(2*step))*step
  const radius=Math.max(6,...log.map(v=>Math.ceil(Math.max(Math.abs(v.spot-center),Math.abs(v.pin.strike-center))/step)))
  const levels=Array.from({length:2*radius+1},(_,i)=>center+(radius-i)*step)
  const height=levels.length*28
  const y=(n:number)=>(levels[0]-n)/step*28+14
  const x=(i:number)=>i*1000/Math.max(1,log.length-1)
  const pos=(e:React.MouseEvent<SVGSVGElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect()
    return Math.max(0,Math.min(log.length-1,Math.round((e.clientX-rect.left)/rect.width*(log.length-1))))
  }
  const sample=log[Math.min(hover??log.length-1,log.length-1)]
  return <>
    <div className="termBar"><Toggle name="Pin path" color="#ad8aff" on={path} set={trace}/><Toggle name="Spot" color="#d8dbe4" on={spot} set={show}/>
      {ranked.slice(0,5).map((r,i)=><strong key={i} style={{color:pinPalette[i]}}>▪ #{i+1} {num(r.strike)}</strong>)}
      <Stat label="Pin" value={num(k)} note={sign(k-m.spot)+' pts from spot'} color={amber}/>
      <Stat label="State" value={state} note={'held '+held+'m'} color={teal}/>
      <Stat label="Conviction" value={score+' / 100'}/>
      <Stat label="Strength" value={num(100*m.pin.share,1)+'%'} note="of pressure"/>
      <Stat label="Runner-up" value={num(m.runner.strike)} note={'margin '+num(margin*100)+'%'}/>
      <Stat label="Model band" value={num(100*band,1)+'%'} note={'within ±'+step+' at expiry'}/>
    </div>
    <div className="pinScroll"><div className="pinGrid">
      <div className="pinLine"><span>Strike</span><span>Pressure · % of #1</span><span>Rank</span><span>ΔOI</span><span>Net GEX</span><span>Led</span></div>
      <strong>Pin path · spot through {padTime(m.minute)} IST</strong>
      <div>{levels.map(strike=>{
        const i=ranked.findIndex(r=>r.strike===strike)
        const r=ranked[i],color=pinPalette[i]??'#176e63'
        const leg=byStrike(m,strike)
        const old=opening.get(strike)
        const share=r&&ranked[0].weight?100*r.weight/ranked[0].weight:0
        return <div className={pinPalette[i]?'pinLine pinRanked':'pinLine'} key={strike} style={{background:pinPalette[i]?color+'14':undefined}}>
          <span style={{color:pinPalette[i]}}>{num(strike)}</span>
          <div><b style={{width:share+'%',background:color}}/></div>
          <span>{r?(i<5?'#'+(i+1)+' ':'')+num(share)+'%':'—'}</span>
          <span>{leg&&old?sign(leg.callOI+leg.putOI-old.callOI-old.putOI):'—'}</span>
          <span style={{color:leg?tone(leg.net):undefined}}>{leg?compact(leg.net):'—'}</span>
          <span>{totals.get(strike)?totals.get(strike)+'m':'·'}</span>
        </div>
      })}</div>
      <div className="pinTrack" style={{height}}>
        <svg width="100%" height={height} viewBox={'0 0 1000 '+height} preserveAspectRatio="none"
          onMouseLeave={()=>inspect(undefined)} onMouseMove={e=>inspect(pos(e))} onClick={e=>seek(pos(e)+1)}>
          {ranked.slice(0,5).map((r,i)=><rect key={i} x="0" width="1000" y={y(r.strike)-14} height="28" fill={pinPalette[i]} opacity=".09"/>)}
          {spot&&<polyline points={log.map((v,i)=>x(i)+','+y(v.spot)).join(' ')} stroke="#9a9eaa" strokeWidth="1" fill="none"/>}
          {path&&log.map((v,i)=>{
            const prev=log[i-1]
            if(!prev)return null
            const held=prev.pin.strike===v.pin.strike
            return <g key={i}>
              {!held&&<line x1={x(i)} x2={x(i)} y1={y(prev.pin.strike)} y2={y(v.pin.strike)} stroke={amber} strokeDasharray="3 3"/>}
              <line x1={x(i-1)} x2={x(i)} y1={y(prev.pin.strike)} y2={y(prev.pin.strike)} stroke={held?'#ac8bff':amber} strokeWidth="5"/>
            </g>
          })}
          <line x1="0" x2="1000" y1={y(k)} y2={y(k)} stroke={amber} opacity=".6"/>
          {hover!==undefined&&<line x1={x(sample.minute-1)} x2={x(sample.minute-1)} y1="0" y2={height} stroke="#8899aa" strokeDasharray="3 3"/>}
        </svg>
        <b style={{top:y(k)}}>PIN {num(k)}</b>
        {spot&&<b style={{top:y(m.spot)+(Math.abs(y(k)-y(m.spot))<20?m.spot>k?-21:21:0)}}>SPOT {num(m.spot)}</b>}
        <Axis n={log.length}/>
      </div>
    </div></div>
    <div className="termBar">
      <Stat label="Γ at pin" value={compact(row.net)+' Cr'} note={first?compact(row.net-first.net)+' Cr vs open':'No open match'}/>
      <Stat label="By tomorrow" value={sign(100*lift,1)+'%'} note="fixed IV and spot"/>
      <Stat label="Distance" value={num(distance,2)+'σ'}/><Stat label="σ to expiry" value={'±'+num(sigma)+' pts'}/>
      <Stat label="Time boost" value={num(boost,2)+'×'} note="vs 5 days"/>
      <Stat label={padTime(sample.minute)} value={'Pin '+num(sample.pin.strike)} note={'Spot '+num(sample.spot)}/>
    </div>
    <details><summary>Pin model · simulation</summary><p>Rank by absolute net GEX weighted by distance in ATM implied standard deviations. Conviction combines consecutive lead time (45%, capped at 60m), lead over runner-up (35%) and concentration (20%, capped at 25% share). Locked ≥80, stable ≥50, shifting ≥25. Led counts all minutes in first place. Model band uses a lognormal expiry distribution at strike IV, not an observed win rate. Gamma units are ₹ crore per 1% move.</p></details>
  </>
}

function Ladder({log,base,kind}:{log:Minute[],base:Minute,kind:'flow'|'density'}){
  const [view,choose]=useState('Chart')
  const [measure,metric]=useState('Gamma')
  const [mode,change]=useState('Positioning')
  const [extra,more]=useState(false)
  const m=log.at(-1)!
  const density=kind==='density'
  const stats=distribution(m,base,measure as Measure)
  const moves=flows(m,base)
  const series:{strike:number,value?:number,cumulative?:number}[]=density?stats.rows:moves.map(r=>({strike:r.strike,value:r[mode as FlowMode]}))
  const values=series.filter(r=>r.value!==undefined)
  const peak=values.reduce<typeof values[number]|undefined>((best,r)=>!best||Math.abs(r.value!)>Math.abs(best.value!)?r:best,undefined)
  const total=sum(values.map(r=>r.value!))
  const max=Math.abs(peak?.value??0)
  const spotLine=100*((m.rows.at(-1)!.strike-m.spot)/(m.rows[1].strike-m.rows[0].strike)+.5)/series.length
  const visible=series.slice(5,36)
  const limit=extra?series:visible
  const stat=(n?:number)=>n===undefined?'—':n.toFixed(3)
  return <>
    <div className="termBar">
      <Tabs items={['Chart','Table']} value={view} change={choose}/>
      {density?<><Tabs items={['Gamma','OI','Fresh']} value={measure} change={metric}/>
        <Stat label="HHI" value={stat(stats.hhi)} color={teal} note={stats.hhi===undefined?'No change':stats.hhi>.18?'High':stats.hhi>.1?'Moderate':'Diffuse'}/>
        <Stat label="Call HHI" value={stat(stats.calls)} color={teal}/>
        <Stat label="Put HHI" value={stat(stats.puts)} color={pink}/>
      </>:<>
        <Tabs items={['Positioning','Charm','Vanna','Hedging']} value={mode} change={change}/>
        <Stat label={'Net '+mode} value={values.length?compact(total):'—'} note={'units · vs '+padTime(base.minute)} color="#37ceff"/>
      </>}
      <Stat label="Peak" value={num(peak?.strike)}/>
      <button className="termLink" aria-pressed={extra} onClick={()=>more(!extra)}>{extra?'Less':'More'}</button>
    </div>
    {view==='Chart'?<>
      <div className="barHead" data-density={density}><span>Strike</span><strong>{density?'Share by strike · '+measure:mode+' by strike'}</strong><span>{density?'%':'Units'}</span>{density&&<span>Cum. %</span>}</div>
      <div className="barScroll">
        <div className="barPlot">
          {limit.map(r=>{
            const v=r.value
            const amount=max&&v!==undefined?50*Math.abs(v)/max:0
            const best=peak?.strike===r.strike
            const color=v===undefined?'#768598':v<0?pink:density?teal:'#39cafa'
            return <div key={r.strike} data-density={density} className={'barLine '+(best?'bestBar':'')} title={'Strike '+num(r.strike)+' · '+(v===undefined?'No comparison':sign(v,3))}>
              <span>{num(r.strike)}</span><div><b style={{width:amount+'%',left:((v??0)<0?50-amount:50)+'%',background:color,color}}/></div>
              <span>{v===undefined?'—':density?sign(v,2):compact(v)}</span>{density&&<span>{num(r.cumulative,1)}</span>}
            </div>
          })}
          <div className="deskSpot" style={{top:(extra?spotLine:(spotLine*41-500)/31)+'%'}}><strong>{num(m.spot,2)}</strong></div>
        </div>
      </div>
      <div className="barScale">{[-1,-.5,0,.5,1].map(n=><span key={n}>{density?num(n*max,1)+'%':compact(n*max)}</span>)}</div>
    </>:<div className="labScroll"><table><thead><tr>{(density?['Strike','Calls','Puts','Signed %','Cum. %']:['Strike','Positioning','Charm','Vanna','Hedging']).map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{limit.map(r=>{
        const i=series.indexOf(r)
        const flow=moves[i],d=stats.rows[i]
        return <tr key={r.strike}><td>{num(r.strike)}</td>{(density?[d.c,d.p,d.value,d.cumulative]:[flow.Positioning,flow.Charm,flow.Vanna,flow.Hedging]).map((v,j)=>
          <td key={j} style={{color:v===undefined?undefined:tone(v)}}>{v===undefined?'—':sign(v,2)}</td>)}</tr>
      })}</tbody></table></div>}
    <div className="termFoot">{density?'Signed share = calls − puts over total absolute legs. Cumulative share and HHI use gross weights. Fresh uses ΔOI since '+padTime(base.minute)+'.':
      'Estimated underlying units · Positioning from ΔOI, charm from time, vanna from IV, hedging from spot (opposite sign). Dashes indicate missing strikes.'}
      {' '}· {values.length}/41 matched · More shows all strikes.</div>
    {!density&&<details><summary>Trade flow · signed simulated prints</summary><div className="labScroll"><table>
      <thead><tr>{['Strike','Volume','Delta','Gamma','Vega','Theta'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{m.rows.map(r=><tr key={r.strike}><td>{num(r.strike)}</td><td>{num(r.volume.call+r.volume.put)}</td>{[r.deltaFlow,r.gammaFlow,r.vegaFlow,r.thetaFlow].map((v,i)=><td key={i}>{sign(v,3)}</td>)}</tr>)}</tbody>
    </table></div></details>}
  </>
}

export function Sizing(){
  const [values,edit]=useState({capital:'100000',risk:'1',entry:'100',stop:'85',lot:'65',cost:'0',slip:'0'})
  const inputs=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.trim()?Number(v):NaN])) as SizeInputs
  const result=sizePosition(inputs)
  const labels:Record<keyof SizeInputs,string>={capital:'Available capital · ₹',risk:'Risk budget · %',entry:'Entry premium · ₹',stop:'Stop premium · ₹',lot:'Units per lot',cost:'Round-trip costs per lot · ₹',slip:'Slippage per unit · ₹'}
  const rupees=(v:number)=>'₹'+num(v,2)
  return <div className="sizeGrid">
    <div className="sizeFields">{(Object.keys(labels) as (keyof SizeInputs)[]).map(k=><label key={k}>{labels[k]}
      <input aria-label={labels[k]} type="number" min="0" step={k==='lot'?1:.01} value={values[k]} onChange={e=>edit({...values,[k]:e.target.value})}/></label>)}</div>
    <div className="sizeResult" aria-live="polite">{result?<>
      <span>Whole lots within both limits</span><strong>{num(result.lots)} {result.lots===1?'lot':'lots'} · {num(result.units)} units</strong>
      {result.lots===0&&<p>One lot exceeds the capital or loss budget.</p>}
      {[['Risk budget',result.budget],['Loss per lot at stop',result.loss],['Planned loss',result.planned],['Premium + costs',result.debit],['Unused risk',result.unused]].map(([name,v])=><div key={name}>{name}<b>{rupees(+v)}</b></div>)}
    </>:<p>Enter positive capital, risk up to 100%, a whole lot size, and a stop below entry. Use up to two decimal places. Costs and stop must be non-negative.</p>}</div>
    <div className="termFoot">Long premium · Paper calculator · Editable example inputs. Lots are limited by both the risk budget and the cash available for premiums and costs. Enter your own lot size. Planned loss assumes exit at the stop with the entered slippage. Actual fills can differ. No orders are placed.</div>
  </div>
}

export function DeskPane({title,log,index,expiry,seed,minute,select,seek,choose,base}:ChartProps&{
  title:string,seed:number,minute:number,select:Props['select'],choose:(e:number)=>void,base:Minute
}){
  const [whole,combine]=useState(false)
  const all=useMemo(()=>[0,1,2].map(i=>buildSeries(seed,index,i)),[seed,index])
  const include=whole&&title===panels[0]
  const history=useMemo(()=>{
    if(!include)return log
    const books=all.map(load=>load(minute))
    return log.map((m,i)=>{
      const rows=m.rows.map((r,j)=>{
        const legs=books.map(b=>b[i].rows[j])
        return {...r,callGex:sum(legs.map(a=>a.callGex)),putGex:sum(legs.map(a=>a.putGex)),
          net:sum(legs.map(a=>a.net)),shocked:(s:number)=>sum(legs.map(a=>a.shocked(s)))}
      })
      return {...m,rows,net:sum(rows.map(r=>r.net))}
    })
  },[log,minute,include,all])
  return <Pane title={title}>
    {title===panels[4]?<Sizing/>:<>
      <div className="termBar deskSelect"><SeriesSelector index={index} select={select}/>
        <select aria-label={title+' expiry'} value={expiry} disabled={include} onChange={e=>choose(+e.target.value)}>{expiries.map((v,i)=><option key={i} value={i}>{v}</option>)}</select>
        {title===panels[0]&&<Toggle name="Whole book" on={whole} set={combine}/>}
        <small>Simulation · {padTime(minute)} IST</small>
      </div>
      {title===panels[0]?<Timeline log={history} seek={seek}/>:
       title===panels[1]?<Pin log={log} index={index} expiry={expiry} seek={seek}/>:
       <Ladder log={log} base={base} kind={title===panels[2]?'flow':'density'}/>}
    </>}
  </Pane>
}

export function Desk(props:Props){
  return props.live?<LiveDesk {...props}/>:<SimulationDesk {...props}/>
}

function SimulationDesk({seed,minute,index,select,seek,start}:Props){
  const [expiry,choose]=useState(0)
  const [window,compare]=useState(0)
  const [panel,focus]=useState('All panels')
  const [columns,layout]=useState(false)
  const load=useMemo(()=>buildSeries(seed,index,expiry),[seed,index,expiry])
  const log=useMemo(()=>load(minute),[load,minute])
  const base=log[Math.max(0,log.length-1-(window||minute))]
  return <>
    <div className="deskNav">
      {['All panels',...panels].map(s=><button key={s} aria-pressed={s===panel} onClick={()=>focus(s)}>{s}</button>)}
      {(panel==='All panels'||panel===panels[2]||panel===panels[3])&&<select aria-label="Strike comparison period" value={window} onChange={e=>compare(+e.target.value)}>
        {[0,1,5,15,30].map(n=><option value={n} key={n}>{n?n+'m change':'Since open'}</option>)}</select>}
      {panel==='All panels'&&<button aria-pressed={columns} onClick={()=>layout(!columns)}>Two columns</button>}
    </div>
    {!minute&&panel!==panels[4]&&<div className="card labIntro">Gamma panels require simulated option chains.<button onClick={start}>Start simulation</button></div>}
    <div className={'deskStack '+(columns&&panel==='All panels'?'deskDouble':'')}>
      {panels.map((title,i)=>(panel==='All panels'||panel===title)&&(minute>0||i===4)&&
        <DeskPane key={title} {...{title,seed,minute,index,select,seek,expiry,choose,log,base}}/>)}
    </div>
  </>
}

function LiveDesk({index,select,login,start}:Props){
  const [panel,focus]=useState('All panels')
  const [columns,layout]=useState(false)
  const [log,update]=useState<KotakFrame[]>([])
  const [message,status]=useState('Checking Kotak feed…')
  const [cursor,seek]=useState<number>()
  const symbol=index?'SENSEX':'NIFTY'
  React.useEffect(()=>{
    let timer:number,closed=false,after=0
    const controller=new AbortController()
    const samples=new Map<number,KotakFrame>()
    const read=async (suffix:string)=>{
      const res=await fetch('/api/gamma/'+symbol+suffix,{cache:'no-store',signal:controller.signal})
      if(!res.ok)throw Error()
      return res.json()
    }
    async function poll(){
      try{
        const d:ChainData=await read('')
        const {frame,label}=fromKotak(d)
        if(closed)return
        status(label)
        if(!frame){
          if(!d.stamp){samples.clear();after=0}
          update([])
          seek(undefined)
          return
        }
        const history:ChainData[]=await read('/session?after='+after)
        if(closed)return
        for(const sample of [...history,d]){
          if(sample.expiry!==d.expiry||sample.now>d.now)continue
          const m=sample===d?frame:fromKotak(sample).frame
          if(m)samples.set(Math.floor(m.now/60),m)
        }
        after=Math.floor(d.now/60)-1
        update([...samples.values()].filter(m=>m.expiry===d.expiry).sort((a,b)=>a.now-b.now))
      }catch{
        if(!closed){update([]);status('Cannot reach local options service')}
      }finally{
        if(!closed)timer=window.setTimeout(poll,5000)
      }
    }
    poll()
    return ()=>{closed=true;clearTimeout(timer);controller.abort()}
  },[symbol])
  const m=log[Math.min(cursor??log.length-1,log.length-1)]
  const visible=(i:number)=>panel==='All panels'||panel===panels[i]
  return <>
    <div className="deskNav">
      <SeriesSelector index={index} select={select}/>
      {['All panels',...panels].map(s=><button key={s} aria-pressed={s===panel} onClick={()=>focus(s)}>{s}</button>)}
      {panel==='All panels'&&<button aria-pressed={columns} onClick={()=>layout(!columns)}>Two columns</button>}
      {cursor!==undefined&&<button onClick={()=>seek(undefined)}>Return to latest</button>}
    </div>
    <div className="termBar" role="status">
      <strong style={{color:m?teal:amber}}>{symbol} · {message}</strong>
      {m&&<span>{cursor===undefined?'Latest':'Inspecting'} {padTime(m.minute)} IST · Spot {num(m.spot,2)} · {log.length} minute samples</span>}
      <button onClick={login}>Kotak session</button>
    </div>
    {!m&&panel!==panels[4]&&<div className="card labIntro">Waiting for a valid front-expiry chain. <button onClick={start}>Start simulation</button></div>}
    <div className={'deskStack '+(columns&&panel==='All panels'?'deskDouble':'')}>
      {m&&visible(0)&&<Pane title={panels[0]}><Timeline live log={log} seek={n=>seek(n-1)}/>
        {log.length===1&&<div className="termFoot">First reading received. The trace grows with each fresh minute.</div>}
      </Pane>}
      {m&&[1,2,3].filter(visible).map(i=><Pane key={i} title={panels[i]}>
        <LiveStrikes m={m} base={log[0]} kind={i}/>
      </Pane>)}
      {visible(4)&&<Pane title={panels[4]}><Sizing/></Pane>}
    </div>
  </>
}

function LiveStrikes({m,base,kind}:{m:KotakFrame,base:KotakFrame,kind:number}){
  const atm=m.rows.find(r=>r.strike===m.atm)!
  const sigma=m.spot*atm.iv*Math.sqrt((m.expiry-m.now)/(365*86400))
  const prior=new Map(base.rows.map(r=>[r.strike,r]))
  const rows=m.rows.map(r=>{
    const before=prior.get(r.strike)
    const pin=Math.abs(r.net)*Math.exp(-.5*((r.strike-m.spot)/sigma)**2)
    const change=before&&base.minute!==m.minute?r.net-before.net:undefined
    return {...r,value:kind===1?pin:kind===2?change:Math.abs(r.net)}
  })
  const total=sum(rows.map(r=>Math.abs(r.value??0)))
  const peak=rows.reduce((a,b)=>Math.abs(b.value??0)>Math.abs(a.value??0)?b:a)
  const max=Math.abs(peak.value??0)
  const flow=kind===2
  return <>
    <div className="termBar">
      <Stat label={flow?'Largest |Δ GEX|':kind===1?'Peak pressure':'Highest density'} value={max?num(peak.strike):'—'} color={amber}/>
      <Stat label={flow?'Net change · Cr':'Top share'} value={total?flow?sign(sum(rows.map(r=>r.value??0)),2):num(100*max/total,1)+'%':'—'}/>
      <small>{flow?'Matched strikes vs '+padTime(base.minute)+' IST · Δ GEX, trade direction unknown':kind===1?'Distance-weighted |GEX| · estimated pin pressure':'Share of total |net GEX| across fresh strikes'}</small>
    </div>
    {flow&&base.minute===m.minute?<div className="termFoot">Waiting for the next minute to measure changes.</div>:
    <div style={{overflow:'auto',maxHeight:'52vh'}}>
      <table style={{width:'100%',fontSize:12,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>
        <thead><tr>{['Strike','CE OI','PE OI','IV','Net GEX · Cr',flow?'Δ GEX · Cr':'Share','Relative size'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.reverse().map(r=><tr key={r.strike} style={{background:r.strike===m.atm?'#302610':'',height:24}}>
          <td>{num(r.strike)}</td><td>{num(r.callOI)}</td><td>{num(r.putOI)}</td><td>{num(r.iv*100,2)}%</td>
          <td style={{color:tone(r.net)}}>{sign(r.net,2)}</td>
          <td>{r.value===undefined?'—':flow?sign(r.value,2):total?num(100*r.value/total,2)+'%':'—'}</td>
          <td style={{width:'30%'}}><div style={{width:(max?100*Math.abs(r.value??0)/max:0)+'%',height:8,background:tone(flow?r.value??0:r.net)}}/></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="termFoot">Front expiry · Calls positive, puts negative · Estimated ₹ crore per 1% move · Coverage can change each minute.</div>
  </>
}
