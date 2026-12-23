import subprocess,os,sys,json,re,time,tempfile,shutil,statistics as st
W,X,TSC=sys.argv[1:]
CFG={"compilerOptions":{"strict":True,"noEmit":True,"skipLibCheck":True,"target":"esnext","module":"esnext","moduleResolution":"bundler","lib":["esnext","dom"],"types":[],"jsx":"preserve"}}
def w(p,s): os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w').write(s)
VUE=os.path.realpath(W+'/node_modules/vue') if os.path.exists(W+'/node_modules/vue') else os.path.realpath(W+'/tests/node_modules/vue')
def sfc(i,imps): 
    n=[f'C{k}' for k in range(len(imps))]
    return '<script setup lang="ts">\n'+''.join(f"import {a} from '{b}';\n" for a,b in zip(n,imps))+f"import {{ total }} from './value{i%10}';\ndefineProps<{{ label: string; count?: number }}>();\nconst n: number = total;\n</script>\n<template><div>{{{{ label }}}} {{{{ n }}}}"+''.join(f'<{a} label="x" :count="1" />' for a in n)+'</div></template>\n'
def ordinary(r,N=600):
    w(r+'/tsconfig.json',json.dumps({**CFG,"include":["src"]})); w(r+'/package.json','{"private":true}')
    for i in range(N):
        d=i//30; w(f'{r}/src/d{d}/S{i}.vue',sfc(i,([f'./S{i-1}.vue'] if i%30 else [])+([f'../d{d-1}/S{i-30}.vue'] if d else [])))
        w(f'{r}/src/d{d}/value{i%10}.ts',f'export const total = {i} as number;\n')
    os.makedirs(r+'/node_modules',exist_ok=True); os.symlink(VUE,r+'/node_modules/vue')
def pnpm(r,P=20,N=30):
    w(r+'/pnpm-workspace.yaml','packages: ["packages/*"]\n'); w(r+'/package.json','{"private":true}'); w(r+'/tsconfig.json',json.dumps({**CFG,"include":["packages/*/src"]}))
    os.makedirs(r+'/node_modules'); os.symlink(VUE,r+'/node_modules/vue')
    for p in range(P):
        b=f'{r}/packages/p{p}'; w(b+'/package.json',json.dumps({"name":f"@w/p{p}","type":"module","exports":{".":"./src/index.ts","./*":"./src/*"}}))
        w(b+'/src/index.ts',''.join(f"export {{ default as S{i} }} from './S{i}.vue';\n" for i in range(N)))
        for k in range(10): w(f'{b}/src/value{k}.ts',f'export const total = {k} as number;\n')
        for i in range(N): w(f'{b}/src/S{i}.vue',sfc(i,([f'./S{i-1}.vue'] if i else [])+([f'@w/p{p-1}/S{i}.vue',f'@w/p{max(p-2,0)}/S{i}.vue'] if p else [])))
        os.makedirs(b+'/node_modules/@w',exist_ok=True); os.symlink(VUE,b+'/node_modules/vue')
        for q in {p-1,max(p-2,0)}:
            if p and q>=0: os.symlink(f'../../../p{q}',f'{b}/node_modules/@w/p{q}')
def run(v,d,pre=[],n=None):
    h=tempfile.mkdtemp(); e=dict(os.environ,CORSA_PATH=TSC,HOME=h,XDG_CACHE_HOME=h)
    if n: e['RAYON_NUM_THREADS']=n
    t=time.time(); p=subprocess.run([*pre,f'{X}/bin-{v}','check','--no-config','--tsconfig','tsconfig.json','--format','json'],cwd=d,env=e,capture_output=True,text=True); t=time.time()-t; shutil.rmtree(h,True); return p,t
for name,mk in(('ordinary',ordinary),('pnpm',lambda d:pnpm(d,8,30))):
    d=f'{X}/{name}'; mk(d)
    for v in('base','head'):
        p,_=run(v,d,['valgrind','--tool=callgrind',f'--callgrind-out-file={X}/out/{name}.{v}'],'1'); print(name,v,re.search(r'Collected : (\d+)',p.stderr)[1],flush=True)
        subprocess.run(['gzip',f'{X}/out/{name}.{v}'])
