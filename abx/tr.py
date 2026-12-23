import os,subprocess,glob,re,sys
H='/home/runner/x/h-'+sys.argv[1]; T=os.path.realpath('/home/runner/_work/vize/vize/node_modules/@typescript/typescript-linux-x64/lib/tsc')
for r,ds,fs in os.walk(H):
    if os.path.basename(os.path.dirname(r))=='projects':
        cf=[f for f in fs if f.startswith('tsconfig')]
        print('PROJECT',r[-8:],cf, os.path.exists(r+'/packages/components/color-picker/src/color-picker.vue.ts'))
        if not os.path.exists(r+'/packages/components/color-picker/src/color-picker.vue.ts'): continue
        p=subprocess.run([T,'-p',r+'/'+cf[0],'--noEmit','--explainFiles'],capture_output=True,text=True,cwd=r)
        L=p.stdout.splitlines()
        for i,l in enumerate(L):
            if re.search(r'color-picker-panel/src/utils/color\.',l) and not l.startswith(' '): print('\n'.join(x[-330:] for x in L[i:i+6]))
        ext=[l for l in L if '/x/real/' in l and not l.startswith(' ') and 'node_modules' not in l and 'h-head' not in l]
        print('authored files in program',len(ext),ext[:10])
        ds.clear()
