import hashlib,json,os,pathlib,re,subprocess

root=pathlib.Path(os.environ['RUNNER_TEMP'])/'directory-record-miri';root.mkdir()
source=pathlib.Path('crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index/linux_names/entry.rs').read_text()
workspace_lock=pathlib.Path('Cargo.lock').read_text()
block,=re.findall(r'\[\[package\]\]\nname = "libc"\n([\s\S]*?)(?=\n\[\[package\]\]|\Z)',workspace_lock)
version=re.search(r'^version = "([^"]+)"',block,re.M)[1]
checksum=re.search(r'^checksum = "([^"]+)"',block,re.M)[1]
identity={'source':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'driver':os.environ['GITHUB_SHA'],'complete':False,'libcVersion':version,'libcChecksum':checksum,'sourceHelperSha256':hashlib.sha256(source.encode()).hexdigest(),'compiler':subprocess.check_output(['rustc','+nightly','-Vv'],text=True),'observations':[],'scope':'The actual source helper and its short-record regression, isolated with the same pinned libc types. Interpreter qualification only; no performance samples or claim to interpret the whole repository.'}
def save():(root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
save()
expression='(&raw const (*entry).d_name).cast()';assert source.count(expression)==1
for side,text in [('negative',source.replace(expression,'(*entry).d_name.as_ptr()')),('candidate',source)]:
 project=root/side;(project/'src').mkdir(parents=True)
 (project/'Cargo.toml').write_text('[package]\nname = "vize-dirent-boundary"\nversion = "0.0.0"\nedition = "2024"\n[dependencies]\nlibc = "='+version+'"\n')
 (project/'src/lib.rs').write_text('#![allow(dead_code)]\nmod entry;\n')
 (project/'src/entry.rs').write_text(text);(root/(side+'-entry.rs')).write_text(text)
 subprocess.run(['cargo','+nightly','generate-lockfile','--manifest-path',str(project/'Cargo.toml')],cwd=project,check=True)
 lock=(project/'Cargo.lock').read_text();assert 'checksum = "'+checksum+'"'in lock;(root/(side+'.lock')).write_text(lock)
subprocess.run(['cargo','+nightly','miri','setup'],cwd=root/'candidate',check=True)
for side in ['negative','candidate']:
 for mode,flags in [('stacked',''),('tree','-Zmiri-tree-borrows')]:
  project=root/side;env=dict(os.environ,MIRIFLAGS=flags,CARGO_TARGET_DIR=str(project/'target'))
  argv=['cargo','+nightly','miri','test','--locked','--manifest-path',str(project/'Cargo.toml'),'--lib','--','--nocapture']
  result=subprocess.run(argv,cwd=project,env=env,capture_output=True,timeout=300)
  label=side+'-'+mode;(root/(label+'.stdout')).write_bytes(result.stdout);(root/(label+'.stderr')).write_bytes(result.stderr)
  identity['observations'].append({'side':side,'mode':mode,'flags':flags,'argv':argv,'returncode':result.returncode,'stdoutSha256':hashlib.sha256(result.stdout).hexdigest(),'stderrSha256':hashlib.sha256(result.stderr).hexdigest()});save()
identity['complete']=True;save()
for row in identity['observations']:
 label=row['side']+'-'+row['mode'];out=(root/(label+'.stdout')).read_text();err=(root/(label+'.stderr')).read_text()
 assert 'a_short_directory_record_does_not_borrow_the_declared_array'in out+err
 if row['side']=='negative':assert row['returncode']!=0 and 'Undefined Behavior'in err,(row,err)
 else:assert row['returncode']==0 and '1 passed; 0 failed'in out and 'Undefined Behavior'not in err,(row,out,err)
print(json.dumps({'complete':True,'observations':identity['observations']}))
