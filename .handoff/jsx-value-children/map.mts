import {createRequire} from "node:module";
const W="/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/";
const {Vue,linkedFunction,transformVueJsxVapor,window}=await import(W+"runtime.ts");
const rq=createRequire(W+"x.js");
const babel=rq("@babel/core").transformSync, plug=rq("@vue/babel-plugin-jsx");
const {compileJsx}=createRequire(process.env.PUB??"/private/tmp/claude-501/s/247309715864/scratchpad/jsx/pub/x.js")("@vizejs/native");
const SR=createRequire(W+"x.js").resolve("vue");
const cases:Record<string,string>={
 issue:"items.map((item) => { const label = item.name.toUpperCase(); return <li>{label}</li>; })",
 stmt:"items.map((item) => { read(item.name); return <li>{item.name}</li>; })",
 third:"items.map((item, i, all) => <li>{item.name}{i}{all.length}</li>)",
 thirdBlock:"items.map((item, i, all) => { return <li key={i}>{item.name}{i}{all === items ? 'same' : 'diff'}</li>; })",
 fn:"items.map(function (item) { const l = item.name + '!'; return <li key={l}>{l}</li>; })",
 branches:"items.map((item) => { if (item.name === 'a') return <li>first</li>; return <b>{item.name}</b>; })",
 nestedFn:"items.map((item) => { function up(s) { return s.toUpperCase(); } return <li>{up(item.name)}</li>; })",
 destruct:"items.map(({ name }, i) => { const label = name + i; return <li>{label}</li>; })",
 ternary:"items.map((item) => { const on = item.name === 'a'; return on ? <li>on</li> : null; })",
 loop:"items.map((item) => { let s = ''; for (const c of [1,2]) s += item.name + c; return <li>{s}</li>; })",
 logical:"show && items.map((item) => { const l = item.name; return <li>{l}</li>; })",
 nested:"items.map((item) => { const l = item.name; return <li>{items.map((x) => { const m = l + x.name; return <i>{m}</i>; })}</li>; })",
 thisArg:"items.map(function (item) { return <li>{this.p}{item.name}</li>; }, { p: '>' })",
 async0:"items.map((item) => { const l = item.name; return <><li>{l}</li><li>2</li></>; })",
 exprparen:"items.map((item) => (read(item.name), <li>{item.name}</li>))",
 optional:"items?.map((item) => { const l = item.name; return <li>{l}</li>; })",
};
const strip=(s:string)=>s.replace(/<!--.*?-->/g,"");
async function run(code:string,vapor:boolean){
  const reads:string[]=[];const st=Vue.reactive({items:[{name:"a"},{name:"b"}],show:true}) as any;
  const warns:string[]=[];const out:string[]=[];
  const g=globalThis as any; Object.defineProperty(g,"items",{configurable:true,get:()=>st.items});
  Object.defineProperty(g,"show",{configurable:true,get:()=>st.show}); g.read=(x:any)=>{reads.push(x);return x;};
  let r:any; code=code.replace(/export default /,"");
  const e=(x:any)=>warns.push(String(x).split("\n")[0]);
  const host=window.document.createElement("div");
  try{
   r=linkedFunction(code,"App",st,[],{propPublications:0});
   const c=vapor?(typeof r==="object"?r:Vue.defineVaporComponent({setup:()=>r({})})):(typeof r==="object"?r:{setup:()=>()=>r({},[])});
   const app=vapor?Vue.createVaporApp(c as any):Vue.createApp(c as any);
   if(vapor)app.use(Vue.vaporInteropPlugin);
   app.config.warnHandler=e;app.config.errorHandler=e;
   app.mount(host as any);await Vue.nextTick();out.push(strip(host.innerHTML)+(reads.length?` reads=${reads.splice(0)}`:""));
   st.items=[{name:"c"},{name:"a"},{name:"d"}];await Vue.nextTick();out.push(strip(host.innerHTML)+(reads.length?` reads=${reads.splice(0)}`:""));
  }catch(x){e(x)}
  return JSON.stringify({out,warns});
}
for(const [id,ex] of Object.entries(cases)){
  const src=`const App = () => <ul>{${ex}}</ul>;`;
  const B=await run(babel(src,{configFile:false,babelrc:false,plugins:[[plug,{}]]}).code,false);
  let V="";try{V=await run(transformVueJsxVapor(src,"/a.jsx?vapor=true").code,true)}catch(x){V=String(x)}
  const res:any={};
  for(const [n,o] of Object.entries({vdom:{},vdomMap:{sourceMap:true},babelc:{jsxCompat:"babel"},vapor:{jsxMode:"vapor"}} as any)){
    const c=compileJsx(src,{filename:"a.jsx",...(o as any)});
    if(c.errors.length){res[n]="ERR "+c.errors.join("|");continue}
    res[n]=await run(c.code,n==="vapor");
    if(process.argv[2]===id)console.log(n,c.code);
  }
  console.log(`${id}  babel=${B}`);
  if(V!==B)console.log("   refvapor",V);
  for(const n in res)console.log("   ",n,res[n]===B?"OK":res[n]===V?"OK(refvapor)":"DIFF "+res[n]);
}
await window.happyDOM.close();
