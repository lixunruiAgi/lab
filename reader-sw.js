const version='e8a72b921249fcf0'
const prefix=new URL(self.registration.scope).pathname
const groups=new Map()
async function chunk(entry){
  if(!groups.has(entry.id)){
    if(groups.size>=10)groups.delete(groups.keys().next().value)
    const download=fetch(prefix+'pack-'+entry.id+'.bin?v='+version).then(r=>{
      if(!r.ok)throw Error('unavailable')
      return r.arrayBuffer()
    }).catch(err=>{groups.delete(entry.id);throw err})
    groups.set(entry.id,download)
  }
  const bytes=await groups.get(entry.id)
  return new Uint8Array(bytes,entry.start,entry.length)
}
let state=null, restoring, epoch=0
const paths=new TextEncoder()
const common={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, noarchive'}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
async function decrypt(key,bytes,name){
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:paths.encode(name)},key,bytes.slice(12))
}
async function openVault(key){
  const current=epoch
  const res=await fetch(prefix+'library.bin?v='+version,{cache:'no-store'})
  if(!res.ok)throw Error('offline')
  const payload=new Uint8Array(await res.arrayBuffer()).subarray(16)
  const json=await decrypt(key,payload,'reader-index')
  const files=JSON.parse(new TextDecoder().decode(json))
  if(current!==epoch || !Object.hasOwn(files,'/index.html'))throw Error('closed')
  if(!state)state={key,files,cache:new Map(),at:Date.now()}
}
async function lock(){
  epoch++
  state=null
  const pages=await clients.matchAll({type:'window'})
  for(const c of pages)c.postMessage({type:'signed-out'})
}
self.addEventListener('message',e=>{
  if(!e.source||new URL(e.source.url).origin!==self.location.origin)return
  const {type,key}=e.data||{}
  if(type==='lock')e.waitUntil(lock())
  if(type==='open' && key)e.waitUntil(openVault(key).then(()=>e.ports[0]?.postMessage('ready')).catch(err=>e.ports[0]?.postMessage(err.name==='OperationError'?'denied':'unavailable')))
})
async function restore(){
  if(state&&Date.now()-state.at>12*3600000){await lock();return}
  if(state)return
  if(!restoring)restoring=(async()=>{
    const tabs=await clients.matchAll({type:'window'})
    if(!tabs.length)return
    for(const tab of tabs)tab.postMessage({type:'restore'})
    for(let i=0;i<25&&!state;i++)await new Promise(resolve=>setTimeout(resolve,60))
  })().finally(()=>{restoring=null})
  await restoring
}
async function content(vault,path,entry){
  if(vault.cache.has(path))return vault.cache.get(path)
  const task=(async()=>{
    let bytes=await decrypt(vault.key,await chunk(entry),path)
    if(entry.gzip){
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
      bytes=await new Response(stream).arrayBuffer()
    }
    if(entry.adapt)bytes=paths.encode(new TextDecoder().decode(bytes).replaceAll('/__READER_ROOT__/',prefix)).buffer
    return bytes
  })()
  if(entry.type==='application/pdf'){
    if(vault.cache.size>=2)vault.cache.delete(vault.cache.keys().next().value)
    vault.cache.set(path,task)
  }
  try{return await task}catch(err){vault.cache.delete(path);throw err}
}
function locked(req){
  if(req.mode==='navigate')return fetch(prefix+'404.html?auth='+version,{cache:'no-store'})
  return new Response('Locked',{status:401,headers:common})
}
async function serve(req,u){
  if(!['HEAD','GET'].includes(req.method))return new Response(null,{status:405})
  await restore()
  const vault=state
  if(!vault)return locked(req)
  vault.at=Date.now()
  let path
  try{path=decodeURIComponent('/'+u.pathname.slice(prefix.length))}catch{return new Response(null,{status:400})}
  if(path.endsWith('/'))path+='index.html'
  else if(!vault.files[path]&&vault.files[path+'.html'])path+='.html'
  else if(!vault.files[path]&&vault.files[path+'/index.html'])path+='/index.html'
  if(!Object.hasOwn(vault.files,path)){
    if(req.mode!=='navigate')return new Response(null,{status:404})
    path='/404.html'
  }
  const entry=vault.files[path]
  let bytes=await content(vault,path,entry)
  if(state!==vault)return locked(req)
  const headers={...common,'Content-Type':entry.type,'Accept-Ranges':'bytes'}
  let status=200
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range')||'')
  if(range){
    const len=bytes.byteLength, start=Number(range[1]),end=range[2]?Math.min(len-1,Number(range[2])):len-1
    if(start>end)return new Response(null,{status:416,headers:{...common,'Content-Range':'bytes */'+len}})
    headers['Content-Range']='bytes '+start+'-'+end+'/'+len
    bytes=bytes.slice(start,end+1)
    status=206
  }
  headers['Content-Length']=String(bytes.byteLength)
  return new Response(req.method==='HEAD'?null:bytes,{headers,status})
}
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(u.origin!==self.location.origin||!u.pathname.startsWith(prefix))return
  const local=u.pathname.slice(prefix.length)
  if(e.request.mode==='navigate'&&!local&&u.searchParams.has('reader-update')){
    e.respondWith((async()=>{state=null;epoch++;groups.clear();return fetch(e.request,{cache:'no-store'})})())
    return
  }
  if(['access.js','reader-sw.js','library.bin','robots.txt'].includes(local)||/^pack-\d+\.bin$/.test(local))return
  e.respondWith(serve(e.request,u).catch(()=>new Response('暂时无法打开，请刷新重试。',{status:503,headers:{...common,'Content-Type':'text/plain;charset=utf-8'}})))
})
