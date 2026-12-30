function repoURL(raw){
 const u=new URL(raw.trim())
 const [owner,name,...rest]=u.pathname.split('/').filter(Boolean)
 if(u.origin!=='https://github.com'||!owner||!name||rest.length||![owner,name].every(s=>/^[\w.-]+$/.test(s)))throw Error('Enter the repository root, e.g. https://github.com/owner/project')
 return owner+'/'+name.replace(/\.git$/,'')
}
function safePath(s){
 return typeof s==='string'&&/^[a-zA-Z0-9_./ -]+\.(py|m?js)$/.test(s)&&s.split('/').every(x=>x&&x!=='.'&&x!=='..')&&!/(^|\/)(node_modules|dist|build|vendor|venv|\.venv|__pycache__|\.git|coverage)\//.test(s)&&!s.endsWith('.min.js')
}
async function github(path){
 const r=await fetch('https://api.github.com/repos/'+path,{signal:AbortSignal.timeout(16000),credentials:'omit'})
 if(!r.ok)throw Error(({404:'Repository not found. Check the URL and public access.',403:'GitHub refused this request. Try a local file or retry later.',429:'GitHub rate limit reached. Try a local file.'})[r.status]||'GitHub returned '+r.status+'. Try again later.')
 return r.json()
}
async function loadRepo(name){
 const tree=await github(name+'/git/trees/HEAD?recursive=1')
 const files=tree.tree.filter(f=>f.type==='blob'&&safePath(f.path)&&f.size<=300000).map(f=>({...f,read:async()=>{
  const data=await github(name+'/git/blobs/'+f.sha)
  if(data.encoding!=='base64')throw Error('Use a UTF-8 source file.')
  return new TextDecoder().decode(Uint8Array.from(atob(data.content),c=>c.charCodeAt(0)))
 }}))
 if(!files.length)throw Error('No Python or JavaScript source files under 300 KB were found.')
 return {files,truncated:tree.truncated,sha:tree.sha}
}
function scan(src,path){
 const py=path.endsWith('.py')
 const pattern=py?/^(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(([^()]*)\)\s*(?:->[^:\n]+)?:/gm:/^export\s+(?:(?:async\s+)?function\s+|(?:let|const|var)\s+)([\w$]+)\s*(?:=\s*(?:async\s*)?)?\(([^()]*)\)\s*(?:=>|\{)/gm
 const funcs=[]
 for(const m of src.matchAll(pattern)){
  const raw=m[2].trim().replace(/,$/,'')
  const args=raw?raw.split(/,(?![^\[]*\])/).map(s=>s.trim()):[]
  if(args.length>10||args.some(s=>!/^[a-zA-Z_]\w*(?:\s*:[\w .\[\],|]+)?(?:\s*=\s*[^,\n]+)?$/.test(s)))continue
  const inputs=args.map(s=>{
   const name=s.match(/^\w+/)[0]
   const type= /:\s*(?:list|List|Sequence)\b|=\s*\[\]|^(?:items|numbers|values|scores)\b/.test(s)?'array':/:\s*bool|=\s*(true|false)/i.test(s)?'boolean':/:\s*str|=\s*['"]|^(text|word|title|name|message|slug|url|email)\b/.test(s)?'text':/:\s*float/.test(s)?'decimal':'integer'
   return {name,type,min:0,max:10000,optional:s.includes('=')}
  })
  const line=src.slice(0,m.index).split('\n').length
  const signature=m[0].split('\n')[0]
  funcs.push({name:m[1],inputs,line,signature,py})
 }
 return funcs
}
function generate(params,count,seed,mode,examples=[]){
 if(!Number.isInteger(count)||count<1||count>1000)throw Error('Choose 1 to 1,000 cases.')
 if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw Error('Use a seed from 0 to 4294967295.')
 let state=seed
 const rand=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
 const ranges=params.map(p=>{
  if(p.type==='boolean')return 2
  if(['text','array'].includes(p.type))return 0
  if(![p.min,p.max].every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8)||p.min>p.max)throw Error('Check numeric ranges (limit ±100 million).')
  const k=p.type==='integer'?1:100
  const lo=Math.ceil(p.min*k-1e-6),hi=Math.floor(p.max*k+1e-6)
  if(lo>hi)throw Error('This range has no usable values.')
  return hi-lo+1
 })
 const rows=[],seen=new Set()
 function push(args,kind,explicit=false,expected=null){
  const key=JSON.stringify(args)
  if(seen.has(key)){if(explicit)throw Error('Remove duplicate expected examples.');return}
  seen.add(key)
  rows.push({id:'C'+String(rows.length+1).padStart(4,'0'),kind,args,...(explicit?{expected}:{})})
 }
 for(const ex of examples){
  if(!ex||!Array.isArray(ex.args)||ex.args.length!==params.length||!Object.hasOwn(ex,'expected'))throw Error('Each example needs one value per active input and an expected result.')
  push(ex.args,'Example',true,ex.expected)
 }
 if(rows.length>count)throw Error('Increase the count to fit the examples.')
 function value(p,i,edge,index){
  if(p.type==='boolean')return Boolean(index??(edge?edge%2:rand()>.5))
  if(p.type==='text')return edge?['',' ','a','Hello WORLD','café','a-b_c','00','🙂','x'.repeat(100)][edge-1]:'case '+Math.floor(rand()*1e9)
  if(p.type==='array')return edge?[[],[0],[1,1],[-1,0,1],[3,2,1],[0,0],[10],[2,4],[100,1]][edge-1]:Array.from({length:1+Math.floor(rand()*8)},()=>Math.floor(rand()*201)-100)
  const k=p.type==='integer'?1:100
  const low=Math.ceil(p.min*k-1e-6),high=low+ranges[i]-1
  const n=edge?[low,high,0,low+1,high-1,-1,1,Math.floor((low+high)/2),10][edge-1]:low+(index??Math.floor(rand()*ranges[i]))
  return Math.min(high,Math.max(low,n))/k
 }
 if(mode!=='random'){
  for(let e=1;e<=9&&rows.length<count;e++)push(params.map((p,i)=>value(p,i,e)),'Boundary')
  for(let i=0;i<params.length&&rows.length<count;i++)for(let j=1;j<=5&&rows.length<count;j++)push(params.map((p,z)=>value(p,z,i===z?j:8)),'Boundary')
 }
 const capacity=ranges.every(Boolean)?ranges.reduce((a,n)=>a*n,1):Infinity
 for(let n=0;n<count*5&&rows.length<count&&rows.length<capacity+examples.length;n++)push(params.map((p,i)=>value(p,i,0)),'Seeded')
 for(let n=0;n<Math.min(capacity,4000)&&rows.length<count&&capacity!==Infinity;n++){
  let rem=n
  push(params.map((p,i)=>{const idx=rem%ranges[i];rem=Math.floor(rem/ranges[i]);return value(p,i,0,idx)}),'Grid')
 }
 return rows
}
function zip(files){
 const enc=new TextEncoder(),parts=[],central=[]
 let offset=0
 const header=(len,sig)=>{const b=new DataView(new ArrayBuffer(len));b.setUint32(0,sig,true);return b}
 for(const [name,content] of Object.entries(files)){
  const path=enc.encode(name),data=enc.encode(content)
  let crc=-1
  for(const v of data){crc^=v;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  const h=header(30,0x04034b50)
  h.setUint16(4,20,true);h.setUint16(6,2048,true);h.setUint16(12,33,true);h.setUint32(14,~crc,true)
  h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,path.length,true)
  const c=header(46,0x02014b50)
  c.setUint16(4,20,true);new Uint8Array(c.buffer).set(new Uint8Array(h.buffer,4),6);c.setUint32(42,offset,true)
  parts.push(h.buffer,path,data);central.push(c.buffer,path);offset+=30+path.length+data.length
 }
 const end=header(22,0x06054b50)
 end.setUint16(8,central.length/2,true);end.setUint16(10,central.length/2,true)
 end.setUint32(12,central.reduce((n,x)=>n+x.byteLength,0),true);end.setUint32(16,offset,true)
 return new Blob([...parts,...central,end.buffer],{type:'application/zip'})
}
export {repoURL,safePath,loadRepo,scan,generate,zip}
