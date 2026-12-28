import React,{useEffect,useState} from 'react'

type Info={version:string,status:string,tag?:string}
export function Updates(){
  const [info,set]=useState<Info>()
  const [busy,lock]=useState(false)
  useEffect(()=>{
    let closed=false
    let timer:number
    async function poll(){
      let delay=30000
      try{
        const response=await fetch('/api/updates',{cache:'no-store'})
        if(response.status===404)return
        if(response.ok){
          const next:Info=await response.json()
          if(closed)return
          if(info?.status==='Restarting'&&next.version!==info.version){
            location.reload()
            return
          }
          set(next)
          if(['Checking','Downloading','Restarting'].includes(next.status))delay=1500
        }
      }catch{delay=3000}
      if(!closed)timer=window.setTimeout(poll,delay)
    }
    poll()
    return ()=>{closed=true;clearTimeout(timer)}
  },[info?.status,busy])
  if(!info)return null
  const install=info.status==='Available'
  const active=['Checking','Downloading','Restarting'].includes(info.status)
  async function request(){
    lock(true)
    try{
      const response=await fetch('/api/updates/'+(install?'install':'check'),{method:'POST',headers:{'X-Gamma-Update':'1'}})
      if(!response.ok)throw Error()
      set(await response.json())
    }catch{set({...info!,status:'Update failed'})}
    finally{lock(false)}
  }
  return <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',fontSize:12,padding:'6px 10px',background:'#10141d',color:'#b3c7e4'}}>
    <span role="status">Gamma Lab v{info.version} · {install?'Update '+info.tag+' available':info.status}</span>
    {!active&&<button disabled={busy} onClick={request} style={{background:install?'#19d4b8':'#243044',color:install?'#041314':'white',padding:'4px 10px',borderRadius:4}}>{install?'Install & restart':'Check for updates'}</button>}
    {install&&<span>Save your work before restarting.</span>}
    {info.status.includes('GitHub')&&<span>Private repo · Run gh auth login or set GAMMA_LAB_GITHUB_TOKEN in %LOCALAPPDATA%\Gamma Lab\.env and restart.</span>}
  </div>
}
