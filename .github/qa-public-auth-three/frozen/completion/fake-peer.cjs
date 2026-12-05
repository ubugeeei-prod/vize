// Node-only transport fixture. Never loads Vize or a native SDK.
const role=process.argv[2];let buffer=Buffer.alloc(0);
const frame=message=>{const body=Buffer.from(JSON.stringify(message));return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`),body])};
const send=message=>process.stdout.write(frame(message));
process.stdin.on('data',bytes=>{
  buffer=Buffer.concat([buffer,bytes]);
  for(;;){const split=buffer.indexOf('\r\n\r\n');if(split<0)return;
    const length=Number(/Content-Length: (\d+)/.exec(buffer.subarray(0,split).toString())[1]);
    if(buffer.length<split+4+length)return;
    const message=JSON.parse(buffer.subarray(split+4,split+4+length));buffer=buffer.subarray(split+4+length);
    if(message.method==='initialize'){
      if(role==='malformed'){process.stdout.write('Content-Length: 2\r\nContent-Length: 2\r\n\r\n{}');continue}
      if(role==='invalid-utf8'){const bytes=Buffer.from([0xc0,0xaf]);process.stdout.write(Buffer.concat([Buffer.from('Content-Length: 2\r\n\r\n'),bytes]));continue}
      send({jsonrpc:'2.0',id:message.id,result:{text:'雪🧭'}});
    }else if(message.method==='shutdown')send({jsonrpc:'2.0',id:message.id,result:null});
    else if(message.method==='exit'){
      if(role==='stuck'){setInterval(()=>{},1000);continue}
      if(role==='truncated-header')process.stdout.write('Content-Len');
      if(role==='truncated-body')process.stdout.write('Content-Length: 8\r\n\r\n{"a":');
      process.stdout.write('',()=>process.exit(0));
    }
  }
});
process.stdin.on('end',()=>{if(role!=='stuck')process.exit(0)});
