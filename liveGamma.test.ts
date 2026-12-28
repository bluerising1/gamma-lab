import assert from 'node:assert/strict'
import {fromKotak} from './liveGamma'
import {profile} from './gammaProfile'

const now=1700000000
const rows=Array.from({length:11},(_,i)=>{
  const strike=20000+(i-5)*50
  return {strike,CE:{stamp:now,price:100+Math.max(0,20000-strike),oi:100000+i*10000},
    PE:{stamp:now,price:100+Math.max(0,strike-20000),oi:150000}}
})
const chain={state:'Subscribed',stamp:now,now,spot:20000,expiry:now+5*86400,rows,expected:41}
const {frame}=fromKotak(chain)
assert.ok(frame)
assert.equal(frame.rows[5].net,0)
assert.ok(frame.rows[0].net<0 && frame.rows.at(-1)!.net>0)
assert.ok(profile(frame).points.every(p=>Number.isFinite(p.y)))
assert.equal(fromKotak({...chain,now:now+91}).frame,undefined)
assert.equal(fromKotak({...chain,expiry:now}).frame,undefined)
assert.equal(fromKotak({...chain,rows:rows.slice(0,4)}).frame,undefined)
assert.equal(fromKotak({...chain,rows:rows.map(r=>({...r,CE:{...r.CE,price:0}}))}).frame,undefined)
console.log("Kotak gamma profile checks passed")
