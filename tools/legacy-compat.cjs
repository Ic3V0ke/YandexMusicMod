"use strict";
// Compatibility-only delta for exact official legacy 1.x archives.
// No licensed content redistributed, no vendor logic altered, no installation.
// Run node scripts/release-203/legacy-compat.cjs <local legacy-qa directory> [version]
const fs=require("node:fs"),p=require("node:path"),assert=require("node:assert/strict"),vm=require("node:vm"),crypto=require("node:crypto");
const a=require("asar"),bp=require("@babel/parser"),tr=require("@babel/traverse").default;
const {buildDelta}=require("./asar-delta.cjs");
const root=p.resolve(__dirname,"../..");
const LEGACIES={
 "1.0.0":{sha:"c078adcd2de951083722ce805f8c3d548f2487a152ac0709362e6604df3f330a",size:132314020,app:"5.124.1",detector:"Xre",compare:"ZA",select:"Jre",parse:"eoe",fetch:"toe",klass:"roe",current:"XA",appGetter:"N2",vars:["f5","Zre","Kre","Qre","XA"]},
 "1.0.1":{sha:"6af9135c50acdcdb9d6f5f958bae4dfc6cf43ff71787f613193b71239fe35982",size:131240509,app:"5.124.1",mapValid:true},
 "1.0.2":{sha:"a73cdf98c47b896b7b27d43143e9159c3e52e6cdcd5043023a92eb34b6b89ecd",size:132316757,app:"5.124.1"},
 "1.0.3":{sha:"07988e4ad0bf1623a2360c86292473a0b63a4e81d3f10f3535e6f3eaccafa4ce",size:135317996,app:"5.130.1"}
};
const version=process.argv[3]||"1.0.3",cfg={detector:"Qre",compare:"WA",select:"Xre",parse:"Jre",fetch:"eoe",klass:"noe",current:"ZA",appGetter:"O2",vars:["c5","Yre","Zre","Kre","ZA"],...LEGACIES[version]};
assert(LEGACIES[version],"unknown official version");
const expected=cfg.sha;
const expectedNames=[cfg.compare,cfg.detector,cfg.select,cfg.parse,cfg.fetch];
const dir=p.resolve(process.argv[2]||"");
assert.equal(dir,p.join(root,".versions","5.130.1","dec28-ui-time-perf","legacy-qa"),"only approved QA staging");
const sub=p.join(dir,version);
const archive=p.join(version==="1.0.3"?dir:sub,"resources","app.asar"),target=p.join(sub,"candidate","app.asar");
const file="app/yandexMusicMod/renderer.js",mapName=file+".map";
const get=(b,f)=>a.extractFile(b,p.normalize(f));
const hash=x=>crypto.createHash("sha256").update(x).digest("hex");
assert.equal(fs.statSync(archive).size,cfg.size);
const orig=get(archive,file).toString("utf8"),mapping=JSON.parse(get(archive,mapName));
const mod=mapping.sourcesContent[mapping.sources.findIndex(x=>x.endsWith("/features/updates/github.ts"))];
const srcSnippet='export function isUpdateAvailable(tag: string, currentModVersion: string, currentAppVersion: string): boolean {\n  return /^v?\\d+\\.\\d+\\.\\d+-mod$/i.test(tag)\n    ? compareVersions(tag, currentAppVersion) > 0\n    : compareVersions(tag, currentModVersion) > 0;\n}';
assert(mod.includes(srcSnippet),"first-party source not the accepted original");
const ast=bp.parse(orig,{sourceType:"script"}),defs=new Map();let probeClass,scope;
tr(ast,{FunctionDeclaration(q){if(expectedNames.includes(q.node.id.name)){assert(!defs.has(q.node.id.name));defs.set(q.node.id.name,q.node);if(q.node.id.name===cfg.detector)scope=q.scope.parent;}},
 ClassDeclaration(q){if(q.node.id.name===cfg.klass){assert(!probeClass);probeClass=q.node;}}});
const code=n=>orig.slice(n.start,n.end);
assert(defs.size===5&&scope&&probeClass);
const current=scope.getBinding(cfg.current).path.node.init;
assert(current.type==="StringLiteral"&&current.value===version,"legacy current version");
const fn=defs.get(cfg.detector);
const norm=x=>x.replace(/\s/g,"");
assert.equal(norm(code(fn)),norm("function "+cfg.detector+'(e,t,n){return /^v?\\d+\\.\\d+\\.\\d+-mod$/i.test(e)?'+cfg.compare+'(e,n)>0:'+cfg.compare+'(e,t)>0;'+(cfg.mapValid?"":"")+"}").replace(";}",cfg.mapValid?"}":";}"));
assert.equal(scope.getBinding(cfg.detector).referencePaths.length,1,"unexpected extra callers");
const method=name=>{const n=probeClass.body.body.filter(x=>x.key?.name===name);assert.equal(n.length,1);return code(n[0]);};
assert(norm(method("checkNow")).includes(cfg.detector+"(n.tag,"+cfg.current+","+cfg.appGetter+"())")&&norm(method("checkNow")).includes("o&&this.autoEnabled&&"));
const insertion=fn.body.body[0].start;
const guard='if(typeof e==="string"&&t==="'+version+'"&&/^v?2\\.0\\.3$/i.test(e))return false;';
assert(!orig.includes(guard),"already guarded: refuse duplicate delta");
const patched=orig.slice(0,insertion)+guard+orig.slice(insertion);
new vm.Script(patched); // Parse whole container only; do not execute it.
const byteOffset=Buffer.byteLength(orig.slice(0,insertion));
const b64hash="a".repeat(64);
const releases=tag=>({tag_name:tag,name:tag,body:"Compatibility QA",draft:false,prerelease:false,
  html_url:"https://github.com/Ic3V0ke/YandexMusicMod/releases/tag/"+tag,
  assets:[{name:"YAVIBE-Setup-"+tag.replace(/^v/i,"")+".exe",browser_download_url:"https://github.com/Ic3V0ke/YandexMusicMod/releases/download/"+tag+"/YAVIBE-Setup-"+tag.replace(/^v/i,"")+".exe",size:123,digest:"sha256:"+b64hash}]});
function makeProbe(functionText, tag, auto, assetVersion=null){
 let downloads=0,installs=0,fetches=0; const release=releases(tag);
 if(assetVersion){release.assets[0].name="YAVIBE-Setup-"+assetVersion+".exe";release.assets[0].browser_download_url="https://github.com/Ic3V0ke/YandexMusicMod/releases/download/"+tag+"/"+release.assets[0].name;}
 const getVar=n=>code(scope.getBinding(n).path.node);
 for(const n of cfg.vars)assert(scope.getBinding(n),"updater constant "+n);
 const ctx=vm.createContext({
  AbortController,setTimeout:()=>1,clearTimeout:()=>{},Date,
  fetch:async url=>{assert.equal(url,"https://api.github.com/repos/Ic3V0ke/YandexMusicMod/releases/latest");fetches++;return {status:200,json:async()=>release};},
  window:{yandexMusicMod:{downloadUpdate:async spec=>{assert.equal(spec.sha256,b64hash);downloads++;return {ok:true,path:"synthetic://never-executed"};},installUpdate:async file=>{assert.equal(file,"synthetic://never-executed");installs++;return {ok:true};}}}
 },{codeGeneration:{strings:false,wasm:false}});
 // Execute only owned version compare, API parser, and exact read/check/downloading
 // methods. Their fetch/installer are synthetic stubs, never OS calls.
 const bundle='const '+cfg.vars.map(getVar).join(",")+';function '+cfg.appGetter+'(){return "'+cfg.app+'";}\n'+code(defs.get(cfg.compare))+"\n"+functionText+
 "\n"+[cfg.select,cfg.parse,cfg.fetch].map(n=>code(defs.get(n))).join("\n")+
 "\nclass Check{snapshot={status:'idle'};listeners=new Set;autoEnabled="+(auto?"true":"false")+";dismissedTag='';"+["checkNow","startUpdate","emit"].map(method).join("\n")+"}\nglobalThis.probe=new Check(); globalThis.c="+cfg.detector+";";
 new vm.Script(bundle).runInContext(ctx,{timeout:1000});
 return {probe:ctx.probe,compare:ctx.c,metrics:()=>({downloads,installs,fetches})};
}
async function run(){
 const oldText=code(fn),relative=insertion-fn.start,newText=oldText.slice(0,relative)+guard+oldText.slice(relative);
 assert(patched.includes(newText),"patched function not as tested");
 const old=makeProbe(oldText,"v2.0.3",true);await old.probe.checkNow();
 assert.deepEqual(old.metrics(),{downloads:1,installs:1,fetches:1},"legacy loop trigger not reproduced");
 const checks=[];
 for(const tag of ["v2.0.3","2.0.3","V2.0.3"]){
  const q=makeProbe(newText,tag,true);
  await q.probe.checkNow(false);await q.probe.checkNow(true);await q.probe.startUpdate();await q.probe.checkNow(false);
  assert.equal(q.probe.snapshot.status,"idle");
  assert.deepEqual(q.metrics(),{downloads:0,installs:0,fetches:3},"legacy guard did not suppress this release");
  checks.push({tag,auto:true,manualThenAuto:true,status:q.probe.snapshot.status,...q.metrics()});
 }
 for(const tag of ["2.0.4","v2.1.0","v3.0.0","v2.0.3.1"]){
  const q=makeProbe(newText,tag,true,tag.endsWith(".1")?"2.0.3":null);await q.probe.checkNow();
  assert.equal(q.probe.snapshot.status,"installing");assert.deepEqual(q.metrics(),{downloads:1,installs:1,fetches:1});
  checks.push({tag,auto:true,status:q.probe.snapshot.status,...q.metrics()});
  const m=makeProbe(newText,tag,false,tag.endsWith(".1")?"2.0.3":null);await m.probe.checkNow(true);
  assert.equal(m.probe.snapshot.status,"available");assert.equal(m.metrics().installs,0);
 }
 const ctl=makeProbe(newText,"v2.0.4",false);
 for(const tag of ["v1.0.3","v2.0.4","v2.0.3.2","v2.0.3-mod","v5.140.0-mod"])assert.equal(ctl.compare(tag,version,cfg.app),old.compare(tag,version,cfg.app));
 assert.equal(ctl.compare("v2.0.3","2.0.2.2",cfg.app),true,"other installed version affected");
 // Each archive write is strictly one authored guard literal.
 fs.mkdirSync(p.dirname(target),{recursive:true});
 const edits=new Map([[file,[{at:byteOffset,end:byteOffset,data:Buffer.from(guard)}]]]);
 let expectedMap=get(archive,mapName),sourceMap="Official renderer uses an already-displaced formatter output; unchanged stale map.";
 if(cfg.mapValid){
  const tm=require("@jridgewell/trace-mapping"),codec=require("@jridgewell/sourcemap-codec");
  const header="(function () {\n";assert(orig.startsWith(header));
  const pre=orig.slice(header.length,insertion),line=pre.split("\n").length-1,col=pre.length-pre.lastIndexOf("\n")-1;
  const decoded=tm.decodedMappings(new tm.TraceMap(mapping)),row=decoded[line];assert(row&&row.length);
  const oldTrace=new tm.TraceMap(mapping);assert(oldTrace&&tm.originalPositionFor(oldTrace,{line:line+1,column:col}).source.endsWith("/updates/github.ts"));
  for(const segment of row)if(segment[0]>=col)segment[0]+=guard.length;
  row.push([col]);row.sort((a,b)=>a[0]-b[0]||(a.length-b.length));
  const was=mapping.mappings,now=codec.encode(decoded),raw=expectedMap.toString("utf8"),pos=raw.indexOf('"'+was+'"');
  assert(pos>=0&&pos===raw.lastIndexOf('"'+was+'"'));
  let prefix=0,suffix=0;while(was[prefix]===now[prefix]&&prefix<Math.min(was.length,now.length))prefix++;
  while(suffix<Math.min(was.length-prefix,now.length-prefix)&&was[was.length-1-suffix]===now[now.length-1-suffix])suffix++;
  const at=Buffer.byteLength(raw.slice(0,pos+1+prefix)),end=Buffer.byteLength(raw.slice(0,pos+1+was.length-suffix)),data=Buffer.from(now.slice(prefix,now.length-suffix));
  edits.set(mapName,[{at,end,data}]);expectedMap=Buffer.concat([expectedMap.subarray(0,at),data,expectedMap.subarray(end)]);
  const trace=new tm.TraceMap(JSON.parse(expectedMap));
  assert.equal(tm.originalPositionFor(trace,{line:line+1,column:col}).source,null);
  const restored=tm.originalPositionFor(trace,{line:line+1,column:col+guard.length});
  // Previous segment mapping may be null precisely at return boundary; prove every
  // migrated segment in the affected line and all source strings remain unchanged.
  assert.equal(JSON.parse(expectedMap).sourcesContent.join("\n"),mapping.sourcesContent.join("\n"));
  assert.deepEqual(codec.decode(JSON.parse(expectedMap).mappings),decoded);
  sourceMap="Adjusted only numeric VLQ metadata for first-party guard in minified base ("+data.length+" literal bytes); all source content unmodified.";
 }
 const delta=buildDelta(archive,target,edits);
 assert.equal(delta.oldSha,expected);
 assert(get(target,file).equals(Buffer.from(patched)));
 assert(get(target,"package.json").equals(get(archive,"package.json")),"base version metadata changed");
 assert(get(target,mapName).equals(expectedMap),"source map differs");
 let unchanged=0;const ah=a.getRawHeader(archive).header,bh=a.getRawHeader(target).header;
 function visit(x,y,d=""){assert.deepEqual(Object.keys(x),Object.keys(y));for(const k of Object.keys(x)){const old=x[k],n=y[k],key=d+k;if(old.files){visit(old.files,n.files,key+"/");continue;}if(edits.has(key))continue;const oldCopy={...old},newCopy={...n};delete oldCopy.offset;delete newCopy.offset;assert.deepEqual(oldCopy,newCopy,key);unchanged++;}}
 visit(ah.files,bh.files);
 fs.writeFileSync(p.join(sub,"delta.json"),JSON.stringify(delta),{flag:"wx"});
 const report={baselineSha:delta.oldSha,candidateSha:delta.newSha,newSize:delta.newSize,
  changed:[...edits.keys()],unchanged,exactRelease:"2.0.3",legacyVersion:version+" unchanged",insertedBytes:Buffer.byteLength(guard),
  before:{status:old.probe.snapshot.status,...old.metrics()},checks,
  sourceMap,
  versionMetadata:"Official embedded version constant verified "+version+" and unchanged; package.json untouched."};
 fs.writeFileSync(p.join(sub,"report.json"),JSON.stringify(report,null,2),{flag:"wx"}); console.log(JSON.stringify(report));
}
run().catch(e=>{console.error(e);process.exitCode=1;});
