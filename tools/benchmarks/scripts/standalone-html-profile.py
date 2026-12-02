import hashlib, json, os, pathlib, statistics, subprocess, shutil, re

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root/'standalone-html-performance'
out.mkdir()
receipt = {'driver':os.environ['GITHUB_SHA'],'roles':{},'processes':[]}
head = root/'head'
files = subprocess.check_output(['git','ls-files','-z'],cwd=head).split(b'\0')
paths = []
non_string_inputs = []
for name in files:
    if not name.endswith((b'.html',b'.html.txt')) or not (head/name.decode()).is_file():
        continue
    path = name.decode()
    data = (head/path).read_bytes()
    try:
        data.decode('utf-8')
    except UnicodeDecodeError as error:
        # This existing host-operation fixture cannot be an argument of the
        # Rust API, whose source parameter is &str. Keep its exact identity and
        # decode rejection in the receipt; never silently omit another file.
        assert path == 'tests/_fixtures/differential/lint/oxlint-original-html-operation-7903/InvalidUtf8.html', path
        non_string_inputs.append({'path':path,'sha256':hashlib.sha256(data).hexdigest(),'kind':'outside-&str-input-domain','decodeError':str(error)})
    else:
        paths.append(path)
receipt['nonStringInputs'] = non_string_inputs
assert paths
manifest = out/'manifest.json'
manifest.write_text(json.dumps([str(head/p) for p in paths]))
external = out/'external-manifest.txt'
external.write_text(''.join(str(head/p)+'\0' for p in paths))
receipt['inputs'] = [{'path':p,'sha256':hashlib.sha256((head/p).read_bytes()).hexdigest()} for p in paths]
observer = root/'tools/benchmarks/scripts/standalone-html-profile.rs'
receipt['observerSha256'] = hashlib.sha256(observer.read_bytes()).hexdigest()
receipt['rustc'] = subprocess.check_output(['rustc','-Vv'],text=True)
receipt['cpu'] = subprocess.check_output(['lscpu'],text=True)
source = root/'measurement-source'
subprocess.run(['git','clone','--no-hardlinks',str(head),str(source)],check=True,capture_output=True)
for role in ['base','head']:
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root/role,text=True).strip()
    subprocess.run(['git','checkout','--detach','--force',revision],cwd=source,check=True,capture_output=True)
    subprocess.run(['git','clean','-ffd'],cwd=source,check=True,capture_output=True)
    assert not subprocess.check_output(['git','status','--porcelain'],cwd=source,text=True)
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
    product = source/'crates/vize_patina/src/linter/engine/standalone.rs'
    tests = product.parent/'standalone/tests.rs'
    if role == 'base':
        tests.parent.mkdir(exist_ok=True)
        tests.write_bytes((head/'crates/vize_patina/src/linter/engine/standalone/tests.rs').read_bytes())
        product.write_text(product.read_text()+'\n#[cfg(test)]\nmod tests;\n')
    product.write_text(product.read_text()+'\n#[cfg(test)]\nmod profile;\n')
    (product.parent/'standalone/profile.rs').write_bytes(observer.read_bytes())
    patch = subprocess.check_output(['git','diff','--',str(product.relative_to(source))],cwd=source,text=True)
    (out/(role+'-test-module.patch')).write_text(patch)
    argv = ['cargo','test','--locked','--profile','ci-opt','-p','vize_patina','--lib','--no-run','--message-format=json-render-diagnostics']
    child = subprocess.run(argv,cwd=source,env=dict(os.environ,CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/standalone-html-target'),capture_output=True,text=True)
    (out/(role+'-build.stderr.txt')).write_text(child.stderr)
    (out/(role+'-build.stdout.jsonl')).write_text(child.stdout)
    assert child.returncode == 0, child.stderr[-8000:]
    built = [a for line in child.stdout.splitlines() if (a:=json.loads(line)).get('reason')=='compiler-artifact' and a.get('target',{}).get('name')=='vize_patina' and a.get('executable')]
    assert len(built)==1
    a=built[0];binary=pathlib.Path(a['executable'])
    retained = pathlib.Path(os.environ['RUNNER_TEMP'])/(role+'-profile-binary')
    shutil.copy2(binary,retained)
    binary = retained
    receipt['roles'][role]={'revision':revision,'binary':str(binary),'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'argv':argv,'features':a['features'],'profile':a['profile']}
    for label,args in [('focused',['linter::engine::standalone::tests::','--nocapture']),('text-reads',['markup::node::tests::','--nocapture']),('surface-queries',['markup::l2::surface_index::tests::','--nocapture']),('callback-metadata',['markup::batch::tests::','--nocapture']),('external',['linter::engine::standalone::tests::standalone_html_external_corpus_preserves_complete_packets','--exact','--ignored','--nocapture'])]:
        child = subprocess.run([str(binary),*args],cwd=source,env=dict(os.environ,VIZE_STANDALONE_HTML_MANIFEST=str(external)),capture_output=True,text=True)
        (out/(role+'-'+label+'.stdout.txt')).write_text(child.stdout)
        (out/(role+'-'+label+'.stderr.txt')).write_text(child.stderr)
        assert child.returncode == 0, child.stdout[-8000:]+child.stderr[-8000:]
        if label != 'text-reads' or role == 'head':
            assert re.search(r'test result: ok\. [1-9][0-9]* passed', child.stdout), (role,label,'empty focused control',child.stdout)
    shutil.rmtree(pathlib.Path(os.environ['RUNNER_TEMP'])/'standalone-html-target')

summary=[]
for group, preset in [(group,preset) for group in ['all','small'] for preset in ['default','opinionated','essential','incremental','ecosystem','nuxt','all']]:
    samples={'base':[],'head':[]}
    for pair in range(5):
        for role in (['base','head'] if pair%2==0 else ['head','base']):
            packet=out/f'{group}-{preset}-{role}-{pair}.json'
            memory=packet.with_suffix('.rss.txt')
            argv=['/usr/bin/time','-f','%M','-o',str(memory),receipt['roles'][role]['binary'],'linter::engine::standalone::profile::standalone_html_profile','--exact','--ignored','--nocapture']
            env=dict(os.environ,VIZE_HTML_MANIFEST=str(manifest),VIZE_HTML_OUTPUT=str(packet),VIZE_HTML_PRESET=preset,VIZE_HTML_GROUP=group)
            child=subprocess.run(argv,cwd=source,env=env,capture_output=True,text=True)
            (out/f'{group}-{preset}-{role}-{pair}.stderr.txt').write_text(child.stderr)
            assert child.returncode==0,child.stdout[-8000:]+child.stderr[-8000:]
            data=json.loads(packet.read_text());samples[role].append(data)
            receipt['processes'].append({'role':role,'group':group,'preset':preset,'pair':pair,'maxRssKiB':int(memory.read_text())})
    for a,b in zip(samples['base'],samples['head']):
        assert a['packets']==b['packets'], 'complete public-entry diagnostic packet drift'
    a=[statistics.median(r['samplesNs'])/r['iterations'] for r in samples['base']]
    b=[statistics.median(r['samplesNs'])/r['iterations'] for r in samples['head']]
    per_file = []
    if group == 'all':
        for file in range(samples['base'][0]['files']):
            base = [statistics.median(r['perFile'][file]['samplesNs'])/r['perFile'][file]['iterations'] for r in samples['base']]
            head_times = [statistics.median(r['perFile'][file]['samplesNs'])/r['perFile'][file]['iterations'] for r in samples['head']]
            per_file.append({'path':samples['base'][0]['perFile'][file]['path'],'baseProcessMediansNs':base,'headProcessMediansNs':head_times,'pairedRatio':statistics.median(y/x for x,y in zip(base,head_times))})
    (out/f'{group}-{preset}-per-file-summary.json').write_text(json.dumps(per_file,indent=2))
    summary.append({'group':group,'preset':preset,'files':samples['base'][0]['files'],'baseProcessMediansNs':a,'headProcessMediansNs':b,'pairedRatio':statistics.median(y/x for x,y in zip(a,b))})
(out/'summary.json').write_text(json.dumps(summary,indent=2))
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
print(json.dumps(summary,indent=2))
