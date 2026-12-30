import asyncio
import importlib.util
import inspect
import json
import sys
import time
import statistics
from pathlib import Path

folder = Path(__file__).resolve().parent
spec = json.loads((folder / 'cases.json').read_text(encoding='utf8'))
target = Path.cwd() / spec['file']
sys.path[:0] = [str(Path.cwd()), str(target.parent)]
module_spec = importlib.util.spec_from_file_location('casework_target', target)
module = importlib.util.module_from_spec(module_spec)
sys.modules[module_spec.name] = module
module_spec.loader.exec_module(module)
fn = getattr(module, spec['function'])
baseline = folder / 'baseline.json'
record = '--record' in sys.argv
if record and baseline.exists():
    sys.exit('A baseline exists. Move it aside before recording a new one.')
expected = {} if record or not baseline.exists() else json.loads(baseline.read_text(encoding='utf8'))
if expected and expected['suite'] != spec:
    sys.exit('Cases changed. Use the original suite or record a separate baseline.')
results = {}
failures = []
timings = []
settings = spec.get('settings', {})
mode = settings.get('mode', 'mixed')
if mode == 'regression' and not expected and not record:
    sys.exit('Run with --record on a reviewed revision first.')

def invoke(args):
    value = fn(*args)
    return asyncio.run(value) if inspect.isawaitable(value) else value


def canonical(value):
    return json.dumps(value, sort_keys=True, allow_nan=False, ensure_ascii=False)

for case in spec['cases']:
    key = case['id']
    args = json.loads(json.dumps(case['args']))
    issue = dict(case, expected=case.get('expected', expected.get('values', {}).get(key, 'No baseline')))
    try:
        if mode == 'timing':
            invoke(json.loads(json.dumps(args)))
            elapsed = []
            for _ in range(settings['runs']):
                fresh = json.loads(json.dumps(case['args']))
                start = time.perf_counter_ns()
                result = invoke(fresh)
                elapsed.append((time.perf_counter_ns()-start)/1e6)
                args = fresh
            median = statistics.median(elapsed)
            timings.append(dict(id=key, median_ms=median, min_ms=min(elapsed), max_ms=max(elapsed)))
            if median > settings['budget']:
                raise AssertionError(f'Median {median:.4f} ms exceeded budget')
        else:
            result = invoke(args)
        if mode == 'property':
            rule = settings['rule']
            if rule == 'repeat' and canonical(result) != canonical(invoke(json.loads(json.dumps(case['args'])))):
                raise AssertionError('Repeat call returned a different result')
            if rule == 'idempotent' and canonical(result) != canonical(invoke([json.loads(canonical(result))])):
                raise AssertionError('f(f(x)) differs from f(x)')
            if rule == 'nonnegative' and (type(result) not in (int,float) or result < 0):
                raise AssertionError('Expected a non-negative number')
            if rule == 'length' and len(result) != len(case['args'][0]):
                raise AssertionError('Length changed')
        result = json.loads(canonical(result))
        issue['actual'] = result
        results[key] = result
        if 'expected' in case or expected:
            want = issue['expected']
            equal = result == want and isinstance(result, (int,float)) and isinstance(want,(int,float)) and not isinstance(result,bool) and not isinstance(want,bool)
            if not equal and canonical(result) != canonical(want):
                raise AssertionError('Unexpected result')
        if spec['pure'] and canonical(args) != canonical(case['args']):
            raise AssertionError('Arguments mutated')
    except Exception as exc:
        failures.append(dict(issue, error=f'{type(exc).__name__}: {exc}'))

if mode == 'timing':
    (folder / 'timings.json').write_text(json.dumps(timings,indent=2),encoding='utf8')
if record and not failures:
    baseline.write_text(json.dumps(dict(suite=spec,values=results),indent=2),encoding='utf8')
(folder / 'failures.json').write_text(json.dumps(failures,indent=2),encoding='utf8')
print(f"{len(spec['cases'])} cases, {len(failures)} failures. See failures.json.")
if not expected:
    print('Only explicit examples check expected results. Other cases check execution and enabled invariants.')
sys.exit(int(bool(failures)))
