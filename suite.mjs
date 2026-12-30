function suggestion(source,path,fn){
 if(!fn.py||!safeName(path))return ''
 const lines=source.split(/\r?\n/),i=fn.line-1
 const match=lines[i].match(/^(def \w+\([^()]*?\b)(\w+)\s*=\s*\[\]\s*(\)\s*:)\s*$/)
 if(!match||!lines[i+1]?.trim().startsWith(match[2]+'.append('))return ''
 const indent=lines[i+1].match(/^\s+/)?.[0]
 if(!indent)return ''
 const [_,start,key,end]=match
 return `--- a/${path}\n+++ b/${path}\n@@ -${i+1},2 +${i+1},4 @@\n-${lines[i]}\n+${start}${key}=None${end}\n+${indent}if ${key} is None:\n+${indent}${indent}${key} = []\n ${lines[i+1]}\n`
}
function safeName(p){return /^[\w./-]+\.py$/.test(p)&&!p.includes('..')}
function pack(suite,source,fn,runner,sample){
 const command=fn.py?'python casework/runner.py':'node casework/runner.mjs'
 const patch=suggestion(source,suite.file,fn)
 const files={
  'casework/cases.json':JSON.stringify(suite,null,2),
  ['casework/'+(fn.py?'runner.py':'runner.mjs')]:runner,
  'casework/README.md':`# ${fn.name} · Casework

${suite.source} · ${suite.file} · seed ${suite.seed}

Extract into a clean checkout of the project so casework/ is at its root. ${sample?'The example file is included.':'The source file must already exist at the path above. For a single local file, place it next to casework/.'}

Review the target and dependencies before running. Importing the target executes its code. Only run trusted, side-effect-free functions in a suitable isolated environment. Use ${fn.py?'Python 3.10+':'Node.js 20+ with ES modules'} and the project's dependencies.

Run from the project root. ${suite.settings?.mode==='regression'?'For this regression suite, start with the --record command below on a known-good revision.':''} ${suite.settings?.mode==='timing'?'Timing mode also writes timings.json with minimum, median and maximum per case.':''}

    ${command}

The runner writes casework/failures.json and returns a nonzero exit code on failures. It checks for exceptions, JSON-compatible results, explicit expected outputs and optional argument mutation. Passing smoke cases alone cannot establish correctness. Edit the input ranges or examples if the function has stricter requirements.

For regression checks, run this on a reviewed, known-good revision.

    ${command} --record

Inspect casework/baseline.json before using it. Keep the suite and baseline together, switch revisions, then run the first command again. Existing baselines are not overwritten. Use fresh copies for separate runs. Failures and baselines may contain sensitive values.

${patch?'Review candidate.patch for shared list state between calls. It changes the handling of explicit None. Only apply it after checking the intended behaviour, then rerun the same examples.':'No source changes are included.'}
` }
 if(sample)files[suite.file]=source
 if(patch)files['casework/candidate.patch']=patch
 return files
}
export {pack,suggestion}
