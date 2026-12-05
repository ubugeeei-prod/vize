from pathlib import Path
import subprocess, os, sys, json, hashlib, resource, platform
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def command(*args):
    return subprocess.check_output(args,text=True).strip()
keys={'RUST_MIN_STACK','RUSTUP_TOOLCHAIN','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC','RUSTDOCFLAGS','CARGO_BUILD_JOBS','CARGO_INCREMENTAL','CARGO_TARGET_DIR','LLVM_PROFILE_FILE','VIZE_NUXT_CONFIG_ITERATIONS','CORSA_PATH','VIZE_TSGO_PATH','VIZE_TSRS_PATH','CORSA_EXECUTABLE','TSGO_PATH','TSGO_EXECUTABLE','TSRS_PATH','TSRS_EXECUTABLE'}
env={k:v for k,v in os.environ.items() if k in keys or k.startswith('CARGO_PROFILE_') or k.startswith('NEXTEST')}
files=['Cargo.toml','Cargo.lock','rust-toolchain.toml','.cargo/config.toml','.config/nextest.toml','crates/vize_atelier_dom/tests/l4_recorded_links.rs','davinci/vize_l4/src/targets/dom/artifact/buf.rs','davinci/vize_l4/src/targets/dom/artifact/buf/links.rs','davinci/vize_l0/src/recursion.rs']
data={'head':command('git','rev-parse','HEAD'),'tree':command('git','rev-parse','HEAD^{tree}'),'status':command('git','status','--porcelain'),'rustc':command('rustc','-Vv'),'cargo':command('cargo','-Vv'),'llvmCov':command('cargo','llvm-cov','--version'),'nextest':command('cargo','nextest','--version'),'environment':env,'rustMinStackPresent':'RUST_MIN_STACK' in os.environ,'shellProcessRlimitStackBytesNotRustThreadSize':resource.getrlimit(resource.RLIMIT_STACK),'platform':platform.platform(),'files':{p:hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in files}}
config=Path.home()/'.cargo/config.toml'
if config.exists():
    import tomllib
    raw=config.read_bytes();parsed=tomllib.loads(raw.decode())
    data['homeCargoConfig']={'sha256':hashlib.sha256(raw).hexdigest(),'linuxTarget':parsed.get('target',{}).get('x86_64-unknown-linux-gnu',{})}
(out/'receipt.json').write_text(json.dumps(data,indent=2)+'\n')
