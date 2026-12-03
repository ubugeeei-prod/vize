/** Source-specific whole-packet and genuine owner/cache custody guards. */
import {array,equal,invariant,json,record,string,utf8} from "./evidence.ts";
import type {Lane} from "./evidence.ts";
import {SOURCE_WORLD_FIXTURES} from "./source-world-fixtures.ts";
export const sourceWorldRoot="/tmp/native-type-snapshot-reference";
export const expectedSourceWorldCounts={cases:8,moduleRows:538,declarationRows:577,lookupResults:64,foundLookups:34,propertyResults:32,propertyEntries:50,optionalProperties:15,completeProperties:31,eventResults:24,eventNames:33,completeEvents:16,limitMarkers:9} as const;
export const expectedNativeSourceCounts={rootPrograms:9,dependencyPrograms:522,allPrograms:531,cachedDependencies:521,limitMarkers:9} as const;
function fields(row:Record<string,unknown>,keys:readonly string[],where:string):void{equal(Object.keys(row).sort(),[...keys].sort(),where+" fields");}
function natural(value:unknown,where:string):number{invariant(typeof value==="number"&&Number.isSafeInteger(value)&&value>=0,where+" natural integer");return value;}
function bool(value:unknown,where:string):boolean{invariant(typeof value==="boolean",where+" boolean");return value;}
function strings(value:unknown,where:string):string[]{return array(value,where).map(value=>string(value,where));}
function rows(value:unknown,where:string):Record<string,unknown>[]{const result=array(value,where).map(value=>record(value,where));const names=result.map(row=>string(row.name,where+" name"));equal(names,[...new Set(names)].sort(),where+" complete sorted unique names");for(const row of result){fields(row,["name","fullRow"],where);string(row.fullRow,where+" whole row");}return result;}
export function validateSourceWorlds(value:unknown){
 const packets=array(value,"actual source-world packets");equal(packets.length,8,"all eight source worlds");
 const counts={cases:packets.length,moduleRows:0,declarationRows:0,lookupResults:0,foundLookups:0,propertyResults:0,propertyEntries:0,optionalProperties:0,completeProperties:0,eventResults:0,eventNames:0,completeEvents:0,limitMarkers:0};
 for(const [index,value] of packets.entries()){
  const fixture=SOURCE_WORLD_FIXTURES[index];invariant(fixture!==undefined,"source fixture missing");const packet=record(value,"whole source-world packet");fields(packet,["name","rootSource","rootModule","modules","lookups","properties","events"],"whole source packet");
  const root=`${sourceWorldRoot}/${fixture.name}/Root.vue`;equal([packet.name,packet.rootSource,packet.rootModule],[fixture.name,fixture.root,root],"actual source world/root snapshot identity");
  const modules=array(packet.modules,"all source modules").map(value=>record(value,"whole source module"));equal(modules.length,fixture.expectedModules,"actual source module count");
  const expected=[root,...fixture.files.map(file=>`${sourceWorldRoot}/${fixture.name}/${file.path}`)].sort();equal(modules.map(row=>row.identity),expected,"all actual canonical module keys, including cap markers");
  let markers=0;
  for(const module of modules){
   fields(module,["identity","complete","declarations","unsupportedDeclarations","unsupportedContracts","imports","exports","starExports","directImports"],"complete module");
   const declarations=rows(module.declarations,"declarations");counts.declarationRows+=declarations.length;
   for(const key of ["unsupportedContracts","imports","exports","directImports"])rows(module[key],key);
   const unsupported=strings(module.unsupportedDeclarations,"unsupported names");equal(unsupported,[...new Set(unsupported)].sort(),"all unsupported declarations");string(module.starExports,"whole ordered star exports");
   if(!bool(module.complete,"actual module completion")){markers++;equal([declarations,module.unsupportedDeclarations,module.unsupportedContracts,module.imports,module.exports,module.starExports,module.directImports],[[],[],[],[],[],"[]",[]],"cap marker must retain entire default module");}
   if(module.identity===root){const names=declarations.map(row=>row.name);for(const name of ["RootProps","RootEvents","Local","Generic","UnionProps","LocalEvents","PartialEvents"])invariant(names.includes(name),"actual authored root declaration missing");}
  }
  equal(markers,fixture.expectedLimitMarkers,"actual queued marker count");counts.limitMarkers+=markers;counts.moduleRows+=modules.length;
  const lookups=array(packet.lookups,"complete ordered source lookups").map(value=>record(value,"source lookup"));equal(lookups.map(row=>row.name),fixture.lookups,"frozen lookup requests");
  for(const lookup of lookups){fields(lookup,["name","fullLookup","fullDeclaration","unknownContract"],"whole lookup");const full=string(lookup.fullLookup,"full source lookup");invariant(/^(?:Found|Unknown)\(/u.test(full),"typed complete lookup missing");if(full.startsWith("Found(")){counts.foundLookups++;string(lookup.fullDeclaration,"full actual declaration");}else equal(lookup.fullDeclaration,null,"unknown lookup cannot have a declaration");if(lookup.unknownContract!==null)strings(lookup.unknownContract,"all unsupported parts");}
  counts.lookupResults+=lookups.length;
  const properties=array(packet.properties,"complete source property requests").map(value=>record(value,"property request"));equal(properties.map(row=>row.name),fixture.properties,"ordered property requests");
  for(const row of properties){fields(row,["name","fullResult","result"],"whole property result");string(row.fullResult,"entire Debug property result");const result=record(row.result,"structured property result");fields(result,["properties","complete"],"property result");if(bool(result.complete,"actual property completion"))counts.completeProperties++;for(const value of array(result.properties,"all ordered properties")){const property=record(value,"property");fields(property,["name","propType","optional","module"],"full property");string(property.name,"property name");if(property.propType!==null)string(property.propType,"whole property type");if(bool(property.optional,"actual optionality"))counts.optionalProperties++;invariant(expected.includes(string(property.module,"actual lexical property module")),"property has foreign scope");counts.propertyEntries++;}}
  counts.propertyResults+=properties.length;
  const events=array(packet.events,"source event requests").map(value=>record(value,"event request"));equal(events.map(row=>row.name),fixture.events,"ordered event requests");
  for(const row of events){fields(row,["name","fullResult","result"],"whole event result");string(row.fullResult,"entire Debug event result");const result=record(row.result,"structured event result");fields(result,["events","complete"],"event result");if(bool(result.complete,"actual event completion"))counts.completeEvents++;counts.eventNames+=strings(result.events,"all ordered events").length;}
  counts.eventResults+=events.length;
 }
 equal(counts,expectedSourceWorldCounts,"all actual positive original source-world counts");return counts;
}
function range(value:unknown,source:string,text:unknown):void{const span=array(value,"whole original range");equal(span.length,2,"both original endpoints");const start=natural(span[0],"original start"),end=natural(span[1],"original end"),bytes=Buffer.from(source);invariant(start<end&&end<=bytes.length,"original frame outside actual source");equal(utf8(bytes.subarray(start,end)),text,"exact original source bytes/frame");}
function program(row:Record<string,unknown>,source:string,standalone:boolean):void{
 range(row.span,source,row.source);string(row.requestedProfile,"actual requested profile");string(row.resolvedProfile,"actual resolved profile");invariant(string(row.fullProgram,"whole actual Program").startsWith("Program {"),"complete original Program debug absent");
 if(standalone){equal([row.fullDiagnostics,row.panicked],["[]",false],"actual original clean parse required");}else equal(row.diagnostics,[],"all original diagnostics must be retained and clean");
}
export function validateSourceCustody(value:unknown,lane:Lane,packetsValue:unknown){
 const report=record(value,"source custody");fields(report,["schema","cases"],"whole source custody");equal(report.schema,"vize.original-type-source-custody.v1","source custody schema");const cases=array(report.cases,"all custody cases"),packets=array(packetsValue,"all compared packets");equal(cases.length,8,"all real custody cases");
 const counts={rootPrograms:0,dependencyPrograms:0,allPrograms:0,cachedDependencies:0,limitMarkers:0};
 for(const [index,value] of cases.entries()){
  const fixture=SOURCE_WORLD_FIXTURES[index];invariant(fixture!==undefined,"source fixture missing");const row=record(value,"source custody case"),packet=record(packets[index],"matching compared packet");equal([row.name,row.actualRootSource],[fixture.name,fixture.root],"actual captured input source");const modules=array(packet.modules,"all actual module rows").map(value=>record(value,"module"));
  if(lane==="baseline"){
   fields(row,["name","kind","actualRootSource","actualOrdinarySource","actualSetupSource","selectedRootRoles","selectedSetupLanguage","cachedDependencies","limitMarkers","nativeAuthority"],"historical row-cache evidence");equal([row.kind,row.actualOrdinarySource,row.actualSetupSource,row.selectedRootRoles,row.selectedSetupLanguage,row.nativeAuthority],["historical-public-row-cache",fixture.ordinary.length===0?null:fixture.ordinary,fixture.setup,fixture.expectedRootPrograms,fixture.setupLanguage,false],"historical role metadata grants no native Program authority");const cached=array(row.cachedDependencies,"actual old row-cache witnesses").map(value=>record(value,"cached row"));equal(cached.length,fixture.expectedParsedDependencies,"actual old cached module count");const seen=new Set<string>();for(const item of cached){fields(item,["module","sameCachedRow"],"actual old row identity");const identity=string(item.module,"cached module");invariant(!seen.has(identity)&&modules.some(module=>module.identity===identity&&module.complete===true)&&identity!==packet.rootModule,"old cached row must be a unique real dependency");equal(item.sameCachedRow,true,"actual old shared row identity");seen.add(identity);}equal(row.limitMarkers,fixture.expectedLimitMarkers,"actual old incomplete marker count");counts.cachedDependencies+=cached.length;counts.limitMarkers+=natural(row.limitMarkers,"markers");continue;
  }
  fields(row,["name","kind","actualRootSource","sameActualRootOwner","sameActualSnapshot","sameActualSourceArc","rootPrograms","dependencies","failures","nativeFileAdmission","fileUnitCheckerAuthorityGranted"],"native actual-owner custody");equal([row.kind,row.sameActualRootOwner,row.sameActualSnapshot,row.sameActualSourceArc,row.fileUnitCheckerAuthorityGranted],["retained-original-native-type-world",true,true,true,false],"genuine native source/snapshot/owner join");bool(row.nativeFileAdmission,"independent actual File status");
  const roots=array(row.rootPrograms,"actual root Programs").map(value=>record(value,"root Program"));equal(roots.length,fixture.expectedRootPrograms,"all actual selected original Programs");const roles=fixture.ordinary.length===0?["Setup"]:["Ordinary","Setup"];equal(roots.map(root=>root.role),roles,"ordinary/setup source order");for(const original of roots){fields(original,["containerIndex","role","language","span","source","requestedProfile","resolvedProfile","fullProgram","diagnostics","sameActualOwner"],"whole root Program");natural(original.containerIndex,"actual container index");equal(original.sameActualOwner,true,"actual original Program owner");equal(original.source,original.role==="Ordinary"?fixture.ordinary:fixture.setup,"exact role body");equal(original.language,original.role==="Ordinary"||fixture.setupLanguage==="ts"?"Ts":"Js","actual selected language");program(original,fixture.root,false);}
  const dependencies=array(row.dependencies,"all actual cached dependency owners").map(value=>record(value,"dependency owner"));equal(dependencies.length,fixture.expectedParsedDependencies,"positive actual native dependency cache count");const seen=new Set<string>();
  for(const dependency of dependencies){fields(dependency,["module","kind","source","sameActualOwner","programs"],"whole dependency custody");const identity=string(dependency.module,"actual dependency module");invariant(!seen.has(identity)&&modules.some(module=>module.identity===identity&&module.complete===true)&&identity!==packet.rootModule,"unique real dependency owner required");seen.add(identity);const file=fixture.files.find(file=>identity===`${sourceWorldRoot}/${fixture.name}/${file.path}`);invariant(file!==undefined,"dependency belongs to another input");equal([dependency.source,dependency.sameActualOwner],[file.source,true],"captured actual dependency source and repeated owner");const programs=array(dependency.programs,"all actual dependency Programs").map(value=>record(value,"dependency Program"));const standalone=!file.path.endsWith(".vue");equal([dependency.kind,programs.length],[standalone?"original-program":"original-sfc-programs",standalone?1:2],"actual grammar owner family and role count");for(const original of programs){fields(original,standalone?["span","source","requestedProfile","resolvedProfile","fullProgram","fullDiagnostics","panicked"]:["containerIndex","role","span","source","requestedProfile","resolvedProfile","fullProgram","diagnostics"],"whole dependency Program");program(original,file.source,standalone);}if(!standalone)equal(programs.map(original=>original.role),["Ordinary","Setup"],"actual dependency source roles");counts.dependencyPrograms+=programs.length;
  }
  const failures=array(row.failures,"all typed source failures").map(value=>record(value,"typed module boundary"));equal(failures.length,fixture.expectedLimitMarkers,"actual queued limit markers");const markers=new Set<string>();for(const failure of failures){fields(failure,["module","reason"],"typed module failure");const identity=string(failure.module,"actual marker module");invariant(!markers.has(identity)&&modules.some(module=>module.identity===identity&&module.complete===false),"actual marker missing from compared whole table");equal(failure.reason,"ModuleLimit","only prospective queued limit markers allowed");markers.add(identity);}counts.rootPrograms+=roots.length;counts.cachedDependencies+=dependencies.length;counts.limitMarkers+=failures.length;
 }
 counts.allPrograms=counts.rootPrograms+counts.dependencyPrograms;
 if(lane==="candidate")equal(counts,expectedNativeSourceCounts,"all531 genuine original Program/cache/marker witnesses");else equal([counts.cachedDependencies,counts.limitMarkers],[521,9],"historical cache/marker positive witnesses");
 return counts;
}
export function sourceCheckpointFiles(lane:Lane):string[]{
 return SOURCE_WORLD_FIXTURES.flatMap(fixture=>[
  "00-input.json","01-captured-snapshot.json",lane==="baseline"?"02-root-descriptor.json":"02-native-root-syntax.json","03-full-module-rows.json","04-full-lookups.json",
  ...fixture.properties.flatMap((_,index)=>[`05-property-${index}.intent.json`,`05-property-${index}.json`]),
  ...fixture.events.flatMap((_,index)=>[`06-event-${index}.intent.json`,`06-event-${index}.json`]),
  "07-full-comparison-packet.json","08-actual-owner-custody.json",
 ].map(file=>`${fixture.name}/${file}`));
}
export function validateSourceCheckpoints(lane:Lane,reportValue:unknown,custodyValue:unknown,legacy:Buffer,raw:ReadonlyMap<string,Buffer>){
 const report=record(reportValue,"full main observation"),custody=record(custodyValue,"full source custody");
 equal(json(legacy),{schema:report.schema,observations:report.observations,cache:report.cache,typeWorld:report.typeWorld},"entire old48/cache/manual8 packet retained before new source requests");
 equal([...raw.keys()].sort(),sourceCheckpointFiles(lane).sort(),"every exact per-case raw stage, including query intents, must remain present");
 const packets=array(report.sourceWorld,"full compared source packets"),cases=array(custody.cases,"full owner witnesses");
 let bytes=0;
 for(const [index,fixture]of SOURCE_WORLD_FIXTURES.entries()){
  const packet=record(packets[index],"full source packet"),owner=record(cases[index],"actual source owner");
  function stage(name:string):unknown{const bytes=raw.get(`${fixture.name}/${name}`);invariant(bytes!==undefined,"raw stage absent");return json(bytes);}
  equal(stage("00-input.json"),fixture,"complete frozen authored source input");
  equal(stage("01-captured-snapshot.json"),{rootPath:packet.rootModule,capturedSource:fixture.root,sameActualSourceArc:true,diskSource:fixture.diskRoot},"actual snapshot captured before parsing, including stale disk control");
  if(lane==="baseline"){
   const descriptor=record(stage("02-root-descriptor.json"),"entire old descriptor");fields(descriptor,["fullDescriptor"],"entire old descriptor");invariant(string(descriptor.fullDescriptor,"entire descriptor result").startsWith("Ok(SfcDescriptor {"),"old original selected descriptor missing");
  }else{
   const syntax=record(stage("02-native-root-syntax.json"),"actual native root syntax");fields(syntax,["sameActualCapturedSource","rootSource","scripts","nativeFileAdmission"],"actual root syntax");equal([syntax.sameActualCapturedSource,syntax.rootSource,syntax.nativeFileAdmission],[true,fixture.root,owner.nativeFileAdmission],"actual root syntax retained before native world constructor");
   const scripts=array(syntax.scripts,"every actual retained script").map(value=>record(value,"root syntax script")),programs=array(owner.rootPrograms,"every selected original Program").map(value=>record(value,"selected Program"));equal(scripts.length,programs.length,"all actual root original syntax rows");
   for(const [position,script]of scripts.entries()){
    fields(script,["containerIndex","role","language","span","source","requestedProfile","fullProgram","diagnostics"],"whole raw original syntax");const original=programs[position];invariant(original!==undefined,"raw Program missing selected counterpart");for(const key of ["containerIndex","role","language","span","source","requestedProfile","fullProgram","diagnostics"]as const)equal(script[key],original[key],"native original Program persisted before world admission: "+key);
   }
  }
  equal(stage("03-full-module-rows.json"),{rootModule:packet.rootModule,modules:packet.modules},"complete actual module table persisted before cache warm/query checks");
  equal(stage("04-full-lookups.json"),packet.lookups,"complete ordered lexical lookup results");
  for(const [position,name]of fixture.properties.entries()){
   equal(stage(`05-property-${position}.intent.json`),{name,module:packet.rootModule},"prequery property intent");equal(stage(`05-property-${position}.json`),array(packet.properties,"full property results")[position],"entire actual property result persisted before next query");
  }
  for(const [position,name]of fixture.events.entries()){
   equal(stage(`06-event-${position}.intent.json`),{name,module:packet.rootModule},"prequery event intent");equal(stage(`06-event-${position}.json`),array(packet.events,"full event results")[position],"entire actual event result persisted before next query");
  }
  equal(stage("07-full-comparison-packet.json"),packet,"entire source comparison packet persisted before Node assertions");equal(stage("08-actual-owner-custody.json"),owner,"entire actual ownership/cache witness persisted before Node assertions");
 }
 for(const valueofRaw of raw.values())bytes+=valueofRaw.length;
 equal(raw.size,168,"all168 per-case checkpoints must exist");return{cases:8,files:raw.size,bytes,legacyBytes:legacy.length};
}
