import {createRequire} from "node:module";
const W="/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/";
const {Vue,linkedFunction,window}=await import(W+"runtime.ts");
const rq=createRequire(W+"x.js");const babel=rq("@babel/core").transformSync, plug=rq("@vue/babel-plugin-jsx");
const {compileJsx}=createRequire(process.env.PUB??"/private/tmp/claude-501/s/247309715864/scratchpad/jsx/pub/x.js")("@vizejs/native");
const src="const App = () => <div {...state.value}/>;";
const codes:any={babel:babel(src,{configFile:false,babelrc:false,plugins:[[plug,{}]]}).code,vize:compileJsx(src,{filename:"a.jsx"}).code,vizeBabel:compileJsx(src,{filename:"a.jsx",jsxCompat:"babel"}).code};
const vals:any={zero:0,empty:"",nan:NaN,null:null,undef:undefined,false:false,true:true,one:1,str:"ab",array:[1,2],obj:{id:"x",class:["a"]},objfrozen:Object.freeze({id:"y"}),bigint:1n,symbol:Symbol("s"),fn:()=>1};
for(const [n,v] of Object.entries(vals)){const r:any={};
 for(const [k,code] of Object.entries(codes)){const w:string[]=[];const st=Vue.shallowReactive({value:v}) as any;const host=window.document.createElement("div");
  try{const f=linkedFunction(code as string,"App",st,[],{propPublications:0}) as any;const app=Vue.createApp({setup:()=>()=>f({},[])});app.config.warnHandler=(m:any)=>w.push(m);app.config.errorHandler=(e:any)=>w.push(String(e));app.mount(host as any);await Vue.nextTick();
   const a=host.innerHTML; st.value={title:"t"};await Vue.nextTick(); r[k]=[a,host.innerHTML,...w]}catch(e){r[k]=["uncaught",String(e)]}}
 console.log(n,JSON.stringify(r))}
await window.happyDOM.close();
