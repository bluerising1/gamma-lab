import assert from 'node:assert/strict'
import {chain,createHistory,windows} from './options.ts'

for (const [index,spot] of [25000,81000].entries()){
  const c=chain(spot,index,151)
  const step=index?100:50
  const shifted=chain(spot+step,index,151)
  assert.notEqual(c.atm,shifted.atm)
  for(const row of shifted.rows.slice(0,-1)){
    const original=c.rows.find(r=>r.strike===row.strike)
    assert.equal(row.callOI,original.callOI)
    assert.equal(row.putOI,original.putOI)
  }
  const record=createHistory()
  const snapshots=[]
  for(let minute=1;minute<=17;minute++){
    const current=record(minute,chain(spot+(minute===17?step:0),index,minute))
    snapshots.push(current)
    for(const n of windows){
      const earlier=snapshots[minute-n-1]
      for(const row of current.rows){
        const old=earlier?.rows.find(r=>r.strike===row.strike)
        assert.equal(current.changes.get(n).get(row.strike),old?row.net-old.net:undefined)
      }
    }
  }
  assert.notEqual(snapshots[0].rows[20].callOI,snapshots[16].rows[19].callOI)
  assert.equal(snapshots.at(-1).changes.get(15).size,40)
  const frames=snapshots.at(-1).frames
  assert.equal(frames.length,17)
  assert.equal(snapshots[0].frames.length,1)
  assert.equal(frames[0].values.get(spot),chain(spot,index,1).rows[20].net)
  assert.equal(frames[16].values.get(spot),snapshots[16].rows[19].net)
  assert.equal(frames[0].values.has(spot+21*step),false)
  assert.equal(frames[16].values.has(spot+21*step),true)
  assert.equal(createHistory()(1,c).frames.length,1)
  assert.equal(createHistory()(17,shifted).changes.get(1).size,0)
  assert.equal(c.rows.length,41)
  assert.equal(c.atm,spot)
  assert.ok(c.flip && c.flip>c.rows[0].strike && c.flip<c.rows.at(-1).strike)
  const shock=s=>c.rows.reduce((sum,r)=>sum+r.shocked(s),0)
  assert.ok(shock(c.flip-1)*shock(c.flip+1)<0)
  assert.ok(Math.abs(shock(spot)-c.net)<1e-7)
  for(const r of c.rows){
    assert.ok(r.callGex>0 && r.putGex<0)
    assert.ok(Math.abs(r.call-r.put-spot+r.strike*Math.exp(-.06*c.days/365))<1e-6)
    const width=r.iv*Math.sqrt(c.days/365)
    const z=(Math.log(spot/r.strike)+(.06+r.iv**2/2)*c.days/365)/width
    const gamma=Math.exp(-.5*z*z)/Math.sqrt(2*Math.PI)/spot/width
    assert.ok(Math.abs(r.net-gamma*(r.callOI-r.putOI)*c.lot*spot**2/1e9)<1e-8)
  }
}
