import json, os, re, statistics, subprocess
from pathlib import Path
base=Path('base-executable.txt').read_text().strip()
head=Path('head-executable.txt').read_text().strip()
raw=[]
for pair in range(21):
    order=[('base',base),('head',head)] if pair%2==0 else [('head',head),('base',base)]
    order.extend([('control-a',base),('control-b',base)])
    for phase,exe in order:
        completed=subprocess.run([exe,'script_suppression_action_batch','--ignored','--nocapture','--test-threads=1'],text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        Path(f'evidence/pair-{pair:02}-{phase}.log').write_text(completed.stdout)
        assert completed.returncode==0, completed.stdout
        assert '1 passed' in completed.stdout, completed.stdout
        values=re.findall(r'ACTION_BATCH scenario=(\S+) calls=(\d+) total_ns=(\d+)',completed.stdout)
        assert len(values)==4, completed.stdout
        for scenario,calls,total in values:
            raw.append({'pair':pair,'phase':phase,'scenario':scenario,'calls':int(calls),'totalNs':int(total),'nsPerAction':int(total)/int(calls)})
Path('evidence/raw.json').write_text(json.dumps(raw,indent=2)+'\n')
summary=[]
for scenario in sorted({r['scenario'] for r in raw}):
    pairs=[]
    for pair in range(21):
        values={r['phase']:r['nsPerAction'] for r in raw if r['scenario']==scenario and r['pair']==pair}
        pairs.append({'pair':pair,**values,'headOverBase':values['head']/values['base'],'controlOverControl':values['control-b']/values['control-a']})
    row={'scenario':scenario,'baseMedianNs':statistics.median(p['base'] for p in pairs),'headMedianNs':statistics.median(p['head'] for p in pairs),'medianRatio':statistics.median(p['headOverBase'] for p in pairs),'controlMedianRatio':statistics.median(p['controlOverControl'] for p in pairs),'pairs':pairs}
    summary.append(row)
    print(json.dumps({k:v for k,v in row.items() if k!='pairs'}),flush=True)
Path('evidence/summary.json').write_text(json.dumps(summary,indent=2)+'\n')
