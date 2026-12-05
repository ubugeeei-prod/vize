import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {makePublicWire,savePublicWire} from './transport.mjs';

export const completionProfile='completion-14471-with-untitled-v2';
export const requiredAncestor='7ae29739fbfa6df998a3c8dca12ee86a8e90eec6';

// These profiles retain the original source tests' capabilities. Neither
// profile changes the client's URI or advertises a different resolve contract.
export async function runUntitledProfiles({binary,root,env,output,check,owned}) {
  const documentation='Produce the greeting shown in the welcome banner.';
  const script=`/** ${documentation} */\nfunction greetVisitor(name: string): string { return "Hello " + name; }\nconst greeting = greetVis`;
  const source=`<script setup lang="ts">\n${script}\n</script>`;
  const originalUri='untitled://workspace/Unsaved.vue';
  const workspaceUri=`untitled://workspace${new URL(pathToFileURL(path.join(root,'App.vue')).href).pathname}`;
  fs.writeFileSync(path.join(root,'completion-foreign.ts'),
    'export function __vizeForeignGlobal(name: string): string { return name; }');
  const summaries=[];
  for(const [profile,resolve] of [['regular',true],['legacy',false]]) {
    const destination=path.join(output,`untitled-${profile}`);
    fs.mkdirSync(destination,{recursive:true});
    const capabilities={textDocument:{completion:{completionItem:{
      documentationFormat:['markdown','plaintext'],
      ...(resolve?{resolveSupport:{properties:['documentation']}}:{}),
    }}}};
    const transport=makePublicWire(binary,['lsp'],root,env);
    const {wire,request,notify}=transport;
    const position=text=>{
      const prefix='greetVis';
      const offset=text.lastIndexOf(prefix)+prefix.length;
      assert(offset>=prefix.length);
      const before=text.slice(0,offset);
      return {line:before.split('\n').length-1,character:offset-before.lastIndexOf('\n')-1};
    };
    const inspect=async(text,uri,helpers)=>{
      notify('textDocument/didOpen',{textDocument:{uri,languageId:'vue',version:1,text}});
      try {
        const response=await request('textDocument/completion',{textDocument:{uri},position:position(text)});
        const items=Array.isArray(response)?response:response.items;
        const actual=items.filter(item=>/^\$\$|^__vize/.test(item.label))
          .map(item=>item.label).sort((a,b)=>a.localeCompare(b));
        assert.deepEqual(actual,helpers,'only nearest authored and external bindings survive');
        assert.deepEqual(items.filter(item=>owned.includes(item.label)&&!helpers.includes(item.label)),[]);
        const item=items.find(candidate=>candidate.label==='greetVisitor');
        assert(item?.data,'the non-file checker candidate retains resolve identity');
        const result=await request('completionItem/resolve',item);
        const doc=typeof result.documentation==='string'?result.documentation:result.documentation?.value;
        assert.equal(doc,`\`\`\`typescript\n${result.detail}\n\`\`\`\n\n${documentation}`);
        assert(String(result.detail).includes('greetVisitor(name: string): string'));
        assert.equal(String(result.detail).split('greetVisitor(name: string): string').length-1,1);
        assert.deepEqual({...result,documentation:item.documentation,detail:item.detail},
          {...item,documentation:item.documentation,detail:item.detail},
          'resolve only enriches detail/documentation');
      } finally {
        notify('textDocument/didClose',{textDocument:{uri}});
      }
    };
    let framing;
    try {
      const initialized=await request('initialize',{
        processId:process.pid,rootUri:pathToFileURL(root).href,capabilities,
        initializationOptions:{editor:true,typecheck:true},
        workspaceFolders:[{uri:pathToFileURL(root).href,name:`untitled-${profile}`}],
      });
      assert.equal(initialized.capabilities.completionProvider.resolveProvider,true);
      notify('initialized',{});
      await check(`${profile}: original non-file checker fallback`,()=>inspect(source,originalUri,[]));
      await check(`${profile}: untitled setup/plain authored shadow and foreign controls`,async()=>{
        for(const setup of [true,false])for(const [body,shadow] of [
          [script,false],
          [`const __vizeDirective = 1;\n${script}`,true],
          [`function nested() { const __vizeDirective = 1;\n${script}\n}`,true],
          [`function outside() { const __vizeDirective = 1; }\n${script}`,false],
        ]) {
          const text=`<script ${setup?'setup ':''}lang="ts">\nimport { __vizeForeignGlobal } from './completion-foreign';\n${body}\n</script>`;
          const helpers=shadow?['__vizeDirective','__vizeForeignGlobal']:['__vizeForeignGlobal'];
          await inspect(text,workspaceUri,helpers);
        }
      });
      await transport.finish();
    } finally {
      framing=await savePublicWire(wire,destination);
      const identity={profile,capabilities,originalUri,workspaceUri,framing,
        code:wire.exitStatus,signal:wire.signal,independentNativeWireCaptured:false};
      fs.writeFileSync(path.join(destination,'identity.json'),JSON.stringify(identity,null,2)+'\n');
      summaries.push(identity);
    }
    assert.equal(framing.cleanupError,null);assert.equal(framing.processError,null);
    assert.equal(framing.streams.client.complete,true);assert.equal(framing.streams.server.complete,true);
    assert.equal(wire.exitStatus,0);assert.equal(wire.signal,null);
  }
  return summaries;
}
