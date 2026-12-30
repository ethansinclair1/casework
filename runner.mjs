import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
const file=name=>new URL(name,import.meta.url)
const read=name=>JSON.parse(readFileSync(file(name),'utf8'))
const save=(name,value)=>writeFileSync(file(name),JSON.stringify(value,null,2))
const suite=read('cases.json')
const record=process.argv.includes('--record')
const exists=existsSync(file('baseline.json'))
if(record&&exists)throw Error('Move the old baseline aside first.')
const baseline=exists?read('baseline.json'):null
if(baseline&&!isDeepStrictEqual(baseline.suite,suite))throw Error('Baseline belongs to another suite.')
const fn=(await import(pathToFileURL(resolve(suite.file))))[suite.function]
if(typeof fn!=='function')throw Error('Named export not found.')
const failures=[],values={},timings=[]
const {mode,rule,runs,budget}=suite.settings||{}
if(mode==='regression'&&!record&&!baseline)throw Error('Record a reviewed baseline with --record first.')
for(const c of suite.cases){
 const args=structuredClone(c.args)
 const expected=Object.hasOwn(c,'expected')?c.expected:baseline?.values[c.id]
 let actual
 try{
  let result
  if(mode==='timing'){
   await fn(...structuredClone(args))
   const times=[]
   for(let i=0;i<runs;i++){
    const fresh=i===runs-1?args:structuredClone(args)
    const start=performance.now()
    result=await fn(...fresh)
    times.push(performance.now()-start)
   }
   times.sort((a,b)=>a-b)
   const median=times[Math.floor(times.length/2)]
   timings.push({id:c.id,median_ms:median,min_ms:times[0],max_ms:times.at(-1)})
   if(median>budget)throw Error('Median time exceeded budget')
  }else result=await fn(...args)
  if(mode==='property'){
   if(rule==='repeat'&&!isDeepStrictEqual(structuredClone(result),await fn(...structuredClone(c.args))))throw Error('Repeat call returned a different result')
   if(rule==='idempotent'&&!isDeepStrictEqual(result,await fn(structuredClone(result))))throw Error('f(f(x)) differs from f(x)')
   if(rule==='nonnegative'&&!(Number.isFinite(result)&&result>=0))throw Error('Expected a non-negative number')
   if(rule==='length'&&(!Number.isInteger(result?.length)||result.length!==c.args[0]?.length))throw Error('Length changed')
  }
  actual=JSON.parse(JSON.stringify(result))
  if(!isDeepStrictEqual(result,actual))throw Error('Result is not losslessly JSON serialisable')
  values[c.id]=actual
  if(expected!==undefined&&!isDeepStrictEqual(actual,expected))throw Error('Unexpected result')
  if(suite.pure&&!isDeepStrictEqual(args,c.args))throw Error('Arguments mutated')
 }catch(e){failures.push({...c,expected,actual,error:String(e)})}
}
if(mode==='timing')save('timings.json',timings)
if(record&&!failures.length)save('baseline.json',{suite,values})
save('failures.json',failures)
console.log(suite.cases.length+' cases, '+failures.length+' failures. See failures.json.')
if(!baseline)console.log('Only explicit examples check expected results. Other cases check execution and enabled invariants.')
process.exitCode=failures.length?1:0
