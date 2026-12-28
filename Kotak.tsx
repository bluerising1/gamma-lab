import React,{useState} from 'react'
import './kotak.css'

export function Kotak({status,refresh,connected}:{status:string,refresh:()=>void,connected:()=>void}){
  const [error,setError]=useState('')
  const [busy,wait]=useState(false)
  const pending=['Signing in','Validating MPIN','Disconnecting'].includes(status)
  const active=status.startsWith('Subscribed')||status.startsWith('Authenticated')
  async function send(form?:HTMLFormElement){
    wait(true)
    setError('')
    const body=form?JSON.stringify(Object.fromEntries(new FormData(form))):'{}'
    form?.reset()
    try{
      const response=await fetch('/api/kotak/'+(form?'connect':'disconnect'),{
        method:'POST',headers:{'Content-Type':'application/json','X-Gamma-Feed':'1'},body
      })
      if(!response.ok){
        const result=await response.json()
        setError(typeof result.detail==='string'?result.detail:'Unable to connect')
      }else if(form)connected()
    }catch{setError('Cannot reach Gamma Lab. Check the local server.')}
    finally{refresh();wait(false)}
  }
  return <div className="neoLogin">
    <strong role="status">{error||status}</strong>
    {active?<button onClick={()=>send()} disabled={busy}>Disconnect Kotak</button>:
    <form autoComplete="off" onSubmit={e=>{e.preventDefault();send(e.currentTarget)}}>
      <label>Trade API key<input required name="key" type="password" autoComplete="new-password" placeholder="Kotak Neo consumer key"/></label>
      <label>Registered mobile<input required name="mobile" type="tel" pattern="(\+91)?[0-9]{10}" placeholder="10 digits or +91 followed by 10 digits"/></label>
      <label>UCC · client code<input required name="ucc" placeholder="Kotak client code"/></label>
      <label>Current TOTP<input required name="totp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" placeholder="6 digits"/></label>
      <label>MPIN<input required name="mpin" inputMode="numeric" type="password" autoComplete="new-password" pattern="[0-9]+"/></label>
      <button disabled={pending||busy}>{busy||pending?'Please wait…':'Connect Kotak Neo'}</button>
    </form>}
    <small>Live NIFTY 50 and SENSEX index prices only. Gamma Lab saves accepted prices locally and keeps credentials out of recordings. Use Disconnect before closing the browser to end the feed.</small>
  </div>
}
