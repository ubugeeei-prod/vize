# corpus.py <repo> <out>: copy lintable fixture files into a flat tree, mirroring paths
import os,shutil,sys
src,out=sys.argv[1:]; n=0; EXT=('.vue','.html','.jsx','.tsx','.tsrx')
for d,ds,fs in os.walk(src):
    ds[:]=[x for x in ds if x not in('node_modules','.git','target','dist')]
    for f in fs:
        if f.endswith(EXT):
            p=os.path.join(d,f)
            if os.path.islink(p) or not os.path.isfile(p): continue
            r=os.path.relpath(p,src).replace('node_modules','nm'); q=os.path.join(out,r.replace('/.','/_')); os.makedirs(os.path.dirname(q),exist_ok=True); shutil.copyfile(p,q); n+=1
print('files',n)
