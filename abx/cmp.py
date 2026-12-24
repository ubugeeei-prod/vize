import sys,os,subprocess,json,hashlib,shutil,time,re,glob; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import gen
W,X,TSC=[os.path.realpath(a) for a in sys.argv[1:]]; H=os.path.join(X,'home'); EXE='.exe' if os.name=='nt' else ''; LINUX=sys.platform=='linux'; ONLY=os.environ.get('ONLY','')
ENV=dict(os.environ,CORSA_PATH=TSC,HOME=H,XDG_CACHE_HOME=H,LOCALAPPDATA=H,USERPROFILE=H,TEMP=H,TMP=H); VUE=os.path.realpath(W+'/node_modules/vue') if os.path.exists(W+'/node_modules/vue') else os.path.realpath(W+'/tests/node_modules/vue')
def clear(d): shutil.rmtree(H,True); shutil.rmtree(d+'/node_modules/.vize',True); os.makedirs(H,exist_ok=True)
def run(v,d,args,keep=False,pre=(),n=None):
    if not keep: clear(d)
    e=dict(ENV,RAYON_NUM_THREADS=n) if n else ENV; t=time.time()
    try: p=subprocess.run([*pre,os.path.join(X,f'bin-{v}{EXE}'),'check',*args,'--format','json'],cwd=d,env=e,capture_output=True,text=True,encoding='utf-8',timeout=600)
    except subprocess.TimeoutExpired: return None,600
    return p,time.time()-t
def is_link(p): return os.path.islink(p) or (os.name=='nt' and os.path.isjunction(p))
def walk(top):
    for r,ds,fs in os.walk(top):
        ds[:]=[x for x in ds if not is_link(f'{r}/{x}')]
        for f in fs: yield f'{r}/{f}'
def authored(d): return {p[len(d):]:hashlib.sha256(open(p,'rb').read()).hexdigest() for p in walk(d+'/packages') if not is_link(p)}
def generated(d): return sum(1 for top in (H,d+'/node_modules/.vize') for _ in walk(top))
def summary(p):
    try: j=json.loads(p.stdout); return f"files {j['fileCount']} errors {j['errorCount']}"
    except Exception: return repr((p.returncode,p.stdout[-200:],p.stderr[-400:]))
def rows(p):
    try: return sorted((f['file'],x) for f in json.loads(p.stdout)['files'] for x in map(str,f['diagnostics']))
    except Exception: return [('unparsed',p.stdout[-200:])]
bad=0
def same(name,d,args,kept=True,profile=False):
    global bad
    before=authored(d) if kept else 0; p,t0=run('base',d,args); g0=generated(d); q,t1=run('head',d,args); g1=generated(d)
    if p is None or q is None: bad+=q is None and p is not None; print(name,'timed out: base',p is None,'head',q is None,flush=True); return
    ok=(p.stdout,p.returncode)==(q.stdout,q.returncode); extra=''
    if name.startswith('versions'): # the base refuses this layout; these are the rows vue-tsc 3 reports for it
        got=[(f.replace('\\','/'),x[:19]) for f,x in rows(q)]; ok=got==[('packages/p3/node_modules/@w/p0/src/S4.vue','error:7:39 [TS2322]'[:19]),('packages/p3/src/S3.vue','error:9:66 [TS2322]'[:19])]; print('versions: base refused',p.stdout=='','head equals vue-tsc',ok)
        bad+=not ok; return
    if not ok:
        p2,_=run('base',d,args); ok='unstable' if p2 and p2.stdout!=p.stdout else False; a,b=rows(p),rows(q); extra+=f" base only {[x for x in a if x not in b][:3]} head only {[x for x in b if x not in a][:3]}"
    if kept: # one kept cache: copies become links, and links become copies again
        run('base',d,args); u,_=run('head',d,args,True); v,_=run('base',d,args,True); w,_=run('head',d,args,True)
        k=(u.stdout==q.stdout,v.stdout==p.stdout,w.stdout==q.stdout); extra+=f' kept cache {k}; authored unchanged {authored(d)==before}'; bad+=k!=(True,)*3 or authored(d)!=before
    bad+=ok is not True
    print(f"{name}: {summary(p)}; report same {ok}; generated files {g0} -> {g1}; cold s base {t0:.2f} head {t1:.2f}{extra}",flush=True)
    if profile:
        for v in('base','head'):
            clear(d); r=subprocess.run([os.path.join(X,f'bin-{v}{EXE}'),'check',*args,'--quiet','--profile'],cwd=d,env=ENV,capture_output=True,text=True,encoding='utf-8'); o=r.stdout+r.stderr; print('   ',v,re.findall(r'\(collect.*\)',o),[re.sub(r'\s+',' ',l).strip() for l in o.splitlines() if 'package_layout.' in l],flush=True)
A=['--no-config','--tsconfig','tsconfig.json']; P3=(5,10,20) if LINUX else (10,)
for kind in () if ONLY=='real' else ('ordinary','relative','subpath','barrel','dist','cycle','versions','errors','preserve'):
    for P in P3 if kind in('ordinary','relative','subpath','barrel','dist') else (5,):
        d=os.path.join(X,'w',f'{kind}{P}'); os.makedirs(d)
        if kind=='ordinary': gen.ordinary(d,P*30,VUE); os.makedirs(d+'/packages')
        elif kind in('relative','subpath','barrel'): gen.pnpm(d,P,30,VUE,kind)
        else: getattr(gen,kind)(d,P,30,VUE)
        same(f'{kind} {P*30} SFCs',d,A,profile=True)
EDITS={}
def edits(V):
    d=os.path.join(X,'w',f'edit-{V}'); os.makedirs(d); gen.pnpm(d,5,30,VUE,'barrel'); run(V,d,A); p1=d+'/packages/p1/src'
    def edit(n,f):
        f(); q,_=run(V,d,A,True); z,_=run(V,d,A); ok=q.stdout==z.stdout; EDITS.setdefault(n,[]).append((ok or V=='base',z.stdout.replace('edit-'+V,'edit')))
        print('edit',V,n,'same as fresh',ok,'fresh',summary(z),'kept',summary(q),'' if ok else rows(z)[:2],flush=True)
    def wr(p,s): open(p,'w',newline='\n').write(s)
    def sub(p,a,b): s=open(p).read(); assert a in s,(p,a); wr(p,s.replace(a,b))
    edit('add',lambda:(wr(p1+'/New.vue','<script setup lang="ts">defineProps<{ must: string }>()</script><template><i/></template>'),wr(p1+'/index.ts',open(p1+'/index.ts').read()+"export { default as New } from './New.vue';\n"),wr(d+'/packages/p2/src/Use.vue','<script setup lang="ts">import { New } from "@w/p1"</script><template><New /></template>')))
    edit('rename',lambda:(os.rename(p1+'/New.vue',p1+'/Newer.vue'),sub(p1+'/index.ts','./New.vue','./Newer.vue')))
    edit('delete',lambda:os.remove(p1+'/Newer.vue'))
    edit('restore through link',lambda:wr(d+'/packages/p2/node_modules/@w/p1/src/Newer.vue','<script setup lang="ts">defineProps<{ must: number }>()</script><template><i/></template>'))
    edit('exports',lambda:(wr(p1+'/public.ts',"export { default as New } from './S0.vue';\nexport { default as S0 } from './S0.vue';\n"),sub(d+'/packages/p1/package.json','./src/index.ts','./src/public.ts')))
    edit('new import',lambda:(gen.link('../../../p4',d+'/packages/p2/node_modules/@w/p4'),wr(d+'/packages/p2/src/Use2.vue','<script setup lang="ts">import { S3 } from "@w/p4"</script><template><S3 /></template>')))
if ONLY!='real': edits('base'); edits('head')
print('edits base equals head',{n:v[0]==v[1] for n,v in EDITS.items()}); bad+=sum(v[0]!=v[1] for v in EDITS.values())
if LINUX:
    for v in () if ONLY=='real' else ('base','head'):
        for k in('ordinary20','subpath10'):
            p,_=run(v,f'{X}/w/{k}',A,n='1',pre=('valgrind','--tool=callgrind',f'--callgrind-out-file={X}/cg/{k}.{v}')); print(k,v,'instructions',re.search(r'Collected : (\d+)',p.stderr)[1],flush=True)
    for r in ([] if ONLY=='gen' else sorted(glob.glob(X+'/real/'+os.environ.get('REAL','*')))):
        c=[]
        for q,ds,fs in os.walk(r):
            ds[:]=[x for x in ds if x not in('node_modules','.git','dist')]
            if 'tsconfig.json' in fs and 'package.json' in fs:
                n=sum(f.endswith('.vue') for a,b,g in os.walk(q) if 'node_modules' not in a for f in g)
                if n: c.append((n,q))
        for n,q in sorted(c,reverse=True)[:5]: same(f"{q[len(X)+6:]} ({n} .vue)",q,A,kept=False,profile=True)
print('BAD',bad); sys.exit(bool(bad))
