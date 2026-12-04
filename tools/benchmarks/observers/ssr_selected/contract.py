"""Protocol controls only. Synthetic ELF headers are never executed/product evidence."""
import ast,copy,hashlib,json,pathlib,subprocess,tempfile
SOURCE=pathlib.Path(__file__).with_name('capture.py')
module=ast.parse(SOURCE.read_text());names={'sha','git','identity','selected','executable_custody'}
functions=ast.Module(body=[n for n in module.body if isinstance(n,ast.FunctionDef)and n.name in names],type_ignores=[])
passes=[]
def refuses(label,call):
 try:call()
 except (AssertionError,FileNotFoundError):passes.append(label);return
 raise AssertionError('accepted forbidden state: '+label)
with tempfile.TemporaryDirectory(prefix='ssr-selected-protocol-') as folder:
 root=pathlib.Path(folder)/'repo';root.mkdir();out=pathlib.Path(folder)/'out';out.mkdir();target=pathlib.Path(folder)/'target';target.mkdir();target=target.resolve()
 def run(*args):return subprocess.check_output(['git','-C',str(root),*args])
 run('init','-q');run('config','user.name','Protocol Control');run('config','user.email','protocol@example.invalid')
 original=root/'original.snap';original.write_bytes(b'whole historical bytes\n');run('add','.');run('commit','-qm','base');base=run('rev-parse','HEAD').decode().strip()
 fixtures='fixtures/';(root/'fixtures').mkdir();marker=root/'fixtures/original-oracles.json';marker.write_text(json.dumps({'base':base,'oracles':[{'file':'original.snap','bytes':original.stat().st_size,'sha256':hashlib.sha256(original.read_bytes()).hexdigest()}]}))
 (root/'driver.txt').write_text('controlled driver');run('add','.');run('commit','-qm','observer');head=run('rev-parse','HEAD').decode().strip()
 manifest={'source':head,'commands':[]};ns={'hashlib':hashlib,'subprocess':subprocess,'pathlib':pathlib,'json':json,'os':__import__('os'),'ROOT':root,'OUT':out,'TARGET':target,'BASE':base,'FIXTURES':fixtures,'ALLOWED':{'driver.txt','fixtures/original-oracles.json'},'manifest':manifest,'save':lambda:None}
 exec(compile(functions,str(SOURCE),'exec'),ns);ns['identity']('positive');passes.append('real Git and physical source positive')
 run('update-index','--assume-unchanged','original.snap');data=original.read_bytes();original.write_bytes(b'changed historical bytes\n');assert not run('status','--porcelain');refuses('assume-unchanged physical mutation',lambda:ns['identity']('bad'));original.write_bytes(data)
 original.unlink();refuses('missing original source',lambda:ns['identity']('bad'));original.write_bytes(data)
 original.unlink();original.symlink_to(root/'driver.txt');refuses('symlink replacement',lambda:ns['identity']('bad'));original.unlink();original.write_bytes(data);run('update-index','--no-assume-unchanged','original.snap')
 elf=target/'probe';blob=bytearray(64);blob[:6]=b'\x7fELF\x02\x01';blob[18:20]=(62).to_bytes(2,'little');elf.write_bytes(blob)
 r={'reason':'compiler-artifact','package_id':'path+file://'+str(root/'crates/vize_atelier_ssr')+'#0.474.0','manifest_path':str(root/'crates/vize_atelier_ssr/Cargo.toml'),'target':{'name':'ssr_selected_probe','kind':['example'],'crate_types':['bin']},'executable':str(elf),'features':['default','legacy-differential'],'fresh':False,'profile':{'opt_level':'0','debuginfo':0,'debug_assertions':True,'overflow_checks':True,'test':False}}
 def payload(row):return (json.dumps(row)+'\n'+json.dumps({'reason':'build-finished','success':True})+'\n').encode()
 def select(row):return ns['selected']('probe',payload(row),'vize_atelier_ssr','ssr_selected_probe','example',['default','legacy-differential'],False)
 assert select(r)==str(elf);passes.append('complete synthetic Cargo receipt/header returns original Cargo path, no execution')
 ns['executable_custody']();passes.append('both original and retained image custody positive')
 initial=elf.read_bytes();elf.write_bytes(initial+b'changed');refuses('mutated original Cargo image',ns['executable_custody']);elf.write_bytes(initial)
 retained=out/'probe.elf';retained.chmod(0o644);retained.write_bytes(initial+b'changed');refuses('mutated evidence copy',ns['executable_custody']);retained.write_bytes(initial)
 retained.unlink();retained.symlink_to(elf);refuses('symlink evidence copy',ns['executable_custody']);retained.unlink();retained.write_bytes(initial)
 elf.unlink();elf.symlink_to(retained);refuses('symlink original Cargo image',ns['executable_custody']);elf.unlink();elf.write_bytes(initial)
 for label,key,bad in [('wrong package','package_id','wrong'),('wrong manifest','manifest_path','/wrong/Cargo.toml'),('unexpected features','features',['default']),('cached executable','fresh',True),('wrong profile','profile',{**r['profile'],'opt_level':'3'})]:
  changed=copy.deepcopy(r);changed[key]=bad;refuses(label,lambda:select(changed))
 changed=copy.deepcopy(r);changed['target']['kind']=['test'];refuses('wrong target kind',lambda:select(changed))
 changed=copy.deepcopy(r);changed['executable']=str(out/'probe.elf');refuses('foreign target path',lambda:select(changed))
 blob[18:20]=(183).to_bytes(2,'little');elf.write_bytes(blob);refuses('foreign ELF architecture',lambda:select(r))
 blob[18:20]=(62).to_bytes(2,'little');elf.write_bytes(blob)
 changed=payload(r).replace(b'"success": true',b'"success": false');refuses('failed Cargo build-finished',lambda:ns['selected']('probe',changed,'vize_atelier_ssr','ssr_selected_probe','example',['default','legacy-differential'],False))
print(json.dumps({'protocolControls':len(passes),'passed':passes,'productExecutions':0},indent=2))
