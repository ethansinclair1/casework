function boundaries(params,steps,limit){
 const mid=p=>p.type==='text'?'sample':p.type==='array'?[1,2]:p.type==='boolean'?false:(p.type==='integer'?Math.floor((p.min+p.max)/2):Math.round((p.min+p.max)*50)/100)
 const seen=new Set(),cases=[]
 const base=params.map(mid)
 function add(args){
  const k=JSON.stringify(args)
  if(seen.has(k)||cases.length>=limit)return
  seen.add(k);cases.push({id:'B'+String(cases.length+1).padStart(4,'0'),kind:'Boundary',args})
 }
 for(const [i,p] of params.entries()){
  const numeric=['decimal','integer'].includes(p.type)
  let pool
  if(numeric){
   const scale=p.type==='integer'?1:100
   const low=Math.ceil(p.min*scale-1e-6),high=Math.floor(p.max*scale+1e-6)
   pool=[low,high]
   for(let s=1;s<=steps;s++)pool.push(low+s,high-s)
   pool=pool.filter(x=>x>=low&&x<=high).map(x=>x/scale)
  }else if(p.type==='boolean')pool=[true,false]
  else pool=Array.from({length:steps+1},(_,k)=>p.type==='text'?'x'.repeat(k):Array(k).fill(1))
  for(const v of pool){const args=base.slice();args[i]=v;add(args)}
 }
 add(base)
 return cases
}
export {boundaries}
