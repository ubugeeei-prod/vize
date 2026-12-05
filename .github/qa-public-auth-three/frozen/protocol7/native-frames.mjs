// Text-free indexing of the pinned host's three-value MessagePack API envelope.
// Payload bytes remain opaque unless the caller explicitly reads a JSON request.
import assert from 'node:assert/strict';
export function decodeNativeFrames(bytes){
  let at=0;const frames=[];
  const take=n=>{assert(at+n<=bytes.length,'truncated native envelope');const b=bytes.subarray(at,at+n);at+=n;return b};
  const value=()=>{
    const tag=take(1)[0];
    if(tag<=0x7f)return tag;
    if(tag>=0x90&&tag<=0x9f)return Array.from({length:tag-0x90},value);
    if(tag>=0xa0&&tag<=0xbf)return take(tag-0xa0);
    if([0xc4,0xc5,0xc6].includes(tag)){
      const width={196:1,197:2,198:4}[tag];const raw=take(width);
      const count=width===1?raw[0]:width===2?raw.readUInt16BE():raw.readUInt32BE();return take(count);
    }
    throw Error('unsupported native envelope tag '+tag);
  };
  while(at<bytes.length){
    const start=at;
    try{
      const row=value();assert(Array.isArray(row)&&row.length===3);
      assert(Number.isInteger(row[0])&&Buffer.isBuffer(row[1])&&Buffer.isBuffer(row[2]));
      frames.push({kind:row[0],method:new TextDecoder('utf-8',{fatal:true}).decode(row[1]),payload:row[2]});
    }catch(error){return{frames,completeBytes:start,tailBytes:bytes.length-start,error:String(error)}}
  }
  return{frames,completeBytes:at,tailBytes:0,error:null};
}
