import json,os,subprocess,shutil,re,time,sys
T=os.path.realpath('/home/runner/_work/vize/vize/node_modules/@typescript/typescript-linux-x64/lib/tsc'); d='/home/runner/x/real/element-plus'
out={}
for v in ('base','head'):
    H=f'/home/runner/x/h-{v}'; shutil.rmtree(H,True); os.makedirs(H); t=time.time()
    p=subprocess.run([f'/home/runner/x/bin-{v}','check','--no-config','--tsconfig','tsconfig.json','--format','json'],cwd=d,env=dict(os.environ,HOME=H,XDG_CACHE_HOME=H,CORSA_PATH=T),capture_output=True,text=True)
    open(H+'/out.json','w').write(p.stdout); out[v]=sorted((f['file'],str(x)) for f in json.loads(p.stdout)['files'] for x in f['diagnostics']); print(v,round(time.time()-t,1),len(out[v]),flush=True)
b,h=out['base'],out['head']
print('raw gone',len([x for x in b if x not in h]),'raw new',len([x for x in h if x not in b]))
N=lambda x:(x[0],re.sub(r'/home/runner/x/real/element-plus/packages/(?:[\w./-]*?node_modules/)?@element-plus/','PKG/',x[1]).replace('/home/runner/x/real/element-plus/packages/','PKG/'))
nb,nh=sorted(set(map(N,b))),sorted(set(map(N,h))); print('normalized',len(nb),len(nh))
g=[x for x in nb if x not in nh]; n=[x for x in nh if x not in nb]; print('gone',len(g)); [print('  -',x[0],x[1][:500]) for x in g[:12]]; print('new',len(n)); [print('  +',x[0],x[1][:500]) for x in n[:12]]
