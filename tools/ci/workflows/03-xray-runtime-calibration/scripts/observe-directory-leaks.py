import hashlib,json,os,pathlib,subprocess
root=pathlib.Path(os.environ['RUNNER_TEMP'])/'directory-leak-comparison';root.mkdir();root=root.resolve()
base='b08b19cd69e641605cdd50fd4c781eb31b5b7bdf';head='421d171f97263416168f9e19a653eea0b6f0b0a3'
identity={'base':base,'head':head,'driver':os.environ['GITHUB_SHA'],'complete':False,'observations':[],'scope':'Reproduce the existing baseline leak and require every candidate suite to be leak-free; sanitizer findings remain enabled.'}
def save():(root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
env=dict(os.environ,RUSTC_BOOTSTRAP='1',RUSTFLAGS='-Zsanitizer=address -Cforce-frame-pointers=yes -Cdebuginfo=1',ASAN_OPTIONS='detect_leaks=1:halt_on_error=1:abort_on_error=1:malloc_context_size=64',ASAN_SYMBOLIZER_PATH='/usr/bin/llvm-symbolizer-18',RUST_MIN_STACK='16777216')
identity['compiler']=subprocess.check_output(['rustc','-Vv'],text=True);identity['rustflags']=env['RUSTFLAGS'];identity['symbolizer']=subprocess.check_output([env['ASAN_SYMBOLIZER_PATH'],'--version'],text=True);save()
for side,sha in [('base',base),('head',head)]:
 subprocess.run(['git','fetch','--no-tags','origin',sha],check=True);checkout=root/side;subprocess.run(['git','worktree','add','--detach',str(checkout),sha],check=True);os.symlink(pathlib.Path.cwd()/'node_modules',checkout/'node_modules',target_is_directory=True)
 build_env=dict(env,CARGO_TARGET_DIR=str(pathlib.Path.cwd()/'target'/('name-leak-'+side)))
 with (root/(side+'-build.jsonl')).open('wb') as out, (root/(side+'-build.stderr')).open('wb') as err:
  subprocess.run(['cargo','test','--locked','--profile','ci','--target','x86_64-unknown-linux-gnu','-p','vize_atelier_sfc','--lib','--no-run','--message-format=json'],cwd=checkout,env=build_env,stdout=out,stderr=err,check=True)
 rows=[json.loads(line) for line in (root/(side+'-build.jsonl')).read_text().splitlines() if line.startswith('{')]
 image,=[row['executable'] for row in rows if row.get('reason')=='compiler-artifact' and row.get('executable') and row['target']['name']=='vize_atelier_sfc'];digest=hashlib.sha256(pathlib.Path(image).read_bytes()).hexdigest()
 for label,filter in [('directory','script::context::source_snapshot::directory_index'),('context','script::context')]:
  result=subprocess.run([image,filter,'--test-threads=1'],cwd=checkout,env=env,capture_output=True,timeout=240)
  (root/f'{side}-{label}.stdout').write_bytes(result.stdout);(root/f'{side}-{label}.stderr').write_bytes(result.stderr)
  identity['observations'].append({'side':side,'source':sha,'suite':label,'argv':[image,filter,'--test-threads=1'],'returncode':result.returncode,'imageSha256':digest,'stdoutSha256':hashlib.sha256(result.stdout).hexdigest(),'stderrSha256':hashlib.sha256(result.stderr).hexdigest()});save()
identity['complete']=True;save()
for row in identity['observations']:
 stderr=(root/f"{row['side']}-{row['suite']}.stderr").read_text()
 if row['side']=='base' and row['suite']=='context':
  assert row['returncode'] != 0 and '2948 byte(s) leaked in 15 allocation(s)' in stderr, 'Baseline must reproduce the independently observed leak'
 else:
  assert row['returncode']==0 and 'ERROR: AddressSanitizer' not in stderr and 'LeakSanitizer' not in stderr, row

