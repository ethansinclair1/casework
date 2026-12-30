async function probe(config,endpoint=config.url){
 const url=new URL(endpoint)
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'))throw Error('Use an HTTPS endpoint or the local mock server.')
 if(url.username||url.password)throw Error('Remove credentials from the URL.')
 const start=performance.now()
 const report={status:null,elapsed:null,checks:[]}
 function check(label,pass,detail){report.checks.push({label,pass,detail})}
 try{
  const response=await fetch(url,{method:config.method,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(config.timeout)})
  report.status=response.status
  check('HTTP status',response.status===config.status,`${response.status} · expected ${config.status}`)
  if(config.json&&config.method==='GET'){
   const mime=response.headers.get('content-type')||''
   check('Content type',/[/+]json\b/i.test(mime),mime.slice(0,90)||'Missing')
   const reader=response.body?.getReader()
   const decoder=new TextDecoder()
   let size=0,raw=''
   while(reader){
    const {value,done}=await reader.read()
    if(done)break
    size+=value.length
    if(size>1048576){await reader.cancel();throw Error('Response exceeds 1 MB.')}
    raw+=decoder.decode(value,{stream:true})
   }
   let data
   try{data=JSON.parse(raw+decoder.decode())}catch{throw Error('Body is not valid JSON.')}
   check('JSON parsing',true,size+' bytes')
   for(const key of config.keys)check('Field '+key,data!==null&&typeof data==='object'&&Object.hasOwn(data,key),'Required at root')
  }else if(response.body)await response.body.cancel()
 }catch(e){
  check('Request',false,e.name==='TimeoutError'?'Timeout':e.message)
 }
 report.elapsed=Math.round((performance.now()-start)*10)/10
 check('Time budget',report.elapsed<=config.budget,`${report.elapsed} ms · limit ${config.budget} ms`)
 report.pass=report.checks.every(c=>c.pass)
 return report
}

async function runNetwork(config){
 const {createServer}=await import('node:http')
 const {writeFileSync}=await import('node:fs')
 const reports=[]
 if(config.mode==='endpoint'){
  reports.push(await probe(config))
 }else{
  let attempts=0
  const server=createServer((req,res)=>{
   res.setHeader('Content-Type','application/json')
   const reply=(status,data)=>{res.statusCode=status;res.end(data)}
   switch(req.url){
    case '/missing':return reply(404,'{"error":"missing"}')
    case '/invalid':return reply(200,'{broken')
    case '/timeout':return setTimeout(()=>reply(200,'{}'),350)
    case '/retry':if(!attempts++){res.setHeader('Retry-After','0');return reply(503,'{}')}break
    case '/empty':return reply(204,'')
   }
   reply(200,'{"id":7,"ready":true}')
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  try{
   for(const name of config.scenarios){
    const base='http://127.0.0.1:'+server.address().port+'/'+name
    const opts={method:'GET',timeout:name==='timeout'?100:3000,budget:3000,status:({missing:404,empty:204})[name]||200,json:name!=='empty',keys:name==='missing'?['error']:['id','ready']}
    const result=await probe(opts,base)
    let pass=result.pass,second
    if(name==='invalid')pass=result.status===200&&result.checks.some(c=>c.detail==='Body is not valid JSON.')
    if(name==='timeout')pass=result.checks.some(c=>c.detail==='Timeout')
    if(name==='retry'){second=await probe(opts,base);pass=result.status===503&&second.pass}
    reports.push({name,pass,result,second})
   }
  }finally{server.close();server.closeAllConnections()}
 }
 writeFileSync(new URL('network-report.json',import.meta.url),JSON.stringify(reports,null,2))
 for(const r of reports)console.log(r.pass?'PASS':'FAIL',r.name||'Endpoint')
 process.exitCode=reports.every(r=>r.pass)?0:1
}
export {probe,runNetwork}
