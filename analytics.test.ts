import assert from 'node:assert/strict'
import {universe,priorClose,reference,positioning,aggressors,legChange} from './deltaModel'
import {buildSeries,byStrike,realized,difference,volumeRatio,density,pressure,trades} from './analytics'
import {chain} from './options'
import {profile,railValue} from './gammaProfile'
import {sizePosition,distribution,pinStats,gammaLevels,flows} from './deskModel'

const testSize={capital:100000,risk:1,entry:100,stop:85,lot:65,cost:0,slip:0}
assert.equal(sizePosition(testSize)?.lots,1)
assert.equal(sizePosition({...testSize,capital:97500})?.planned,975)
assert.equal(sizePosition({...testSize,capital:97499})?.lots,0)
assert.equal(sizePosition({...testSize,slip:1,cost:10})?.loss,1050)
assert.equal(sizePosition({...testSize,risk:100,capital:6500})?.lots,1)
for(const bad of [{lot:0},{stop:100},{risk:0},{stop:-1},{risk:1.009},{entry:Infinity},{cost:-1}]){
  assert.equal(sizePosition({...testSize,...bad}),undefined)
}
import {pathFor,timeOf} from './session'

assert.equal(timeOf(1),'9:15')
assert.equal(timeOf(375),'15:29')
const seed=345621
assert.equal(legChange(10,3,.5,2).initiated,10)
assert.equal(legChange(10,-3,.5,2).initiated,-10)
assert.equal(legChange(-10,3,-.5,2).initiated,-10)
assert.equal(legChange(10,0,-.5,2).initiated,undefined)
for(const instrument of universe){
  const sample=buildSeries(seed,instrument,0)(38)
  const close=priorClose(instrument,0)
  const latest=sample.at(-1)!
  assert.equal(reference(sample,'vs prev close',close),close)
  assert.equal(reference(sample,'Since open',close),sample[0])
  assert.equal(reference(sample.slice(0,2),'3m',close),undefined)
  assert.equal(reference(sample,'5m',close),sample.at(-6))
  const data=positioning(latest,sample[0])
  const checkBook=chain(latest.spot,instrument,38,0,false)
  const factor=latest.spot*latest.lot/1e7
  for(const strike of checkBook.rows){
    const row=data.rows.find(r=>r.strike===strike.strike)!
    const old=byStrike(sample[0],strike.strike)
    if(old)assert.ok(Math.abs(row.call!.flow-factor*(strike.callOI-old.callOI)*strike.delta)<1e-6)
  }
  assert.ok(Math.abs(data.net!-data.calls-data.puts)<1e-7)
  assert.ok(Math.abs(data.long-data.short-data.net!)<1e-7)
  assert.equal(positioning(latest,latest).net,0)
  assert.equal(positioning(latest).net,undefined)
  const tape=aggressors(sample)
  assert.equal(tape.times.length,38)
  for(const t of tape.times)assert.ok(Math.abs(t.interval!)<=100&&Math.abs(t.running!)<=100,JSON.stringify({instrument,t}))
  assert.equal(tape.times[0].interval,tape.times[0].running)
  assert.equal(tape.strikes.reduce((s,r)=>s+r.volume,0),tape.times.reduce((s,r)=>s+r.volume,0))
  assert.ok(Number.isFinite(latest.net)&&latest.iv>0)
}
for(let index=0;index<7;index++){
  const prices=pathFor(seed,index)
  assert.deepEqual(prices,pathFor(seed,index))
  for(let expiry=0;expiry<3;expiry++){
    const load=buildSeries(seed,index,expiry)
    const log=load(35)
    assert.equal(load(4).length,4)
    assert.equal(load(35)[34],log[34])
    assert.equal(realized(log.slice(0,2)),undefined)
    assert.ok(realized(log)!>0)
    const now=log[34]
    const model=pinStats(log)
    assert.ok(model.band>=0&&model.band<=1&&model.score>=0&&model.score<=100)
    assert.equal([...model.totals.values()].reduce((a,b)=>a+b),35)
    assert.ok(model.held>0&&model.held<=model.totals.get(model.k)!)
    const walls=gammaLevels(now)
    assert.equal(walls.call,now.rows.reduce((a,b)=>a.callGex>b.callGex?a:b).strike)
    for(const mode of ['Gamma','OI','Fresh'] as const){
      const density=distribution(now,log[0],mode)
      assert.ok(Math.abs(density.rows.filter(r=>r.value!==undefined).at(-1)!.cumulative!-100)<1e-7)
      assert.ok(density.hhi!>=1/41&&density.hhi!<=1)
    }
    assert.equal(distribution(now,now,'Fresh').hhi,undefined)
    for(const r of flows(now,log[0])){
      const old=byStrike(log[0],r.strike)
      const leg=byStrike(now,r.strike)!
      if(!old){assert.equal(r.Positioning,undefined);continue}
      const deltaChange=(leg.delta*(leg.callOI+leg.putOI)-leg.putOI-old.delta*(old.callOI+old.putOI)+old.putOI)*now.lot
      assert.ok(Math.abs(r.Positioning!+r.Charm!+r.Vanna!-r.Hedging!-deltaChange)<1e-6)
    }
    const gamma=profile(now)
    assert.ok(gamma.peak.y>=now.net && gamma.trough.y<=now.net)
    for(const zero of gamma.roots){
      assert.ok(Math.abs(now.rows.reduce((s,r)=>s+r.shocked(zero.x),0))<1e-4)
    }
    assert.equal(railValue(now,now.rows[20],true),now.rows[20].delta)
    assert.equal(railValue(now,now.rows[20],false),now.rows[20].net)
    const positive=profile({...now,rows:now.rows.map(r=>({...r,shocked:()=>1}))})
    assert.equal(positive.flip,undefined)
    assert.equal(positive.roots.length,0)
    const options=chain(prices[34].close,index,35,expiry)
    assert.equal(now.net,options.net)
    const {shares,hhi}=density(options)
    assert.ok(Math.abs(shares.reduce((a,b)=>a+b,0)-1)<1e-10)
    assert.ok(hhi!>=1/41&&hhi!<=1)
    const pin=pressure(options,now.spot)
    assert.ok(Math.abs(pin.reduce((total,v)=>total+v.share,0)-1)<1e-10)
    const atm=byStrike(now,now.atm)!
    const old=byStrike(log[33],now.atm)!
    assert.equal(difference(atm,old).calls,atm.callOI-old.callOI)
    assert.equal(difference(atm).change,undefined)
    assert.ok(volumeRatio(log,now.atm)!>0)
    assert.equal(volumeRatio(log.slice(0,5),now.atm),undefined)
    for(const row of now.rows){
      const v=trades(row.strike,index,35,expiry)
      assert.ok(v.askCall<=v.call&&v.askPut<=v.put)
      assert.ok(row.vega>0&&row.callOI>0&&row.putOI>0)
      assert.ok(Math.abs(row.shocked(now.spot)-row.net)<1e-7)
    }
  }
}
