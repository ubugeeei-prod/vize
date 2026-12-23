import json,os,sys
V=sys.argv[1]; H=f'/home/runner/x/h-{V}'; R=sys.argv[2]; pat=sys.argv[3]
for f in json.load(open(H+'/out.json'))['files']:
    for x in f['diagnostics']:
        if pat in str(x): print(f['file'],x[:1200])
for r,ds,fs in os.walk(H):
    for x in ds+fs:
        p=f'{r}/{x}'
        if os.path.islink(p):
            t=os.path.realpath(p)
            if t.startswith(H): print('LINK',p[p.index('/projects/')+18:][56:],'->',t[t.index('/projects/')+18:][56:])
    if 'package.json' in fs and '/projects/' in r:
        q=r[r.index('/projects/')+10+64:]
        n=sum(len(c) for a,b,c in os.walk(r))
        print('PKG',q or '/',n)
