import json,os,sys
CFG={"compilerOptions":{"strict":True,"noEmit":True,"skipLibCheck":True,"target":"esnext","module":"esnext","moduleResolution":"bundler","lib":["esnext","dom"],"types":[],"jsx":"preserve"}}
def w(p,s): os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w').write(s)
def sfc(i,imps):
    n=[f'C{k}' for k in range(len(imps))]
    return '<script setup lang="ts">\n'+''.join(f"import {a} from '{b}';\n" if not b.startswith('{') else f"import {{ {b[1:].split('}')[0]} as {a} }} from '{b.split('}')[1]}';\n" for a,b in zip(n,imps))+f"import {{ total }} from './value{i%10}';\ndefineProps<{{ label: string; count?: number }}>();\nconst n: number = total;\n</script>\n<template><div>{{{{ label }}}} {{{{ n }}}}"+''.join(f'<{a} label="x" :count="1" />' for a in n)+'</div></template>\n'
def ordinary(r,N,VUE):
    w(r+'/tsconfig.json',json.dumps({**CFG,"include":["src"]})); w(r+'/package.json','{"private":true}')
    for i in range(N):
        d=i//30; w(f'{r}/src/d{d}/S{i}.vue',sfc(i,([f'./S{i-1}.vue'] if i%30 else [])+([f'../d{d-1}/S{i-30}.vue'] if d else [])))
        w(f'{r}/src/d{d}/value{i%10}.ts',f'export const total = {i} as number;\n')
    os.makedirs(r+'/node_modules',exist_ok=True); os.symlink(VUE,r+'/node_modules/vue')
# subpath: '@w/p1/S1.vue' (every package a chain); barrel: one import of '@w/p1' in a third of the files, packages use p0 and the previous one
def pnpm(r,P,N,VUE,kind):
    w(r+'/pnpm-workspace.yaml','packages: ["packages/*"]\n'); w(r+'/package.json','{"private":true}'); w(r+'/tsconfig.json',json.dumps({**CFG,"include":["packages/*/src"]}))
    os.makedirs(r+'/node_modules'); os.symlink(VUE,r+'/node_modules/vue')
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
        os.makedirs(b+'/node_modules/@w',exist_ok=True); os.symlink(VUE,b+'/node_modules/vue')
        if kind!='relative':
            for q in deps: os.symlink(f'../../../p{q}',f'{b}/node_modules/@w/p{q}')
def dist(r,P,N,VUE):
    pnpm(r,P,N,VUE,'barrel')
    for p in range(P):
        b=f'{r}/packages/p{p}'; w(b+'/package.json',json.dumps({"name":f"@w/p{p}","type":"module","exports":{".":{"types":"./dist/index.d.ts","default":"./dist/index.js"}}}))
        w(b+'/dist/index.d.ts',''.join(f"export {{ default as S{i} }} from './S{i}.vue';\n" for i in range(N)))
        for i in range(N): w(f'{b}/dist/S{i}.vue.d.ts',"import type { DefineComponent } from 'vue';\ndeclare const _default: DefineComponent<{ label: string; count?: number }>;\nexport default _default;\n")
