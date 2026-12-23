import sys,os,subprocess,json,hashlib,shutil,time,re,glob; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import gen
W,X,TSC=sys.argv[1:]; H=X+'/home'; ENV=dict(os.environ,CORSA_PATH=TSC,HOME=H,XDG_CACHE_HOME=H); VUE=os.path.realpath(W+'/node_modules/vue') if os.path.exists(W+'/node_modules/vue') else os.path.realpath(W+'/tests/node_modules/vue')
def run(v,d,args,keep=False,n=None,pre=()):
    if not keep: shutil.rmtree(H,True); shutil.rmtree(d+'/node_modules/.vize',True); os.makedirs(H,exist_ok=True)
    e=dict(ENV,RAYON_NUM_THREADS=n) if n else ENV; t=time.time()
    try: p=subprocess.run([*pre,f'{X}/bin-{v}','check',*args,'--format','json'],cwd=d,env=e,capture_output=True,text=True,timeout=600)
    except subprocess.TimeoutExpired: return None,600
    return p,time.time()-t
def tree():
    o={}
    for r,ds,fs in os.walk(H):
        for x in ds+fs:
            p=f'{r}/{x}'
            if os.path.islink(p): o[p[len(H):]]='-> '+os.readlink(p)
            elif x.endswith('.receipt.tsbuildinfo'): o[p[len(H):]]=json.dumps(json.load(open(p))['augmentations'],sort_keys=True) # its key names the vize build
            elif os.path.isfile(p): o[p[len(H):]]=hashlib.sha256(open(p,'rb').read()).hexdigest()
    return o
bad=0
def same(name,d,args):
    global bad
    p,t0=run('base',d,args)
    if p is None: print(name,'base timed out',flush=True); q,t=run('head',d,args); print('   head',round(t,1)); return
    a=tree(); p2,_=run('base',d,args); a2=tree() if p2 else a; q,t1=run('head',d,args)
    if q is None: bad+=1; print(name,'HEAD TIMED OUT, base',round(t0,1),flush=True); return
    b=tree(); noise={k for k in a.keys()|a2.keys() if a.get(k)!=a2.get(k)}
    diff=sorted(k for k in a.keys()|b.keys() if a.get(k)!=b.get(k) and k not in noise); rep=(p.stdout,p.returncode)==(q.stdout,q.returncode) or (p2 and p2.stdout!=p.stdout and 'unstable')
    try: j=json.loads(p.stdout); s=f"files {j['fileCount']} errors {j['errorCount']}"
    except Exception: s=repr((p.returncode,p.stdout[-150:],p.stderr[-250:]))
    if diff or rep is not True: bad+=1
    print(f"{name}: {s}; report same {rep}; generated {len(a)} files, unstable {len(noise)}, different {len(diff)} {diff[:4]}; cold s base {t0:.2f} head {t1:.2f}",flush=True)
A=['--no-config','--tsconfig','tsconfig.json']
for kind in ('ordinary','relative','subpath','barrel','dist'):
    for P in (5,10,20):
        d=f'{X}/w/{kind}{P}'; os.makedirs(d)
        if kind=='ordinary': gen.ordinary(d,P*30,VUE)
        elif kind=='dist': gen.dist(d,P,30,VUE)
        else: gen.pnpm(d,P,30,VUE,kind)
        same(f'{kind} {P*30} SFCs',d,A)
        for v in('base','head'): q=subprocess.run([f'{X}/bin-{v}','check',*A,'--quiet','--profile'],cwd=d,env=ENV,capture_output=True,text=True); print('   ',v,re.findall(r'\(collect.*\)',q.stdout+q.stderr),flush=True)
# edits with the cache kept must report what a fresh run reports
EDITS={}
def edits(V):
    d=f'{X}/w/edit-{V}'; os.makedirs(d); gen.pnpm(d,5,30,VUE,'barrel'); run(V,d,A); p1=d+'/packages/p1/src'
    def edit(n,f):
        f(); q,_=run(V,d,A,True); shutil.copytree(H,X+'/kept',symlinks=True,dirs_exist_ok=True); z,_=run(V,d,A); shutil.rmtree(H); shutil.move(X+'/kept',H); ok=q.stdout==z.stdout; EDITS.setdefault(n,[]).append((ok,z.stdout.replace('edit-'+V,'edit')))
        j=json.loads(z.stdout); print('edit',V,n,'same as fresh',ok,'errors fresh',j['errorCount'],'kept',json.loads(q.stdout)['errorCount'],[] if ok else [(f['file'][-40:],f['diagnostics']) for f in json.loads(z.stdout)['files'] if f['diagnostics']][:2],flush=True)
    def wr(p,s): open(p,'w').write(s)
    def sub(p,a,b): s=open(p).read(); assert a in s,(p,a); wr(p,s.replace(a,b))
    edit('add',lambda:(wr(p1+'/New.vue','<script setup lang="ts">defineProps<{ must: string }>()</script><template><i/></template>'),wr(p1+'/index.ts',open(p1+'/index.ts').read()+"export { default as New } from './New.vue';\n"),wr(d+'/packages/p2/src/Use.vue','<script setup lang="ts">import { New } from "@w/p1"</script><template><New /></template>')))
    edit('rename',lambda:(os.rename(p1+'/New.vue',p1+'/Newer.vue'),sub(p1+'/index.ts','./New.vue','./Newer.vue')))
    edit('delete',lambda:os.remove(p1+'/Newer.vue'))
    edit('restore through link',lambda:wr(d+'/packages/p2/node_modules/@w/p1/src/Newer.vue','<script setup lang="ts">defineProps<{ must: number }>()</script><template><i/></template>'))
    edit('exports',lambda:(wr(p1+'/public.ts',"export { default as New } from './S0.vue';\nexport { default as S0 } from './S0.vue';\n"),sub(d+'/packages/p1/package.json','./src/index.ts','./src/public.ts')))
    edit('new import',lambda:(os.symlink('../../../p4',d+'/packages/p2/node_modules/@w/p4'),wr(d+'/packages/p2/src/Use2.vue','<script setup lang="ts">import { S3 } from "@w/p4"</script><template><S3 /></template>')))
edits('base'); edits('head')
print('edits base equals head',{n:v[0]==v[1] for n,v in EDITS.items()}); bad+=sum(v[0]!=v[1] for v in EDITS.values())
for v in('base','head','base','head'):
    for k in('ordinary20','subpath10'):
        p,_=run(v,f'{X}/w/{k}',A,n='1',pre=('valgrind','--tool=callgrind',f'--callgrind-out-file={X}/cg/{k}.{v}')); print(k,v,'instructions',re.search(r'Collected : (\d+)',p.stderr)[1],flush=True)
for r in sorted(glob.glob(X+'/real/*')):
    c=[]
    for q,ds,fs in os.walk(r):
        ds[:]=[x for x in ds if x not in('node_modules','.git','dist')]
        if 'tsconfig.json' in fs and 'package.json' in fs:
            n=sum(f.endswith('.vue') for a,b,g in os.walk(q) if 'node_modules' not in a for f in g)
            if n: c.append((n,q))
    for n,q in sorted(c,reverse=True)[:5]: same(f"{q[len(X)+6:]} ({n} .vue)",q,A)
print('BAD',bad); sys.exit(bool(bad))
