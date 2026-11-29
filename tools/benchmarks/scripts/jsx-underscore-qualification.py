import hashlib, json, os, pathlib, subprocess

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'underscore-qualification'
out.mkdir()
observer = root / 'tools/benchmarks/scripts/jsx-underscore-capture.rs'
entry = root / 'head/tests/_fixtures/differential/compiler/jsx-underscore-modifiers-12313/App.jsx.txt'
receipt = {'workflowSha':os.environ['GITHUB_SHA'], 'observerSha256':hashlib.sha256(observer.read_bytes()).hexdigest(), 'inputSha256':hashlib.sha256(entry.read_bytes()).hexdigest(), 'roles':{}}
for role in ['base', 'head']:
    source = root / role
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
    assert subprocess.check_output(['git','diff','--name-only'],cwd=source,text=True) == ''
    (source/'crates/vize_atelier_jsx/tests/underscore_capture.rs').write_bytes(observer.read_bytes())
    env = dict(os.environ,CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/underscore-'+role,VIZE_UNDERSCORE_INPUT=str(entry),VIZE_UNDERSCORE_OUTPUT=str(out/(role+'-modules.json')))
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','underscore_capture','--','--nocapture']
    run = subprocess.run(argv,cwd=source,env=env,capture_output=True,text=True,timeout=1800)
    (out/(role+'-capture.stdout.txt')).write_text(run.stdout)
    (out/(role+'-capture.stderr.txt')).write_text(run.stderr)
    receipt['roles'][role] = {'revision':revision,'captureArgv':argv,'captureStatus':run.returncode}
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
    assert run.returncode == 0, run.stderr[-5000:]
    if role == 'head':
        env.update(VIZE_JSX_VAPOR_COMPAT_CAPTURE=str(out/'mounted-modules.json'),VIZE_JSX_VAPOR_COMPAT_TRACE_CAPTURE=str(out/'mounted-traces.json'))
        argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','vue_jsx_vapor_compat_oracle','--','--nocapture']
        run = subprocess.run(argv,cwd=source,env=env,capture_output=True,text=True,timeout=600)
        (out/'head-mounted.stdout.txt').write_text(run.stdout)
        (out/'head-mounted.stderr.txt').write_text(run.stderr)
        receipt['roles'][role].update(mountedArgv=argv,mountedStatus=run.returncode)
        (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
        assert run.returncode == 0, run.stderr[-5000:]+run.stdout[-3000:]
base = json.loads((out/'base-modules.json').read_text())
head = json.loads((out/'head-modules.json').read_text())
for a,b in zip(base,head):
    assert a['target'] == b['target']
    if a['target'] != 'vapor': assert a == b, a['target']
assert base[1] != head[1]
print('Complete VDOM and both SSR packets unchanged; client Vapor changed; all mounted cases passed')
