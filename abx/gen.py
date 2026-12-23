import json,os,shutil,sys
def link(target,path):
    if os.name=='nt':
        import _winapi; _winapi.CreateJunction(os.path.normpath(target if os.path.isabs(target) else os.path.join(os.path.dirname(path),target)),os.path.normpath(path))
    else: os.symlink(target,path)
CFG={"compilerOptions":{"strict":True,"noEmit":True,"skipLibCheck":True,"target":"esnext","module":"esnext","moduleResolution":"bundler","lib":["esnext","dom"],"types":[],"jsx":"preserve"}}
def w(p,s): os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w',newline='\n').write(s)
def sfc(i,imps):
    n=[f'C{k}' for k in range(len(imps))]
    return '<script setup lang="ts">\n'+''.join(f"import {a} from '{b}';\n" if not b.startswith('{') else f"import {{ {b[1:].split('}')[0]} as {a} }} from '{b.split('}')[1]}';\n" for a,b in zip(n,imps))+f"import {{ total }} from './value{i%10}';\ndefineProps<{{ label: string; count?: number }}>();\nconst n: number = total;\n</script>\n<template><div>{{{{ label }}}} {{{{ n }}}}"+''.join(f'<{a} label="x" :count="1" />' for a in n)+'</div></template>\n'
def ordinary(r,N,VUE):
    w(r+'/tsconfig.json',json.dumps({**CFG,"include":["src"]})); w(r+'/package.json','{"private":true}')
    for i in range(N):
        d=i//30; w(f'{r}/src/d{d}/S{i}.vue',sfc(i,([f'./S{i-1}.vue'] if i%30 else [])+([f'../d{d-1}/S{i-30}.vue'] if d else [])))
        w(f'{r}/src/d{d}/value{i%10}.ts',f'export const total = {i} as number;\n')
    os.makedirs(r+'/node_modules',exist_ok=True); link(VUE,r+'/node_modules/vue')
# subpath: '@w/p1/S1.vue' (every package a chain); barrel: one import of '@w/p1' in a third of the files, packages use p0 and the previous one
def pnpm(r,P,N,VUE,kind):
    w(r+'/pnpm-workspace.yaml','packages: ["packages/*"]\n'); w(r+'/package.json','{"private":true}'); w(r+'/tsconfig.json',json.dumps({**CFG,"include":["packages/*/src"]}))
    os.makedirs(r+'/node_modules'); link(VUE,r+'/node_modules/vue')
    for p in range(P):
        b=f'{r}/packages/p{p}'; w(b+'/package.json',json.dumps({"name":f"@w/p{p}","type":"module","exports":{".":"./src/index.ts","./*":"./src/*"}}))
        w(b+'/src/index.ts',''.join(f"export {{ default as S{i} }} from './S{i}.vue';\n" for i in range(N)))
        for k in range(10): w(f'{b}/src/value{k}.ts',f'export const total = {k} as number;\n')
        deps=({p-1,max(p-2,0)} if kind=='subpath' else {p-1,0}) if p else set()
        for i in range(N):
            if kind=='subpath': x=[f'@w/p{p-1}/S{i}.vue',f'@w/p{max(p-2,0)}/S{i}.vue'] if p else []
            elif kind=='relative': x=[f'../../p{p-1}/src/S{i}.vue',f'../../p{max(p-2,0)}/src/S{i}.vue'] if p else []
            else: x=[f'{{S{i}}}@w/p{q}' for q in sorted(deps)] if i%3==0 else []
            w(f'{b}/src/S{i}.vue',sfc(i,([f'./S{i-1}.vue'] if i else [])+x))
        os.makedirs(b+'/node_modules/@w',exist_ok=True); link(VUE,b+'/node_modules/vue')
        if kind!='relative':
            for q in deps: link(f'../../../p{q}',f'{b}/node_modules/@w/p{q}')
def dist(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel')
    for p in range(P):
        b=f'{r}/packages/p{p}'; w(b+'/package.json',json.dumps({"name":f"@w/p{p}","type":"module","exports":{".":{"types":"./dist/index.d.ts","default":"./dist/index.js"}}}))
        w(b+'/dist/index.d.ts',''.join(f"export {{ default as S{i} }} from './S{i}.vue';\n" for i in range(N)))
        for i in range(N): w(f'{b}/dist/S{i}.vue.d.ts',"import type { DefineComponent } from 'vue';\ndeclare const _default: DefineComponent<{ label: string; count?: number }>;\nexport default _default;\n")

def cycle(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel')
    for p in range(P-1):
        b=f'{r}/packages/p{p}'; link(f'../../../p{p+1}',f'{b}/node_modules/@w/p{p+1}'); link(f'../../../p{p}',f'{b}/node_modules/@w/p{p}')
        w(b+'/src/Back.vue',f"<script setup lang=\"ts\">\nimport {{ S1 as Next }} from '@w/p{p+1}';\nimport {{ S2 as Self }} from '@w/p{p}';\n</script>\n<template><Next label=\"x\" /><Self :label=\"1\" /></template>\n")
def versions(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel'); t=f'{r}/packages/p3/node_modules/@w/p0'; (os.rmdir if os.name=='nt' else os.remove)(t)
    os.makedirs(t); shutil.copytree(f'{r}/packages/p0/src',t+'/src'); shutil.copy(f'{r}/packages/p0/package.json',t+'/package.json')
    s=open(t+'/src/S3.vue').read(); w(t+'/src/S3.vue',s.replace('label: string','label: number'))
def errors(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel'); b=f'{r}/packages/p0/src'
    w(b+'/secret.ts','export class Secret { private key = 1; read() { return this.key; } }\nexport const wrong: string = 1;\n')
    w(b+'/index.ts',open(b+'/index.ts').read()+"export { Secret } from './secret';\n")
    s=open(b+'/S1.vue').read(); w(b+'/S1.vue',s.replace('const n: number = total;','const n: number = total;\nconst bad: string = 5;'))
    for p in range(1,P):
        w(f'{r}/packages/p{p}/src/make.ts',"import { Secret } from '@w/p0';\nexport const make = () => new Secret();\nexport const take = (s: Secret) => s.read();\n")
        w(f'{r}/packages/p{p}/src/index.ts',open(f'{r}/packages/p{p}/src/index.ts').read()+"export { make, take } from './make';\n")
        if p>1: w(f'{r}/packages/p{p}/src/pass.ts',f"import {{ make }} from '@w/p{p-1}';\nimport {{ take }} from './make';\nexport const passed: number = take(make());\n")
def preserve(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel'); c=json.loads(open(r+'/tsconfig.json').read()); c['compilerOptions']['preserveSymlinks']=True; w(r+'/tsconfig.json',json.dumps(c))
