import {createRequire} from "node:module";
const {compileJsx}=createRequire(process.env.PUB??"/private/tmp/claude-501/s/247309715864/scratchpad/jsx/pub/x.js")("@vizejs/native");
const [mode,...s]=process.argv.slice(2);
for(const src of s){const o={vapor:{jsxMode:"vapor"},vdom:{},babel:{jsxCompat:"babel"},ssr:{ssr:true},ssrv:{ssr:true,jsxMode:"vapor"}}[mode];const r=compileJsx(src,{filename:"a.jsx",...o});console.log("// "+src);if(r.errors.length)console.log("ERR",r.errors);console.log(r.code)}
