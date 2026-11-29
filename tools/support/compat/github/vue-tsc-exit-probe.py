import hashlib,json,os,pathlib,shutil,subprocess,tempfile,time
root=pathlib.Path(os.environ['GITHUB_WORKSPACE'])
source=root/'tools/support/compat/github/vue-tsc-exit-inputs'
out=root/'target/vue-tsc-exit-probe';out.mkdir(parents=True)
node=shutil.which('node')
cli=subprocess.check_output([node,'--input-type=module','-e',"import {createRequire} from 'node:module'; import path from 'node:path'; const r=createRequire(process.cwd()+'/tests/package.json'); console.log(path.join(path.dirname(r.resolve('vue-tsc/package.json')),'bin/vue-tsc.js'))"],cwd=root,text=True).strip()
meta={'node':subprocess.check_output([node,'--version'],text=True).strip(),'flags':os.environ['PROBE_FLAGS'].split(),'provider':cli,'input':json.loads((source/'source.json').read_text()),'samples':[]}
test_root=root/'target/vize-tests';test_root.mkdir(exist_ok=True)
for attempt in range(90):
    stage=['valid','invalid','repaired'][attempt%3]
    work=pathlib.Path(tempfile.mkdtemp(prefix='exit-oracle-',dir=test_root))
    for name in ['Probe.vue','proofs.ts','tsconfig.json']:
        data=(source/stage/name).read_bytes()
        assert hashlib.sha256(data).hexdigest()==meta['input']['input'][stage+'/'+name]
        (work/name).write_bytes(data)
    (work/'node_modules').symlink_to(root/'tests/node_modules',target_is_directory=True)
    argv=[node,*meta['flags'],cli,'--noEmit','--pretty','false']
    started=time.monotonic();child=subprocess.Popen(argv,cwd=work,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    stalled=False
    try:stdout,stderr=child.communicate(timeout=5)
    except subprocess.TimeoutExpired:
        with (out/f'backtrace-{attempt}-{child.pid}.txt').open('w') as stream:
            subprocess.run(['sudo','timeout','10s','gdb','--batch','--nx','-ex','set pagination off','-ex','set debuginfod enabled off','-ex','thread apply all bt','-p',str(child.pid)],stdout=stream,stderr=subprocess.STDOUT)
        try:stdout,stderr=child.communicate(timeout=max(.01,60-(time.monotonic()-started)))
        except subprocess.TimeoutExpired:
            stalled=True;child.terminate();stdout,stderr=child.communicate(timeout=10)
    expected=(source/stage/'expected-stdout.txt').read_bytes()
    packet={'attempt':attempt,'stage':stage,'pid':child.pid,'argv':argv,'status':child.returncode,'timeout':stalled,'elapsedSeconds':time.monotonic()-started,'stdout':stdout.decode(),'stderr':stderr.decode()}
    packet['pass']=not stalled and child.returncode==(2 if stage=='invalid' else 0) and stdout==expected and stderr==b''
    meta['samples'].append(packet)
    (out/'report.json').write_text(json.dumps(meta,indent=2)+'\n')
    print(json.dumps({key:packet[key] for key in ['attempt','stage','status','timeout','elapsedSeconds','pass']}),flush=True)
raise SystemExit(0 if all(row['pass'] for row in meta['samples']) else 1)
