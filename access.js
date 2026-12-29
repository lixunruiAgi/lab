(()=>{
  const version='2cf5746bee0920a9'
  const scope=new URL('./',document.currentScript.src).pathname
  const keyName='reader-unlocked-'+version
  let worker
  try{worker=navigator.serviceWorker}catch{}
  try {
    for(const name of Object.keys(sessionStorage)){
      if(name.startsWith('reader-unlocked-')&&name!==keyName&&name!==keyName+'-until')sessionStorage.removeItem(name)
    }
  } catch {}
  const saved=()=>{try{if(+sessionStorage.getItem(keyName+'-until')>Date.now())return sessionStorage.getItem(keyName)}catch{}}
  function clear(){
    window.dispatchEvent(new Event('lab-reading-locked'))
    try{sessionStorage.removeItem(keyName);sessionStorage.removeItem(keyName+'-until')}catch{}
    try{sessionStorage.removeItem('lab-editor-v1')}catch{}
    try{sessionStorage.removeItem('lab-reading-snapshot-v1')}catch{}
  }
  const workerURL=new URL(scope+'reader-sw.js?v='+version,location.origin).href
  function within(promise,ms,code){
    let alarm
    return Promise.race([promise,new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error(code)),ms)})]).finally(()=>clearTimeout(alarm))
  }
  async function loadIndex(){
    for(let n=0;n<2;n++){
      try{
        const controller=new AbortController()
        const timeout=setTimeout(()=>controller.abort(),26000)
        let bytes
        try{
          const response=await fetch(scope+'library.bin?v='+version+(n?'&retry=1':''),{
            cache:'no-store',redirect:'error',credentials:'omit',signal:controller.signal
          })
          if(!response.ok)throw Error('index')
          bytes=new Uint8Array(await response.arrayBuffer())
        }finally{clearTimeout(timeout)}
        if(bytes.byteLength<45)throw Error('index')
        const hash=await crypto.subtle.digest('SHA-256',bytes.subarray(16))
        const tag=Array.from(new Uint8Array(hash,0,8),x=>x.toString(16).padStart(2,'0')).join('')
        if(tag!==version)throw Error('version')
        return bytes
      }catch(err){
        if(n)throw Error(err.message==='version'?'version':'index')
        await new Promise(ok=>setTimeout(ok,450))
      }
    }
  }
  async function activate(){
    if(worker.controller?.scriptURL===workerURL&&worker.controller.state==='activated')return worker.controller
    let reg
    try{
      reg=await within(worker.register(workerURL,{scope,updateViaCache:'none'}),30000,'register')
    }catch(err){
      if(err.name==='TypeError')reg=await within(worker.register(workerURL,{scope}),30000,'register')
      else throw err
    }
    // WebKit can activate a worker before this tab has a controller.
    // A verified active registration can answer directly, then handle the next navigation.
    const begin=Date.now()
    do{
      const current=[worker.controller,reg.active].find(w=>w&&w.scriptURL===workerURL&&w.state==='activated')
      if(current)return current
      await new Promise(done=>setTimeout(done,100))
    }while(Date.now()-begin<24000)
    throw Error('activate')
  }
  async function open(value,target=worker.controller,index){
    if(!target||target.scriptURL!==workerURL)throw Error('version')
    const port=new MessageChannel()
    const material=Uint8Array.from(atob(value),c=>c.charCodeAt(0))
    try{
      return await within(new Promise((resolve,reject)=>{
        port.port1.onmessage=e=>resolve(e.data)
        port.port1.onmessageerror=()=>reject(Error('message'))
        port.port1.start()
        // Avoid structured cloning CryptoKey between processes on Safari.
        // The local worker imports the bytes as a non-exportable key.
        target.postMessage({type:'open',version,material,index},[port.port2])
      }),32000,'message')
    }finally{
      material.fill(0)
      port.port1.close()
    }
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
  // Only check the public reader version. No note paths, search terms or session
  // information are included. Applying an update always takes an explicit click.
  let checking=false,lastCheck=0,newVersion=''
  async function checkUpdate(){
    if(document.hidden||checking||newVersion||Date.now()-lastCheck<12000)return
    checking=true
    lastCheck=Date.now()
    try{
      const r=await fetch(scope+'access.js?release='+Math.floor(lastCheck/60000),{
        cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'
      })
      if(!r.ok)return
      const fresh=(await r.text()).match(/const version='([a-f0-9]{16})'/)?.[1]
      if(!fresh||fresh===version)return
      newVersion=fresh
      const banner=document.createElement('div')
      banner.id='reader-release'
      banner.setAttribute('role','status')
      banner.style.cssText='position:fixed;z-index:999;bottom:max(18px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);box-shadow:0 6px 28px #15284930;color:white;background:#152849;display:flex;gap:12px;align-items:center;border-radius:13px;padding:8px 10px 8px 16px;max-width:95vw;white-space:nowrap;font:14px/1.5 system-ui'
      banner.append('网页有新版本')
      const act=document.createElement('button')
      act.type='button';act.textContent='立即更新'
      act.style.cssText='background:#e0ecff;color:#123a92;font:600 14px/1.5 system-ui;padding:8px 12px;border-radius:8px;border:0;cursor:pointer'
      act.onclick=()=>{
        if(document.querySelector('dialog[open]'))return
        if(!confirm('确定更新网页？请先保存修改。更新后需要重新登录。'))return
        clear()
        location.replace(scope+'?reader-update='+fresh)
      }
      banner.append(act)
      document.body.append(banner)
    }catch{}finally{checking=false}
  }
  setInterval(checkUpdate,60000)
  document.addEventListener('visibilitychange',checkUpdate)
  window.addEventListener('focus',checkUpdate)
  document.addEventListener('click',e=>{if(e.target.closest?.('[data-cloud-lock]')){e.preventDefault();logout()}},true)
  async function init(){
    const form=document.querySelector('#unlock')
    if(!form)return
    if(new URL(location.href).searchParams.has('reader-update'))history.replaceState(null,'',scope)
    if(!saved())clear()
    const input=document.querySelector('#password')
    const hint=document.querySelector('#alert')
    const submit=document.querySelector('#submit')
    document.querySelector('#reveal').onclick=e=>{
      input.type=input.type==='password'?'text':'password'
      e.currentTarget.textContent=input.type==='password'?'显示':'隐藏'
    }
    const retry=document.getElementById('repair')
    form.dataset.initialized='true'
    if(retry)retry.hidden=true
    hint.textContent=''
    function explain(message){
      hint.textContent=message
      if(retry)retry.hidden=false
    }
    if(!window.isSecureContext||!window.crypto?.subtle){
      explain('请在 Safari 中通过 HTTPS 打开此网址，并确认系统支持安全解密。')
      return
    }
    if(!worker){
      explain('此窗口未启用网页离线组件。请在 Safari 的普通标签页中直接打开网址。')
      return
    }
    const errors={
      register:'Safari 未能启动阅读组件。请确认此站点允许使用网站数据，再点「重新加载」。',
      activate:'阅读组件还未就绪，请点「重新加载」后再试。',
      version:'页面和阅读资料的版本不同。请点「重新加载」获取最新版。',
      index:'未能下载阅读目录，请检查网络并重试。',
      derive:'此浏览器未能完成安全校验，请更新系统后重试。',
      message:'网页与阅读组件通信超时，请点「重新加载」后再试。',
      unavailable:'阅读组件未能打开资料，请点「重新加载」后再试。'
    }
    let currentIndex
    async function unlock(remembered){
      if(submit.disabled)return
      hint.textContent=''
      if(retry)retry.hidden=true
      submit.disabled=true
      submit.textContent='正在启动阅读组件…'
      let stage='register'
      try{
        const target=await activate()
        stage='index'
        submit.textContent='正在加载阅读目录…'
        if(!currentIndex)currentIndex=await loadIndex()
        let value=remembered
        if(!value){
          stage='derive'
          submit.textContent='正在验证密码…'
          const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(input.value),'PBKDF2',false,['deriveBits'])
          const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:1200000,salt:currentIndex.slice(0,16)},material,256)
          value=btoa(String.fromCharCode(...new Uint8Array(bits)))
        }
        stage='message'
        const result=await open(value,target,currentIndex)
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
          hint.textContent=remembered?'阅读会话已过期，请重新输入密码。':'访问密码不正确，请重新输入。'
          input.select()
        }else throw Error(result==='version'?'version':'unavailable')
      }catch(err){
        currentIndex=null
        if(remembered)clear()
        const reason=Object.prototype.hasOwnProperty.call(errors,err.message)?err.message:stage
        explain(errors[reason]+'（'+reason+'）')
      }
      submit.disabled=false
      submit.textContent='进入知识库'
    }
    submit.disabled=false
    submit.textContent='进入知识库'
    form.addEventListener('submit',e=>{e.preventDefault();unlock()})
    if(saved())unlock(saved())
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init)
  else init()
})()


