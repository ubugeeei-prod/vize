import re,sys,collections
d=open(sys.argv[1],'rb').read()
c=collections.Counter(); seq=[]
i=0
# frame: 0x93, type(0xcc xx | fixint), bin8/bin16 method, bin payload
def n(i):
    b=d[i]
    if b==0xcc: return d[i+1],i+2
    if b<0x80: return b,i+1
    raise ValueError(hex(b)+' at %d'%i)
def bn(i):
    b=d[i]; k={0xc4:1,0xc5:2,0xc6:4}[b]
    l=int.from_bytes(d[i+1:i+1+k],'big'); return d[i+1+k:i+1+k+l],i+1+k+l
while i<len(d):
    assert d[i]==0x93,(hex(d[i]),i,d[i-20:i+20])
    t,i=n(i+1); m,i=bn(i); p,i=bn(i)
    c[(t,m.decode())]+=1; seq.append((t,m.decode(),p))
req=sum(v for (t,_),v in c.items() if t==1)
print('requests',req, 'all frames',sum(c.values()))
for k,v in c.most_common(int(sys.argv[2]) if len(sys.argv)>2 else 14): print('  ',v,*k)

if len(sys.argv)>3:
    for t,m,p in seq:
        if t==1: print('SEQ',m,''.join(chr(b) if 32<=b<127 else '.' for b in p)[:230])
