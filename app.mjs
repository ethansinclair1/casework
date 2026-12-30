import {boundaries} from './checks.mjs'
import {probe} from './network.mjs'
import {loadRepo,safePath,repoURL,generate,scan,zip} from './engine.mjs'
import {pack} from './suite.mjs'
const $=q=>document.querySelector(q)
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const option=(value,label)=>`<option value="${value}">${esc(label)}</option>`
let files=[],funcs=[],fn,source='',origin='',sample=false,tab='cases',suite,archive,serial=0,path='',runners={}
const fetchText=async url=>{const r=await fetch(url);if(!r.ok)throw Error('Could not load '+url);return r.text()}
function clear(message){
 suite=archive=null
 $('#error').textContent=message
 $('#download').disabled=true
 $('#preview').innerHTML='<p>'+esc(message||'Choose a source file and function to preview the suite.')+'</p>'
 for(const id of ['stats','size','contents','lang'])$('#'+id).textContent=''
 $('#copy').disabled=true
}
function resetSource(){
 serial++
 files=[];funcs=[];fn=null;sample=false;source=''
 for(const id of ['path','fn','signature','args','origin'])$('#'+id).replaceChildren()
 $('#examples').value=''
 clear('')
}
async function openProject(list,title,isSample=false){
 files=list;origin=title;sample=isSample
 $('#origin').textContent=title+' · '+files.length+' file'+(files.length===1?'':'s')
 $('#path').innerHTML=files.map((f,i)=>option(i,f.path)).join('')
 await readFile(2)
}
async function readFile(remaining=0){
 const current=++serial
 clear('');fn=null
 $('#fn').replaceChildren();$('#signature').replaceChildren();$('#args').replaceChildren()
 $('#examples').value=''
 try{
  const file=files[+$('#path').value]
  path=file.path
  $('#signature').textContent='Reading file…'
  const text=await file.read()
  if(current!==serial)return
  source=text
  funcs=scan(source,path)
  $('#fn').innerHTML=funcs.map((f,i)=>option(i,f.name+'()')).join('')
  if(!funcs.length&&remaining>0&&$('#path').selectedIndex+1<files.length){
   $('#path').selectedIndex++
   return readFile(remaining-1)
  }
  if(!funcs.length)throw Error('No supported functions here. Choose another file with a top-level Python function or named JavaScript export.')
  chooseFn()
 }catch(err){if(current===serial){$('#signature').textContent='No target selected';clear(err.message)}}
}
function chooseFn(){
 fn=funcs[+$('#fn').value]
 if(!fn)return
 $('#signature').textContent=`L${fn.line}  ${fn.signature}`
 $('#examples').value=''
 $('#expected').open=kind==='unit'
 if(sample&&fn.name==='add_item')$('#examples').value=JSON.stringify([{args:['pear'],expected:['pear']},{args:['apple'],expected:['apple']}],null,2)
 if(sample&&fn.name==='order_total'){
  fn.inputs[1].max=50;fn.inputs[2].max=100
  $('#examples').value='[{"args":[100,3,10],"expected":270}]'
 }
 $('#args').innerHTML='<label>Arguments</label><small>Set types and numeric limits in parameter order.</small>'+fn.inputs.map((p,i)=>`<div class="param"><span>${esc(p.name)}</span><select aria-label="${p.name} type">${['integer','decimal','text','boolean','array',...(p.optional?['omit']:[])].map(v=>option(v,v)).join('')}</select><input type="number" step="any" aria-label="${p.name} minimum" title="Minimum" value="${p.min}"><input type="number" step="any" aria-label="${p.name} maximum" title="Maximum" value="${p.max}"></div>`).join('')
 document.querySelectorAll('.param select').forEach((el,i)=>el.value=fn.inputs[i].optional?'omit':fn.inputs[i].type)
 build()
}
function build(){
 if(!fn)return
 try{
  const params=[]
  let omitted=false
  document.querySelectorAll('.param').forEach((el,i)=>{
   const type=el.querySelector('select').value
   const [min,max]=el.querySelectorAll('input')
   min.hidden=max.hidden=!['integer','decimal'].includes(type)
   if(type==='omit'){omitted=true;return}
   if(omitted)throw Error('Only trailing optional arguments can be omitted.')
   params.push({name:fn.inputs[i].name,type,min:min.valueAsNumber,max:max.valueAsNumber})
  })
  const seed=['unit','boundary'].includes(kind)?42:$('#seed').valueAsNumber,count=$('#count').valueAsNumber
  let examples
  try{examples=kind==='boundary'?[]:JSON.parse($('#examples').value.trim()||'[]')}catch{throw Error('Expected results must be valid JSON.')}
  if(!Array.isArray(examples))throw Error('Expected results must be a JSON array.')
  const {cases,settings}=makeCases(params,count,seed,examples)
  suite={settings,source:origin,file:path,function:fn.name,seed,pure:$('#pure').checked,cases}
  archive=pack(suite,source,fn,runners[fn.py?'py':'js'],sample)
  $('#error').textContent=''
  $('#download').disabled=false
  $('#copy').disabled=false
  $('#stats').textContent=cases.length+' unique · '+examples.length+' expected'
  $('#size').textContent=(new Blob([archive['casework/cases.json']]).size/1024).toFixed(1)+' KB JSON'
  $('#lang').textContent=fn.py?'Python 3.10+':'Node.js 20+'
  const format=$('#format').value
  $('#contents').textContent=format==='ZIP'?`${cases.length} cases, a ${fn.py?'Python':'JavaScript'} runner and instructions${sample?', plus example.py':''}${archive['casework/candidate.patch']?' and a proposed patch':''}.`:`${cases.length} inputs with any supplied expected results. Select ZIP for the runnable test suite.`
  $('#hint').textContent=kind!=='unit'&&cases.length<count?'Showing the unique cases generated by these settings.':sample?'Example project · Replace it with your own source.':'Run only trusted code locally. Source is not bundled.'
  $('#download span').textContent=`Download ${format} · ${cases.length} case${cases.length===1?'':'s'}`
  preview()
 }catch(e){clear(e.message);$('#hint').textContent=e.message}
}
function preview(){
 if(!suite)return
 const box=$('#preview')
 document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('active',el.dataset.tab===tab))
 $('#copy').disabled=false
 if(tab==='cases'){
  box.innerHTML='<div class="case"><b>ID</b><code>ARGUMENTS</code><span>TYPE</span></div>'+suite.cases.map(c=>`<div class="case"><b>${c.id}</b><code title="${esc(JSON.stringify(c.args))}">${esc(JSON.stringify(c.args))}${c.kind==='Example'?' → '+esc(JSON.stringify(c.expected)):''}</code><span class="${c.kind==='Seeded'?'seeded':''}">${c.kind}</span></div>`).join('')
 }else if(tab==='runner')box.innerHTML='<pre>'+esc(runners[fn.py?'py':'js'])+'</pre>'
 else{
  const diff=archive['casework/candidate.patch']
  $('#copy').disabled=!diff
  box.innerHTML=diff?'<p>A default list can keep values between calls. This candidate creates a fresh list when omitted. Check whether explicit None should be accepted before applying.</p><pre>'+esc(diff)+'</pre>':'<p>No matching repair pattern. This check only suggests repairs for a Python default list immediately followed by an append.</p><p>To try it, load the example, select add_item() and run the downloaded tests. Review failures.json before applying the patch.</p>'
 }
 box.scrollTop=0
}
async function example(){
 resetSource()
 $('#url').value=''
 $('#count').value=$('#range').value=250;$('#seed').value=42;$('#mode').value='mixed';$('#pure').checked=true
 tab='cases'
 await openProject([{path:'example.py',read:()=>fetchText('example.py')}],'Example project',true)
}
$('#repo').onsubmit=async e=>{
 e.preventDefault()
 resetSource()
 const current=serial
 $('#load').disabled=true;$('#load').textContent='Loading…'
 try{
  const name=repoURL($('#url').value)
  const res=await loadRepo(name)
  if(current!==serial)return
  await openProject(res.files,name+' @ '+res.sha.slice(0,8)+(res.truncated?' · partial listing':''))
 }catch(e){if(current===serial)clear(e.message+' You can also open a local file.')}
 finally{$('#load').disabled=false;$('#load').textContent='Load repo →'}
}
$('#choose').onclick=()=>$('#file').click()
$('#file').onchange=e=>{
 const file=e.target.files[0]
 if(!file)return
 e.target.value=''
 resetSource()
 $('#url').value=''
 if(!safePath(file.name)||file.size>300000)return clear('Choose a .py, .js or .mjs file under 300 KB with a simple filename.')
 openProject([{path:file.name,read:()=>file.text()}],'Local file')
}
$('#path').onchange=()=>readFile()
$('#fn').onchange=chooseFn
$('#range').oninput=()=>{$('#count').value=$('#range').value;build()}
$('#count').oninput=()=>{$('#range').value=$('#count').value;build()}
for(const id of ['args','mode','seed','examples','pure','format'])$('#'+id).oninput=build
$('#reset').onclick=()=>{setKind('mixed');example()}
$('#tabs').onclick=e=>{if(e.target.dataset.tab){tab=e.target.dataset.tab;preview()}}
$('#copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(tab==='cases'?archive['casework/cases.json']:tab==='runner'?runners[fn.py?'py':'js']:archive['casework/candidate.patch']);$('#copy').textContent='Copied'}
 catch{$('#copy').textContent='Blocked'}
 setTimeout(()=>$('#copy').textContent='Copy',1500)
}
$('#download').onclick=()=>{
 const ext=$('#format').value.toLowerCase()
 let blob
 if(ext==='zip')blob=zip(archive)
 if(ext==='json')blob=new Blob([archive['casework/cases.json']],{type:'application/json'})
 if(ext==='csv'){
  const quote=v=>'"'+String(v).replaceAll('"','""')+'"'
  blob=new Blob(['id,type,arguments,expected\r\n'+suite.cases.map(c=>[c.id,c.kind,JSON.stringify(c.args),Object.hasOwn(c,'expected')?JSON.stringify(c.expected):''].map(quote).join(',')).join('\r\n')],{type:'text/csv'})
 }
 downloadBlob(blob,`casework-${fn.name}-${suite.cases.length}.${ext}`)
}
$('#help').onclick=()=>{
 $('#manual').innerHTML=`<h2>From source to regression tests</h2><p>Use Network for HTTP tests without a repository. For function tests, choose a test type and select a target. Results depend on the input domain you configure.</p><p><b>1. Select a file.</b> Enter a public github.com/owner/repository URL. Your browser requests its default branch tree, up to three initial files and any file you select from GitHub. Anonymous rate limits apply. Local files stay on your device.</p><p><b>2. Check the signature.</b> This lightweight scanner supports simple top-level Python functions and named JavaScript ES module functions. Class methods, complex defaults, package-relative imports and TypeScript may require a wrapper. Adjust the guessed input types and ranges. Arrays contain integers.</p><p><b>3. Give examples.</b> A seed makes cases repeatable. Only examples with expected outputs check intended behaviour on the first run. Other cases test for exceptions, JSON compatibility and optional argument mutation.</p><p><b>4. Run locally.</b> Extract the ZIP in a clean project checkout. Read the included README. Run <code>python casework/runner.py</code> or <code>node casework/runner.mjs</code>. Only run reviewed, trusted code. The runner imports the project and calls functions directly.</p><p><b>5. Compare revisions.</b> Use <code>--record</code> on a known-good version, review the baseline, then run normally after making changes. Inspect <code>failures.json</code> for exact inputs and mismatches. Suggestions are never applied automatically.</p>`
 $('dialog').showModal()
}
$('#close').onclick=()=>$('dialog').close()
const kinds={
 mixed:['Mixed','Combine boundary and seeded inputs. Add expected results to check correctness.','M3 4h18v6H3zM3 14h8v6H3zM15 14h6v6h-6z'],
 unit:['Unit','Check exact outputs. Only the examples you provide below will run.','M4 12l5 5 11-11'],
 boundary:['Boundary','Vary one argument at a time. Test the numeric limits and their nearest valid neighbours. Text and array lengths start at zero.','M5 3v18M19 3v18M8 12h8M10 9l-3 3 3 3M14 9l3 3-3 3'],
 regression:['Regression','Record a known-good result for each input, then compare the same cases after a code change.','M4 10a8 8 0 1 1 1 7M4 4v6h6M12 7v5l3 2'],
 property:['Property','Check a rule that should hold across many inputs, even without individual expected answers.','M3 12h5l3-8 4 16 3-8h3'],
 timing:['Performance','Warm up once per input, then measure repeated local calls. Compare median time with your budget.','M3 18a10 10 0 1 1 18 0H3M12 15l5-6'],
 network:['Network','Run a single HTTP check or download a local mock server with repeatable response scenarios.','M9 3h6v5H9zM12 8v4M5 16v-4h14v4M2 16h6v5H2zM16 16h6v5h-6z']
}
let kind='mixed',networkText='',apiReport=null
$('#kinds').innerHTML=Object.entries(kinds).map(([key,[name,,d]])=>`<button data-kind="${key}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>${name}</button>`).join('')
function setKind(next){
 kind=next
 const net=kind==='network'
 $('#builder').hidden=net
 $('#network').hidden=!net
 $('#explain').textContent=kinds[kind][1]
 document.querySelectorAll('[data-kind]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.kind===kind)))
 $('#extra').innerHTML=({
  property:'<label>Property<select id="rule"><option value="repeat">Same input gives the same output</option><option value="nonnegative">Result is a non-negative number</option><option value="idempotent">Idempotent · f(f(x)) = f(x)</option><option value="length">Preserve first argument length</option></select></label>',
  timing:'<div class="grid"><label>Measured calls per case<select id="runs">'+[3,5,9,15].map(k=>option(k,k)).join('')+'</select></label><label>Median budget (ms)<input id="budget" type="number" value="10" min=".001" step=".001"></label></div>',
  boundary:'<label>Steps inward from each limit<input id="steps" type="number" min="1" max="100" value="2"></label>',
  regression:'<p>First run with <code>--record</code>. Review baseline.json before running again without the flag.</p>'
 })[kind]||''
 $('#number').hidden=kind==='unit'
 $('#strategy').hidden=['unit','boundary'].includes(kind)
 $('#expected').hidden=kind==='boundary'
 $('#expected').open=kind==='unit'
 $('#expected summary small').textContent=kind==='unit'?'Required':'Optional'
 tab='cases'
 if(!net)build()
}
$('#kinds').onclick=e=>{const item=e.target.closest('button');if(item)setKind(item.dataset.kind)}
$('#extra').oninput=build
function makeCases(params,count,seed,examples){
 const settings={mode:kind}
 if(kind==='unit'){
  if(!examples.length||examples.length>1000)throw Error('Supply 1 to 1,000 expected examples below.')
  count=examples.length
 }
 if(kind==='property'){
  settings.rule=$('#rule').value
  if(settings.rule==='idempotent'&&params.length!==1)throw Error('Idempotence requires a single argument.')
  if(settings.rule==='length'&&!['text','array'].includes(params[0]?.type))throw Error('Choose text or array for the first argument.')
 }
 if(kind==='timing'){
  settings.budget=$('#budget').valueAsNumber;settings.runs=+$('#runs').value
  if(!(settings.budget>=.001&&settings.budget<=60000))throw Error('Choose a time budget between 0.001 and 60,000 ms.')
 }
 if(kind==='boundary'){
  settings.steps=$('#steps').valueAsNumber
  if(!Number.isInteger(settings.steps)||settings.steps<1||settings.steps>100)throw Error('Choose 1 to 100 boundary steps.')
  generate(params,count,seed,'mixed')
  return {settings,cases:boundaries(params,settings.steps,count)}
 }
 return {settings,cases:generate(params,count,seed,$('#mode').value,examples)}
}
const scenarios={ok:'200 · JSON with required fields',empty:'204 · Empty response',missing:'404 · Missing resource',invalid:'Malformed JSON detection',timeout:'Timeout after 100 ms',retry:'503 · Retry once and recover'}
$('#scenarios').innerHTML=Object.entries(scenarios).map(([key,name])=>`<label class="check"><input type="checkbox" checked value="${key}">${name}</label>`).join('')
function config(){
 if($('#netmode').value==='mock'){
  const selected=[...document.querySelectorAll('#scenarios input:checked')].map(s=>s.value)
  if(!selected.length)throw Error('Select at least one scenario.')
  return {mode:'mock',scenarios:selected}
 }
 const u=new URL($('#endpoint').value)
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Use a public HTTPS URL without credentials, a query or a fragment.')
 const status=$('#status').valueAsNumber,timeout=$('#timeout').valueAsNumber,budget=$('#latency').valueAsNumber
 if(![status,timeout,budget].every(Number.isInteger)||status<200||status>599||timeout<100||timeout>15000||budget<1||budget>timeout)throw Error('Use status 200–599, timeout 100–15,000 ms and a positive budget within the timeout.')
 const method=$('#method').value
 return {mode:'endpoint',url:u.href,status,timeout,budget,method,json:method==='GET'&&$('#json').checked,keys:$('#keys').value.split(',').map(k=>k.trim()).filter(Boolean)}
}
function netRefresh(){
 const mock=$('#netmode').value==='mock'
 $('#mock').hidden=!mock;$('#endpointForm').hidden=mock;$('#run').hidden=mock
 $('#fields').hidden=$('#method').value==='HEAD'
 $('#keys').disabled=!$('#json').checked
 $('#neterror').textContent=''
 $('#report').textContent=mock?'Runs on 127.0.0.1 using a temporary port. No external requests.':'One request per click. Browser cross-origin rules apply.'
 $('#netcount').textContent=mock?document.querySelectorAll('#scenarios input:checked').length+' selected':'Single request'
}
$('#network').oninput=netRefresh
$('#run').onclick=async()=>{
 const button=$('#run')
 try{
  const settings=config()
  $('#neterror').textContent=''
  button.disabled=true
  $('#report').textContent='Waiting for response…'
  const result=await probe(settings)
  if(JSON.stringify(settings)!==JSON.stringify(config()))return
  $('#report').innerHTML=`<strong>${result.pass?'Passed':'Check failed'} · ${result.elapsed} ms</strong>`+result.checks.map(c=>`<div class="line"><span>${c.pass?'✓':'×'} ${esc(c.label)}</span><span>${esc(c.detail)}</span></div>`).join('')+(result.status===null?'<p>A blocked cross-origin request or redirect can also prevent a browser check. Try the downloaded runner.</p>':'')
 }catch(e){$('#neterror').textContent=e.message}
 finally{button.disabled=false}
}
$('#netdownload').onclick=async()=>{
 try{
  const opts=config()
  const code=await fetchText('network.mjs')
  const blob=zip({'casework/network.mjs':code+'\nawait runNetwork('+JSON.stringify(opts)+')\n','casework/README.md':'Run node casework/network.mjs using Node 20 or newer. Inspect casework/network-report.json. '+(opts.mode==='mock'?'Checks use a temporary local HTTP server. Negative scenarios pass when the expected error is detected.':'This sends one request to the specified endpoint. Test only services you own or have permission to use. No cookies or automatic redirects.')})
  downloadBlob(blob,'casework-network.zip')
 }catch(e){$('#neterror').textContent=e.message}
}
function downloadBlob(blob,name){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob)
 link.download=name
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
netRefresh()
setKind('mixed')

try{
 const [py,js]=await Promise.all(['runner.py','runner.mjs'].map(fetchText))
 runners={py,js}
 await example()
}catch(e){clear(e.message)}
