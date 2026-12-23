import sys,glob,re
def load(d):
    o={}
    for f in glob.glob(d+"/*/measured-budgets.toml"):
        k=re.split(r"-[0-9a-f]{40}",f.split("/")[-2])[0]
        for l in open(f):
            m=re.match(r"(\S+) = \{.*\binstructions = (\d+)",l)
            if m: o[k+":"+m[1]]=int(m[2])
    return o
h,b=load(sys.argv[1]),load(sys.argv[2])
print("rows head",len(h),"base",len(b),"unmatched",sorted(set(h)^set(b)))
print("above",[(k,b[k],h[k]) for k in h if k in b and h[k]>b[k]]); print("below",[(k,b[k],h[k]) for k in h if k in b and h[k]<b[k]])
