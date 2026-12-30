import {scan,generate,repoURL,safePath,zip} from './engine.mjs'
import {pack} from './suite.mjs'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

assert.equal(repoURL('https://github.com/owner/project.git'),'owner/project')
assert.throws(()=>repoURL('https://example.org/test/demo'))
assert(!safePath('../wrong.py'))
assert(!safePath('node_modules/foo.js'))
const bool={type:'boolean'}
assert.equal(generate([bool,bool],500,1,'mixed').length,4)
const p=[{type:'integer',min:-500,max:500}]
const cases=generate(p,1000,42,'mixed')
assert.equal(cases.length,1000)
assert.deepEqual(cases,generate(p,1000,42,'mixed'))
assert.equal(new Set(cases.map(c=>c.args[0])).size,1000)
assert.throws(()=>generate(p,1001,0,'mixed'))
const temp=mkdtempSync(join(tmpdir(),'casework-'))
function run(dir,program,args,expected=0){
 const r=spawnSync(program,args,{cwd:dir,encoding:'utf8'})
 assert.equal(r.status,expected,r.stderr+' '+r.stdout)
 return r.stdout
}
for(const lang of ['py','mjs']){
 const py=lang==='py'
 const dir=mkdtempSync(join(temp,'suite-'))
 const file='example.'+lang
 const source=py?readFileSync(file,'utf8'):'export function double(n){return 2*n}'
 const fn=scan(source,file)[py?1:0]
 assert.equal(fn.name,py?'add_item':'double')
 const rows=py?generate([{type:'text'}],250,42,'mixed',[{args:['pear'],expected:['pear']},{args:['apple'],expected:['apple']}]):cases
 const suite={file,source:'Example',function:fn.name,seed:42,pure:true,cases:rows}
 const runner='runner.'+lang
 const files=pack(suite,source,fn,readFileSync(runner,'utf8'),true)
 writeFileSync(join(dir,'suite.zip'),Buffer.from(await zip(files).arrayBuffer()))
 run(dir,'python',['-m','zipfile','-e','suite.zip','.'])
 const cmd=py?'python':'node'
 const args=['casework/'+runner]
 if(py){
  run(dir,cmd,args,1)
  assert.equal(JSON.parse(readFileSync(join(dir,'casework/failures.json')))[0].id,'C0002')
  run(dir,'git',['apply','casework/candidate.patch'])
 }
 console.log(run(dir,cmd,[...args,'--record']))
 console.log(run(dir,cmd,args))
 for(const settings of [{mode:'property',rule:'repeat'},{mode:'timing',budget:5000,runs:3},{mode:'regression'}]){
  const sub=mkdtempSync(join(temp,'mode-'))
  const next={...suite,cases:rows.slice(0,8),settings}
  const bundle=pack(next,source,fn,readFileSync(runner,'utf8'),true)
  writeFileSync(join(sub,'suite.zip'),Buffer.from(await zip(bundle).arrayBuffer()))
  run(sub,'python',['-m','zipfile','-e','suite.zip','.'])
  if(py)run(sub,'git',['apply','casework/candidate.patch'])
  if(settings.mode==='regression')run(sub,cmd,[...args,'--record'])
  run(sub,cmd,args)
  if(settings.mode==='timing')assert.equal(JSON.parse(readFileSync(join(sub,'casework/timings.json'))).length,8)
 }
 if(!py){
  writeFileSync(join(dir,file),'export function double(n){return n*3}')
  run(dir,cmd,args,1)
 }
}
console.log('All checks passed')
