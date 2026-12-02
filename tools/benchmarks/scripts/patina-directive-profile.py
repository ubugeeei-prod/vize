import hashlib, json, os, pathlib, shutil, statistics, subprocess
root=pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out=root/'patina-directive-performance';out.mkdir()
source=root/'measurement-source'
subprocess.run(['git','clone','--no-hardlinks',str(root/'head'),str(source)],check=True,capture_output=True)
receipt={'driver':os.environ['GITHUB_SHA'],'roles':{},'processes':[]}
receipt['rustc']=subprocess.check_output(['rustc','-Vv'],text=True)
receipt['cpu']=subprocess.check_output(['lscpu'],text=True)
receipt['affinityCpu']=min(os.sched_getaffinity(0))
receipt['sourceDateEpoch']=subprocess.check_output(['git','show','-s','--format=%ct','HEAD'],cwd=root/'base',text=True).strip()
target=pathlib.Path(os.environ['RUNNER_TEMP'])/'patina-directive-target'
roles=['base','head','base-twin','head-twin']
for role in roles:
    logical=role.removesuffix('-twin')
    revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root/logical,text=True).strip()
    subprocess.run(['git','checkout','--detach','--force',revision],cwd=source,check=True,capture_output=True)
    subprocess.run(['git','clean','-ffd'],cwd=source,check=True,capture_output=True)
    assert not subprocess.check_output(['git','status','--porcelain'],cwd=source,text=True)
    argv=['cargo','bench','--locked','-p','vize_patina','--bench','davinci_markup','--no-run','--message-format=json-render-diagnostics']
    print('Building',role,revision,flush=True)
    child=subprocess.run(argv,cwd=source,env=dict(os.environ,CARGO_TARGET_DIR=str(target),SOURCE_DATE_EPOCH=receipt['sourceDateEpoch']),capture_output=True,text=True)
    (out/(role+'-build.stderr.txt')).write_text(child.stderr)
    (out/(role+'-build.stdout.jsonl')).write_text(child.stdout)
    assert child.returncode==0,child.stderr[-10000:]
    built=[a for line in child.stdout.splitlines() if (a:=json.loads(line)).get('reason')=='compiler-artifact' and a.get('target',{}).get('name')=='davinci_markup' and a.get('executable')]
    assert len(built)==1
    a=built[0];binary=pathlib.Path(a['executable'])
    retained=pathlib.Path(os.environ['RUNNER_TEMP'])/(role+'-directive-bench')
    shutil.copy2(binary,retained)
    receipt['roles'][role]={'revision':revision,'binary':str(retained),'sha256':hashlib.sha256(retained.read_bytes()).hexdigest(),'argv':argv,'features':a['features'],'profile':a['profile']}
    shutil.rmtree(target)
for role in ['base','head']:
    assert receipt['roles'][role]['sha256']==receipt['roles'][role+'-twin']['sha256'],(role,'independent clean-build twin changed executable bytes')
reports={role:{} for role in roles}
ids=['patina_jsx_markup_one_root','patina_s2_markup_one_root']
for pair in range(6):
    for role in (roles if pair%2==0 else list(reversed(roles))):
        argv=['taskset','-c',str(receipt['affinityCpu']),receipt['roles'][role]['binary'],'--bench','--measurement-time','0.2','--warm-up-time','0.2']
        child=subprocess.run(argv,cwd=source,capture_output=True,text=True)
        (out/f'{role}-{pair}.stdout.txt').write_text(child.stdout)
        (out/f'{role}-{pair}.stderr.txt').write_text(child.stderr)
        assert child.returncode==0,child.stdout[-5000:]+child.stderr[-5000:]
        for bench in ids:
            report=source/'tools/benchmarks/results/davinci'/f'{bench}.json'
            assert report.is_file(),str(report)
            data=json.loads(report.read_text())
            assert data['bench_id']==bench
            reports[role].setdefault(bench,[]).append(data)
            (out/f'{role}-{pair}-{bench}.json').write_bytes(report.read_bytes())
            report.unlink()
        receipt['processes'].append({'role':role,'pair':pair,'argv':argv})
summary=[]
for bench,baseline_allocs,ceiling in zip(ids,[1,8],[0,7]):
    a=reports['base'][bench];b=reports['head'][bench]
    ta=reports['base-twin'][bench];tb=reports['head-twin'][bench]
    assert all(x['allocs']==baseline_allocs for x in a+ta),(bench,'baseline reproduction',a+ta)
    assert all(x['allocs']==ceiling for x in b+tb),(bench,'unchanged allocation ceiling',b+tb)
    assert all(x['fixture']==a[0]['fixture'] and x['harness_version']==a[0]['harness_version'] for x in a+b)
    summary.append({'bench':bench,'baseAAWallRatio':statistics.median(y['wall_ns']['p50']/x['wall_ns']['p50'] for x,y in zip(a,ta)),'headAAWallRatio':statistics.median(y['wall_ns']['p50']/x['wall_ns']['p50'] for x,y in zip(b,tb)),'twinPairedWallRatio':statistics.median(y['wall_ns']['p50']/x['wall_ns']['p50'] for x,y in zip(ta,tb)),'combinedPairedWallRatio':statistics.median((b[i]['wall_ns']['p50']+tb[i]['wall_ns']['p50'])/(a[i]['wall_ns']['p50']+ta[i]['wall_ns']['p50']) for i in range(6)),'baseAllocs':[x['allocs'] for x in a],'headAllocs':[x['allocs'] for x in b],'unchangedCeiling':ceiling,'baseWallNs':[x['wall_ns']['p50'] for x in a],'headWallNs':[x['wall_ns']['p50'] for x in b],'pairedWallRatio':statistics.median(y['wall_ns']['p50']/x['wall_ns']['p50'] for x,y in zip(a,b)),'basePeakAllocBytes':[x['alloc_bytes_peak'] for x in a],'headPeakAllocBytes':[x['alloc_bytes_peak'] for x in b]})
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
(out/'summary.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2),flush=True)
