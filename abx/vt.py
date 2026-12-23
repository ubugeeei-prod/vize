import subprocess,re,json,os,sys
d='/home/runner/x/real/element-plus'
print(json.load(open(d+'/tsconfig.json')).get('references'), [v for k,v in json.load(open(d+'/package.json'))['scripts'].items() if 'typecheck' in k])
E={}
for t in ('tsconfig.web.json','tsconfig.play.json','tsconfig.node.json','tsconfig.vite-config.json','tsconfig.vitest.json'):
    if not os.path.exists(d+'/'+t): continue
    p=subprocess.run(['npx','vue-tsc','-p',t,'--noEmit','--composite','false','--pretty','false'],cwd=d,capture_output=True,text=True)
    r=set()
    for l in p.stdout.splitlines():
        m=re.match(r'(\S+?)\((\d+),(\d+)\): error (TS\d+)',l)
        if m: r.add((m[1],int(m[2]),m[4]))
    print(t,p.returncode,len(r),p.stdout[:300] if not r else '',flush=True); E[t]=r
T=set().union(*E.values())
for v in ('base','head'):
    o=json.load(open(f'/home/runner/x/h-{v}/out.json')); r=set()
    for f in o['files']:
        for x in f['diagnostics']:
            m=re.match(r'error:(\d+):\d+ \[(TS\d+)\]',x)
            if m: r.add((f['file'],int(m[1]),m[2]))
    print(v,len(r),'in vue-tsc',len(r&T),'not in vue-tsc',len(r-T),'vue-tsc only',len(T-r))
