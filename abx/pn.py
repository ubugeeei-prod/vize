import sys,os,subprocess,time,shutil,resource,json,re; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import gen
VUE,X=sys.argv[1:]
def t(cmd,d,e):
    best=None
    for _ in range(3):
        r0=resource.getrusage(resource.RUSAGE_CHILDREN); a=time.time(); p=subprocess.run(cmd,cwd=d,capture_output=True,text=True,env=e); r=resource.getrusage(resource.RUSAGE_CHILDREN)
        v=(round(time.time()-a,2),round(r.ru_utime-r0.ru_utime+r.ru_stime-r0.ru_stime,2),p); best=v if best is None or v[0]<best[0] else best
    return best
def twin(d,o):
    shutil.copytree(d,o,symlinks=True)
    for r,_,fs in os.walk(o):
        if 'node_modules' in r: continue
        for f in fs:
            p=f'{r}/{f}'; s=open(p).read()
            if f.endswith('.vue'):
                os.remove(p); im=re.findall(r"^import .*$",s,re.M); cs=[c for c in re.findall(r'<(C\d+) ',s)]
                s="import { defineComponent, h } from 'vue';\n"+'\n'.join(im)+"\nconst n: number = total;\nexport default defineComponent({ props: { label: { type: String, required: true }, count: Number }, setup() { return () => h('div', ["+', '.join(f"h({c}, {{ label: 'x', count: 1 }})" for c in cs)+", String(n)]); } });\n"; s=s.replace('[, ','[')
                p=p[:-4]+'.ts'
            elif not f.endswith('.ts'): continue
            open(p,'w').write(re.sub(r"\.vue'","'",s) if 'packages' in o or 1 else s)
for kind in ('ordinary','relative','subpath','barrel'):
    for P in (5,10,20):
        d=f'{X}/{kind}{P}'; os.makedirs(d); gen.ordinary(d,P*30,VUE) if kind=='ordinary' else gen.pnpm(d,P,30,VUE,kind)
        if kind=='subpath':
            for q in range(P):
                pj=f'{d}/packages/p{q}/package.json'
        for v in ('0.388.0','0.820.0','0.930.0'):
            if v=='0.388.0' and P==20 and kind!='ordinary': continue
            n=f'{X}/v{v}/node_modules'; tsc=n+'/@typescript/typescript-linux-x64/lib/tsc'; e=dict(os.environ,CORSA_PATH=tsc)
            args=['--tsconfig','tsconfig.json'] if v!='0.388.0' or kind=='ordinary' else ['packages/**/*.vue']
            w,c,p=t([n+'/.bin/vize','check','--no-config',*args,'--format','json'],d,e)
            try: j=json.loads(p.stdout); s=f"files {j['fileCount']} errors {j['errorCount']}"
            except Exception: s=repr((p.returncode,p.stdout[-200:],p.stderr[-300:]))
            print(f'{kind:9} {P*30:4} SFCs vize {v} wall {w} cpu {c} {s}',flush=True)
        q=subprocess.run([n+'/.bin/vize','check','--no-config','--tsconfig','tsconfig.json','--quiet','--profile'],cwd=d,env=e,capture_output=True,text=True); print('   ',re.findall(r'\(collect.*\)',q.stdout+q.stderr))
        shutil.rmtree(d+'/node_modules/.vize',True); o=d+'-ts'; twin(d,o)
        for r,_,fs in os.walk(o):
            if r.endswith(tuple(f'/p{k}' for k in range(P))) and 'package.json' in fs and kind=='subpath':
                f=r+'/package.json'; z=json.load(open(f)); z['exports']['./*']='./src/*.ts'; open(f,'w').write(json.dumps(z))
        w,c,p=t([tsc,'-p','tsconfig.json','--extendedDiagnostics'],o,e); print(f'{kind:9} {P*30:4} plain tsc, TypeScript twin wall {w} cpu {c} exit {p.returncode}',p.stdout[:200] if p.returncode else '',flush=True)
