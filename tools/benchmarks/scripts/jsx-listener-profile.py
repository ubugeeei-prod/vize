import hashlib, json, os, pathlib, statistics, subprocess, time

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'listener-measurements'
out.mkdir()
observer = root / 'tools/benchmarks/scripts/jsx-listener-profile.rs'
receipt = {'observerSha256': hashlib.sha256(observer.read_bytes()).hexdigest(), 'workflowSha': os.environ['GITHUB_SHA'], 'roles': {}, 'pairs': []}
receipt['rustc'] = subprocess.check_output(['rustc','-Vv'],text=True)
receipt['host']={
    'uname':subprocess.check_output(['uname','-a'],text=True),
    'cpu':subprocess.check_output(['lscpu'],text=True),
    'glibc':subprocess.check_output(['ldd','--version'],text=True),
    'cargoBuildJobs':os.environ.get('CARGO_BUILD_JOBS'),
    'allocatorEnvironment':{key:os.environ.get(key) for key in ['GLIBC_TUNABLES','MALLOC_TRIM_THRESHOLD_','MALLOC_ARENA_MAX','MALLOC_MMAP_THRESHOLD_']},
}
stack_profile=os.environ.get('VIZE_LISTENER_STACK_PROFILE')=='1'
receipt['purpose']='instrumented frame-pointer attribution only' if stack_profile else 'normal native comparison plus separate attribution'
roles = ['base','head'] if stack_profile else ['base','control','head']
for role in roles:
    source = root / role
    (source/'crates/vize_atelier_jsx/tests/listener_profile.rs').write_bytes(observer.read_bytes())
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
    assert subprocess.check_output(['git','diff','--name-only'],cwd=source,text=True)==''
    patch=''
    if role=='head' and not stack_profile:
        relative = 'davinci/vize_l0/src/allocator.rs'
        content = (source/relative).read_text()
        anchor = 'impl Allocator {\n'
        assert content.count(anchor) == 1
        content = content.replace(anchor, 'impl Drop for Allocator {\n    fn drop(&mut self) {\n        self.parked.get_mut().clear();\n        self.oxc.reset();\n    }\n}\n\n'+anchor)
        old = '            oxc: oxc_allocator::Allocator::with_capacity(capacity),\n            ..Self::default()'
        new = '            oxc: oxc_allocator::Allocator::with_capacity(capacity),\n            parked: RefCell::default(),\n            #[cfg(debug_assertions)]\n            identity: generation::ArenaIdentity::default(),'
        assert content.count(old) == 1
        (source/relative).write_text(content.replace(old,new))
        patch=subprocess.check_output(['git','diff','--',relative],cwd=source,text=True)
        (out/'head-source.patch').write_text(patch)
    env = dict(os.environ, CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/jsx-listener-'+role)
    argv = ['cargo','test','--locked','--profile','ci-opt','-p','vize_atelier_jsx','--test','listener_profile','--no-run','--message-format=json-render-diagnostics']
    if stack_profile:
        env['RUSTFLAGS']='-Cforce-frame-pointers=yes'
        argv.extend(['--config','profile.ci-opt.debug=1'])
    build = subprocess.run(argv,cwd=source,env=env,capture_output=True,text=True,timeout=1800)
    (out/(role+'-build.stdout.jsonl')).write_text(build.stdout)
    (out/(role+'-build.stderr.txt')).write_text(build.stderr)
    assert build.returncode==0,build.stderr[-5000:]
    artifacts = [json.loads(line) for line in build.stdout.splitlines()]
    built = [row for row in artifacts if row.get('reason')=='compiler-artifact' and row.get('target',{}).get('name')=='listener_profile' and row.get('executable')]
    assert len(built)==1
    binary = pathlib.Path(built[0]['executable'])
    receipt['roles'][role] = {'revision':revision,'binary':str(binary),'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'argv':argv,'features':built[0]['features'],'profile':built[0]['profile']}
    receipt['roles'][role]['diagnosticSourcePatch']=patch
    receipt['roles'][role]['diagnosticSourcePatchSha256']=hashlib.sha256(patch.encode()).hexdigest()
    receipt['roles'][role]['rustflags']=env.get('RUSTFLAGS','')
    assert not built[0]['profile']['debug_assertions']
    assert 'profiling' not in built[0]['features']

if stack_profile:
    # Reproduce the original retained-prefix workload, extending only its
    # 128-element SSR cell. The isolated control uses the same binary/input.
    perf=os.environ['PERF_BIN']
    for protocol in ['mixed','isolated']:
        for role in ['base','head']:
            prefix=f'fp-{protocol}-{role}'
            env=dict(os.environ,VIZE_LISTENER_PROFILE=str(out/(prefix+'.json')),VIZE_LISTENER_ITERATIONS='10000')
            if protocol=='mixed': env['VIZE_LISTENER_MIXED_FOCUS']='1'
            else: env['VIZE_LISTENER_FILTER']='128:values:vapor-ssr'
            argv=[perf,'record','-e','cpu-clock','-F','999','--call-graph','fp','-o',str(out/(prefix+'.data')),'--',receipt['roles'][role]['binary'],'--exact','capture_listener_profile','--nocapture']
            run=subprocess.run(argv,cwd=root/role,env=env,capture_output=True,text=True,timeout=180)
            (out/(prefix+'.stdout.txt')).write_text(run.stdout)
            (out/(prefix+'.stderr.txt')).write_text(run.stderr)
            assert run.returncode==0,run.stderr
            report=subprocess.run([perf,'report','--stdio','--no-children','--percent-limit','0.5','--call-graph','graph,0.5,caller','--sort','symbol,dso,srcline','-i',str(out/(prefix+'.data'))],capture_output=True,text=True,check=True)
            (out/(prefix+'-report.txt')).write_text(report.stdout)
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    raise SystemExit(0)

def run_packet(role,pair,prefix,selector):
    path=out/f'{prefix}-{role}-{pair}.json'
    env=dict(os.environ,VIZE_LISTENER_PROFILE=str(path))
    if selector is not None:env['VIZE_LISTENER_FILTER']=selector
    else:env.pop('VIZE_LISTENER_FILTER',None)
    started=time.monotonic_ns()
    run=subprocess.run([receipt['roles'][role]['binary'],'--exact','capture_listener_profile','--nocapture'],cwd=root/role,env=env,capture_output=True,text=True,timeout=180)
    receipt['pairs'].append({'prefix':prefix,'selector':selector,'pair':pair,'role':role,'elapsedNs':time.monotonic_ns()-started,'status':run.returncode})
    path.with_suffix('.stdout.txt').write_text(run.stdout)
    path.with_suffix('.stderr.txt').write_text(run.stderr)
    assert run.returncode==0,run.stderr
    return json.loads(path.read_text())

def summary(base,head):
    for a,b in zip(base,head):
        assert (a['source'],a['kind'],a['mode'],a['iterations'])==(b['source'],b['kind'],b['mode'],b['iterations'])
        if a['callbacks'] or a['mode'] in ['vdom','vapor-ssr']:assert a['output']==b['output']
    a=[statistics.median(row['samplesNs'])/row['iterations'] for row in base]
    b=[statistics.median(row['samplesNs'])/row['iterations'] for row in head]
    return {'count':base[0]['count'],'kind':base[0]['kind'],'callbacks':base[0]['callbacks'],'mode':base[0]['mode'],'baseMedianNs':statistics.median(a),'headMedianNs':statistics.median(b),'pairedRatio':statistics.median([y/x for x,y in zip(a,b)]),'baseProcessMediansNs':a,'headProcessMediansNs':b,'baseOutputBytes':len(base[0]['output'].encode()),'headOutputBytes':len(head[0]['output'].encode()),'baseArenaBytes':base[0]['arenaBytes'],'headArenaBytes':head[0]['arenaBytes']}

# The original mixed observer retains all preceding emitted-code packets.
# Keep it as a separate diagnostic and qualify every API scenario independently.
mixed={role:[] for role in roles}
for pair in range(5):
    for role in (roles if pair%2==0 else list(reversed(roles))):
        mixed[role].append(run_packet(role,pair,'mixed',None))
mixed_rows=[summary([trial[index] for trial in mixed['base']],[trial[index] for trial in mixed['head']]) for index in range(36)]
(out/'summary-mixed.json').write_text(json.dumps(mixed_rows,indent=2)+'\n')
control_rows=[summary([trial[index] for trial in mixed['base']],[trial[index] for trial in mixed['control']]) for index in range(36)]
treatment_rows=[summary([trial[index] for trial in mixed['control']],[trial[index] for trial in mixed['head']]) for index in range(36)]
for control,head in zip(mixed['control'],mixed['head']):
    assert all(a['output']==b['output'] for a,b in zip(control,head))
(out/'summary-mixed-control.json').write_text(json.dumps(control_rows,indent=2)+'\n')
(out/'summary-mixed-treatment.json').write_text(json.dumps(treatment_rows,indent=2)+'\n')
control_isolated=[]
treatment_isolated=[]
rows=[]
for index,reference in enumerate(mixed['base'][0]):
    selector=f"{reference['count']}:{reference['kind']}:{reference['mode']}"
    trial={role:[] for role in roles}
    for pair in range(5):
        for role in (roles if pair%2==0 else list(reversed(roles))):
            packet=run_packet(role,pair,f'isolated-{index}',selector)
            assert len(packet)==1
            trial[role].append(packet[0])
    rows.append(summary(trial['base'],trial['head']))
    assert all(a['output']==b['output'] for a,b in zip(trial['control'],trial['head']))
    control_isolated.append(summary(trial['base'],trial['control']))
    treatment_isolated.append(summary(trial['control'],trial['head']))
    (out/'summary-isolated-control.json').write_text(json.dumps(control_isolated,indent=2)+'\n')
    (out/'summary-isolated-treatment.json').write_text(json.dumps(treatment_isolated,indent=2)+'\n')
    (out/'summary-isolated.json').write_text(json.dumps(rows,indent=2)+'\n')
    print(selector,rows[-1]['pairedRatio'],flush=True)
(out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
(out/'summary.json').write_text(json.dumps(rows,indent=2)+'\n')
print(json.dumps(rows,indent=2))

# Attribute the unchanged SSR controls independently of native wall timing.
# Keep every native comparison above; instruction profiles explain differences
# without changing the optimized build or selecting a favorable timing table.
for count in [32,128]:
    for role in ['base','head']:
        prefix=f'callgrind-{count}-{role}'
        env=dict(os.environ,VIZE_LISTENER_PROFILE=str(out/(prefix+'.json')),VIZE_LISTENER_FILTER=f'{count}:values:vapor-ssr')
        argv=['valgrind','--tool=callgrind','--cache-sim=no',f'--callgrind-out-file={out/(prefix+".out")}',receipt['roles'][role]['binary'],'--exact','capture_listener_profile','--nocapture']
        run=subprocess.run(argv,cwd=root/role,env=env,capture_output=True,text=True,timeout=300)
        (out/(prefix+'.stdout.txt')).write_text(run.stdout)
        (out/(prefix+'.stderr.txt')).write_text(run.stderr)
        assert run.returncode==0,run.stderr
        for inclusive in ['no','yes']:
            annotated=subprocess.run(['callgrind_annotate',f'--inclusive={inclusive}','--threshold=99',str(out/(prefix+'.out'))],capture_output=True,text=True,check=True)
            (out/(prefix+'-inclusive-'+inclusive+'.txt')).write_text(annotated.stdout)

# Sample the native allocator/kernel behavior too: Callgrind's instruction
# totals are lower on head, while native wall time remains materially higher.
perf=os.environ['PERF_BIN']
for count in [32,128]:
    for role in ['base','head']:
        prefix=f'native-{count}-{role}'
        env=dict(os.environ,VIZE_LISTENER_PROFILE=str(out/(prefix+'.json')),VIZE_LISTENER_FILTER=f'{count}:values:vapor-ssr',VIZE_LISTENER_ITERATIONS='10000')
        binary=receipt['roles'][role]['binary']
        argv=[perf,'record','-e','cpu-clock','-F','999','--call-graph','dwarf','-o',str(out/(prefix+'.data')),'--',binary,'--exact','capture_listener_profile','--nocapture']
        run=subprocess.run(argv,cwd=root/role,env=env,capture_output=True,text=True,timeout=180)
        (out/(prefix+'.stdout.txt')).write_text(run.stdout)
        (out/(prefix+'.stderr.txt')).write_text(run.stderr)
        assert run.returncode==0,run.stderr
        report=subprocess.run([perf,'report','--stdio','--no-children','--percent-limit','0.5','--sort','symbol,dso','-i',str(out/(prefix+'.data'))],capture_output=True,text=True,check=True)
        (out/(prefix+'-report.txt')).write_text(report.stdout)
        env['VIZE_LISTENER_ITERATIONS']='100'
        env['VIZE_LISTENER_PROFILE']=str(out/(prefix+'-strace.json'))
        trace=subprocess.run(['strace','-f','-c',binary,'--exact','capture_listener_profile','--nocapture'],cwd=root/role,env=env,capture_output=True,text=True,timeout=60)
        (out/(prefix+'-strace.stdout.txt')).write_text(trace.stdout)
        (out/(prefix+'-strace.stderr.txt')).write_text(trace.stderr)
        assert trace.returncode==0,trace.stderr
