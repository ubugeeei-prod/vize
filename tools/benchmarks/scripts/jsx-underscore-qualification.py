import hashlib, json, os, pathlib, subprocess, shutil

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'underscore-qualification'
out.mkdir()
observer = root / 'tools/benchmarks/scripts/jsx-underscore-capture.rs'
entry_root = os.environ.get('VIZE_CAPTURE_ENTRY_ROOT', 'jsx-underscore-modifiers-12313')
entry = root / 'head/tests/_fixtures/differential/compiler' / entry_root / 'App.jsx.txt'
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
    changed_target = os.environ.get('VIZE_CAPTURE_CHANGED_TARGET', 'vapor')
    if changed_target != 'all' and a['target'] != changed_target: assert a == b, a['target']
assert any(a != b for a,b in zip(base,head))
negative_case = os.environ.get('VIZE_CAPTURE_NEGATIVE_CASE', 'babel-blocks/elements-fragment-updates' if os.environ.get('VIZE_CAPTURE_BABEL_REVIEW') == '1' else '')
if negative_case:
    for relative in ['node_modules','tests/node_modules','tests/tooling/jsx-vapor-oracle/node_modules']:
        provider = root/'head'/relative
        destination = root/'base'/relative
        assert provider.is_dir()
        if not destination.exists(): destination.symlink_to(provider,target_is_directory=True)
    # Run the real parent producer against the exact same proposed cases.
    # Only fixture and inventory bytes are copied; product sources stay at base.
    for relative in ['crates/vize_atelier_jsx/tests/VUE_JSX_VAPOR_COMPAT_INVENTORY.md', *['crates/vize_atelier_jsx/tests/vue_jsx_vapor_compat/fixtures/'+name for name in ['corpus.json','verdicts.json','value-coverage.json']]]:
        shutil.copyfile(root/'head'/relative,root/'base'/relative)
    patch = subprocess.check_output(['git','diff','--','crates/vize_atelier_jsx/tests'],cwd=root/'base',text=True)
    (out/'base-negative-fixtures.patch').write_text(patch)
    env = dict(os.environ,CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/underscore-base',VIZE_JSX_VAPOR_COMPAT_CAPTURE=str(out/'base-negative-modules.json'),VIZE_JSX_VAPOR_COMPAT_TRACE_CAPTURE=str(out/'base-negative-traces.json'))
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','vue_jsx_vapor_compat_oracle','--','--nocapture']
    run = subprocess.run(argv,cwd=root/'base',env=env,capture_output=True,text=True,timeout=600)
    (out/'base-negative.stdout.txt').write_text(run.stdout)
    (out/'base-negative.stderr.txt').write_text(run.stderr)
    receipt['baseNegative'] = {'argv':argv,'status':run.returncode,'fixturePatchSha256':hashlib.sha256(patch.encode()).hexdigest()}
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
    assert run.returncode != 0
    assert negative_case in run.stdout+run.stderr
if os.environ.get('VIZE_CAPTURE_EMBEDDED_REVIEW') == '1':
    env = dict(os.environ,CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/underscore-head',VIZE_JSX_NESTED_RUNTIME_CAPTURE=str(out/'head-nested-runtime.json'))
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','nested_typecheck_runtime','--','--nocapture']
    run = subprocess.run(argv,cwd=root/'head',env=env,capture_output=True,text=True,timeout=600)
    (out/'head-nested-runtime.stdout.txt').write_text(run.stdout)
    (out/'head-nested-runtime.stderr.txt').write_text(run.stderr)
    assert (out/'head-nested-runtime.json').exists(), run.stderr[-5000:]
    if os.environ.get('VIZE_EXPECT_NESTED_RUNTIME_SUCCESS') == '1':
        assert run.returncode == 0, run.stderr[-5000:]+run.stdout[-3000:]
    packet = json.loads((out/'head-nested-runtime.json').read_text())
    assert len(packet['cases']) == 4
    receipt['nestedRuntimeCapture'] = {'argv':argv,'status':run.returncode,'changed':[[row['name'],row['mode']] for row in packet['cases'] if row['current'] != row['expected']]}
    env.pop('VIZE_JSX_NESTED_RUNTIME_CAPTURE')
    env['INSTA_UPDATE'] = 'no' if os.environ.get('VIZE_EXPECT_NESTED_RUNTIME_SUCCESS') == '1' else 'always'
    for target in ['jsx_history','babel_compat_oracle','control_flow','parity_vdom','parity_vapor','parity_tsx','compiler_corpus']:
        argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test',target,'--','--nocapture']
        run = subprocess.run(argv,cwd=root/'head',env=env,capture_output=True,text=True,timeout=600)
        (out/('head-'+target+'.stdout.txt')).write_text(run.stdout)
        (out/('head-'+target+'.stderr.txt')).write_text(run.stderr)
        assert run.returncode == 0, run.stderr[-5000:]+run.stdout[-3000:]
    changed = subprocess.check_output(['git','diff','--name-only'],cwd=root/'head',text=True).splitlines()
    assert all(path.startswith('crates/vize_atelier_jsx/tests/snapshots/') and path.endswith('.snap') for path in changed),changed
    (out/'head-embedded-snapshots.patch').write_text(subprocess.check_output(['git','diff'],cwd=root/'head',text=True))
    for relative in changed:
        destination = out/'reviewed-snapshots'/relative
        destination.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(root/'head'/relative,destination)
    receipt['reviewedEmbeddedSnapshotPaths'] = changed
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
if os.environ.get('VIZE_CAPTURE_BABEL_REVIEW') == '1':
    copied_test = 'crates/vize_atelier_jsx/tests/babel_block_children.rs'
    shutil.copyfile(root/'head'/copied_test,root/'base'/copied_test)
    env['VIZE_BABEL_BLOCK_CAPTURE'] = str(out/'base-block-controls')
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','babel_block_children','--','--nocapture']
    run = subprocess.run(argv,cwd=root/'base',env=env,capture_output=True,text=True,timeout=600)
    (out/'base-block-negative.stdout.txt').write_text(run.stdout)
    (out/'base-block-negative.stderr.txt').write_text(run.stderr)
    receipt['baseBlockNegative'] = {'argv':argv,'status':run.returncode,'testSha256':hashlib.sha256((root/'head'/copied_test).read_bytes()).hexdigest()}
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
    assert run.returncode != 0
    assert (out/'base-block-controls/modules.json').exists()
    assert (out/'base-block-controls/trace.json').exists()
    env = dict(os.environ,CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/underscore-head',INSTA_UPDATE='always')
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','babel_compat_oracle','--','--nocapture']
    run = subprocess.run(argv,cwd=root/'head',env=env,capture_output=True,text=True,timeout=600)
    (out/'head-babel-snapshot-review.stdout.txt').write_text(run.stdout)
    (out/'head-babel-snapshot-review.stderr.txt').write_text(run.stderr)
    assert run.returncode == 0, run.stderr[-4000:]+run.stdout[-4000:]
    argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx','--test','jsx_history','--','--nocapture']
    run = subprocess.run(argv,cwd=root/'head',env=env,capture_output=True,text=True,timeout=600)
    (out/'head-history-snapshot-review.stdout.txt').write_text(run.stdout)
    (out/'head-history-snapshot-review.stderr.txt').write_text(run.stderr)
    assert run.returncode == 0, run.stderr[-4000:]+run.stdout[-4000:]
    paths = subprocess.check_output(['git','diff','--name-only'],cwd=root/'head',text=True).splitlines()
    assert all(path.startswith('crates/vize_atelier_jsx/tests/snapshots/') and path.endswith('.snap') for path in paths),paths
    (out/'head-snapshots.patch').write_text(subprocess.check_output(['git','diff'],cwd=root/'head',text=True))
    for relative in paths:
        dest = out/'reviewed-snapshots'/relative
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(root/'head'/relative,dest)
    env.pop('INSTA_UPDATE')
    env['VIZE_BABEL_BLOCK_CAPTURE'] = str(out/'head-block-controls')
    for target in [['--test','babel_compat_oracle'],['--test','babel_block_children'],['--test','jsx_history'],['--test','template_refs'],['--lib']]:
        argv = ['cargo','test','--locked','--profile','ci','-p','vize_atelier_jsx',*target,'--','--nocapture']
        run = subprocess.run(argv,cwd=root/'head',env=env,capture_output=True,text=True,timeout=600)
        name = 'head-'+target[1]+'-verified' if target[0] == '--test' else 'head-lib'
        (out/(name+'.stdout.txt')).write_text(run.stdout)
        (out/(name+'.stderr.txt')).write_text(run.stderr)
        assert run.returncode == 0, run.stderr[-4000:]+run.stdout[-4000:]
    receipt['reviewedSnapshotPaths'] = paths
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))
print('Unchanged target packets match completely; changed client packet captured; all mounted cases passed')
