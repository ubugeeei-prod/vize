#!/usr/bin/env python3
from pathlib import Path
import sys,os,json,hashlib,shutil,subprocess,base64,resource
root=Path(os.environ['STACK_FRAME_PROBE_ROOT']);evidence=root/'evidence';args=sys.argv[1:]
if '--list' in args:
    with (evidence/'list-pass-through.jsonl').open('a') as output:output.write(json.dumps({'argv':args,'cwd':os.getcwd()})+'\n')
    os.execv(args[0],args)
name='l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack'
exact=('--exact' in args and name in args) or '--exact='+name in args
if not exact:
    (evidence/'unexpected-runner-invocation.json').write_text(json.dumps({'argv':args,'cwd':os.getcwd()},indent=2)+'\n')
    sys.exit(43)
with (evidence/'selected-child.invoked').open('x') as output:output.write('1\n')
out=evidence/'child';out.mkdir()
binary=Path(args[0]).resolve()
with binary.open('rb') as source:assert source.read(4)==b'\x7fELF','selected subject must be an ELF executable'
def digest(path):
    with Path(path).open('rb') as source:return hashlib.file_digest(source,'sha256').hexdigest()
keys={'RUST_TEST_THREADS','RUST_TEST_NOCAPTURE','RUST_BACKTRACE','RUST_LIB_BACKTRACE','RUST_MIN_STACK','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC_WRAPPER','RUSTUP_TOOLCHAIN','LLVM_PROFILE_FILE','LD_LIBRARY_PATH','OUT_DIR','CARGO_MANIFEST_DIR','CARGO_TARGET_DIR','CARGO_BUILD_BUILD_DIR','CARGO_INCREMENTAL','CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER','STACK_FRAME_PROBE_ROOT','CARGO_PKG_NAME','CARGO_PKG_VERSION','CORSA_PATH','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE','TSRS_PATH','TSRS_EXECUTABLE'}
env={k:v for k,v in os.environ.items() if k in keys or k.startswith(('CARGO_PROFILE_','CARGO_LLVM_COV','__CARGO_LLVM_COV','NEXTEST'))}
record={'actualNextestArgv':args,'argvBytesBase64':[base64.b64encode(os.fsencode(a)).decode() for a in args],'actualCwd':os.getcwd(),'environment':env,'rustMinStackPresent':'RUST_MIN_STACK'in os.environ,'rlimitStackBytesBeforeGdb':resource.getrlimit(resource.RLIMIT_STACK),'sourceHead':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'sourceStatus':subprocess.check_output(['git','status','--porcelain'],text=True).strip(),'binaryPath':str(binary),'binarySha256':digest(binary),'binaryBytes':binary.stat().st_size}
assert record['sourceHead']=='dd72238f11413e2a753d81783a6ba245fe46431a' and record['sourceStatus']==''
shutil.copy2(binary,root/'original-subject.bin')
(out/'actual-invocation.json').write_text(json.dumps(record,indent=2)+'\n')
command=['gdb','-q','-nx','-batch','-x',str(root/'gdb-frames.gdb'),'--args',*args]
(out/'gdb-argv.json').write_text(json.dumps(command,indent=2)+'\n')
with (out/'gdb-trace.log').open('w') as log:result=subprocess.run(command,stdout=log,stderr=subprocess.STDOUT)
observation_path=out/'gdb-observation.json'
observation=json.loads(observation_path.read_text()) if observation_path.exists() else {}
signals=[event.get('signal') for event in observation.get('stopEvents',[]) if event.get('signal') in ('SIGSEGV','SIGABRT')]
# Never translate GDB transport success into a Nextest PASS while the inferior is stopped.
wrapper_exit=42 if signals else 44
mapping={'gdbTransportExit':result.returncode,'inferiorSignals':signals,'wrapperExit':wrapper_exit,'mapping':'42=observed fatal signal stop; 44=no authoritative fatal frame captured. Both are diagnostic outcomes, never a test qualification.','subjectBytesUnchanged':record['binarySha256']==digest(binary),'observationOnly':True}
(out/'exit-mapping.json').write_text(json.dumps(mapping,indent=2)+'\n')
assert mapping['subjectBytesUnchanged']
print((out/'gdb-trace.log').read_text(),end='')
sys.exit(wrapper_exit)
