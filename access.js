(()=>{
  const version='c52e235fff446376'
  const scope=new URL('./',document.currentScript.src).pathname
  const keyName='reader-unlocked-'+version
  const worker=navigator.serviceWorker
  try {
    for(const name of Object.keys(sessionStorage)){
      if(name.startsWith('reader-unlocked-')&&name!==keyName&&name!==keyName+'-until')sessionStorage.removeItem(name)
    }
  } catch {}
  const saved=()=>{try{if(+sessionStorage.getItem(keyName+'-until')>Date.now())return sessionStorage.getItem(keyName)}catch{}}
  function clear(){
    try{sessionStorage.removeItem(keyName);sessionStorage.removeItem(keyName+'-until')}catch{}
    try{sessionStorage.removeItem('lab-editor-v1')}catch{}
  }
  async function open(value){
    const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(value),c=>c.charCodeAt(0)),'AES-GCM',false,['decrypt'])
    const port=new MessageChannel()
    return new Promise((resolve,reject)=>{
      const alarm=setTimeout(()=>reject(Error('timeout')),18000)
      port.port1.onmessage=e=>{clearTimeout(alarm);resolve(e.data)}
      worker.controller.postMessage({type:'open',key},[port.port2])
    })
  }
  function logout(){
    clear()
    document.documentElement.style.visibility='hidden'
    worker.controller?.postMessage({type:'lock'})
    setTimeout(()=>location.replace(scope),700)
  }
  worker?.addEventListener('message',e=>{
    if(e.data?.type==='signed-out'){
      clear()
      if(!document.querySelector('#unlock')){document.documentElement.style.visibility='hidden';location.replace(scope)}
    }
    if(e.data?.type==='restore'&&saved())open(saved()).catch(clear)
  })
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  document.addEventListener('click',e=>{if(e.target.closest?.('[data-cloud-lock]')){e.preventDefault();logout()}},true)
  async function init(){
    const form=document.querySelector('#unlock')
    if(!form)return
    if(!saved())try{sessionStorage.removeItem('lab-editor-v1')}catch{}
    const input=document.querySelector('#password')
    const hint=document.querySelector('#alert')
    const submit=document.querySelector('#submit')
    document.querySelector('#reveal').onclick=e=>{
      input.type=input.type==='password'?'text':'password'
      e.currentTarget.textContent=input.type==='password'?'显示':'隐藏'
    }
    if(!worker||!crypto.subtle||!window.DecompressionStream){
      hint.textContent='请使用新版 Safari、Chrome 或 Edge 独立打开此网址。'
      submit.disabled=true
      return
    }
    let loading
    async function register(){
      const target=new URL(scope+'reader-sw.js?v='+version,location.origin).href
      await worker.register(target,{scope,updateViaCache:'none'})
      await worker.ready
      if(worker.controller?.scriptURL!==target)await new Promise((ok,no)=>{
        const cleanup=()=>{clearTimeout(alarm);worker.removeEventListener('controllerchange',changed)}
        const changed=()=>{if(worker.controller?.scriptURL===target){cleanup();ok()}}
        const alarm=setTimeout(()=>{cleanup();no(Error('timeout'))},15000)
        worker.addEventListener('controllerchange',changed)
        changed()
      })
    }
    async function unlock(remembered){
      if(submit.disabled)return
      hint.textContent=''
      submit.disabled=true
      submit.textContent='正在打开…'
      try{
        loading ||= register()
        await loading
        let value=remembered
        if(!value){
          const raw=input.value
          const data=new Uint8Array(await (await fetch(scope+'library.bin?v='+version,{cache:'no-store'})).arrayBuffer())
          const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(raw),'PBKDF2',false,['deriveBits'])
          const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:1200000,salt:data.slice(0,16)},material,256)
          value=btoa(String.fromCharCode(...new Uint8Array(bits)))
        }
        const result=await open(value)
        if(result==='ready'){
          input.value=''
          try{
            sessionStorage.setItem(keyName,value)
            sessionStorage.setItem(keyName+'-until',String(Date.now()+12*3600000))
          }catch{}
          location.reload()
          return
        }
        clear()
        if(result==='denied'){
          hint.textContent='访问密码不正确，请重新输入。'
          input.select()
        }else throw Error('unavailable')
      }catch{
        loading=null
        hint.textContent='无法加载阅读组件。请检查网络，或使用新版浏览器直接打开。'
      }
      submit.disabled=false
      submit.textContent='进入知识库'
    }
    form.addEventListener('submit',e=>{e.preventDefault();unlock()})
    if(saved())unlock(saved())
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init)
  else init()
})()
