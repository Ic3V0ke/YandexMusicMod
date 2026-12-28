'use strict';
// Surgical changes in our own, previously installed renderer. Never ship an
// entire renderer, the base application, archived music, or source-map contents.
const fs=require('node:fs'), path=require('node:path'), ts=require('typescript'), esbuild=require('esbuild');
const bp=require('@babel/parser'), tr=require('@babel/traverse').default, gen=require('@babel/generator').default, tm=require('@jridgewell/trace-mapping');
const codec=require('@jridgewell/sourcemap-codec');
const ownFeatures=path.join(__dirname,'../../src/mod/features');
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const strip=s=>s.replace(/\r\n/g,'\n');
const startLines=text=>{const a=[0];for(let i=text.indexOf('\n');i!==-1;i=text.indexOf('\n',i+1))a.push(i+1);return a};
const lineCol=(starts,pos)=>{let l=0,r=starts.length;while(l+1<r){const m=(l+r)>>>1;if(starts[m]<=pos)l=m;else r=m;}return [l,pos-starts[l]]};
function chainAt(node,pos,chain=[]){if(!node||typeof node.type!=='string'||node.start>pos||node.end<=pos)return null;
 const s=[...chain,node];for(const key of Object.keys(node)){const a=node[key];if(!a||key==='loc'||key==='extra')continue;
  if(Array.isArray(a)){for(const x of a)if(x&&x.start<=pos&&x.end>pos){const q=chainAt(x,pos,s);if(q)return q;}}
  else if(a&&a.start<=pos&&a.end>pos){const q=chainAt(a,pos,s);if(q)return q;}}
 return s;}
function tsFind(text,name,type){const file=ts.createSourceFile('input.ts',text,ts.ScriptTarget.Latest,true);let found=[];
 const walk=n=>{if(n.name?.text===name&&type(n))found.push(n);ts.forEachChild(n,walk)};walk(file);
 if(found.length!==1)throw Error('Expected 1 source node '+name+', saw '+found.length);return {n:found[0],file};}
function jsFromTS(s){return ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,removeComments:true,useDefineForClassFields:true}}).outputText;}
function prints(ast){return gen(ast,{comments:false,compact:true,minified:true}).code;}
function applyText(s,edits){edits=[...edits].sort((a,b)=>a.start-b.start);let prev=0,v=[];for(const e of edits){if(e.start<prev||e.start<0||e.end<e.start||e.end>s.length)throw Error('Overlapping or invalid edits');v.push(s.slice(prev,e.start),e.text);prev=e.end;}v.push(s.slice(prev));return v.join('');}
function byteEdits(s,edits){const xs=[...edits].sort((a,b)=>a.start-b.start);let pos=0,byte=0;return xs.map(e=>{const start=byte+Buffer.byteLength(s.slice(pos,e.start)),end=start+Buffer.byteLength(s.slice(e.start,e.end));pos=e.end;byte=end;return {at:start,end,data:Buffer.from(e.text),kind:e.kind}});}
function adaptJS(js,rawMap,options={}) {
 const wrap=js.startsWith('(function () {\n')?'(function () {\n':js.startsWith('(function () {\r\n')?'(function () {\r\n':'';
 const orig=js.slice(wrap.length), lines=startLines(orig);const map=new tm.TraceMap(rawMap),decoded=tm.decodedMappings(map);const ast=bp.parse(js,{sourceType:'script',attachComment:false});
 const edits=[], seen=[], log=[], globalSafe=new Set(['Array','ArrayBuffer','AudioContext','BigInt','Boolean','Date','Error','Event','Float32Array','HTMLElement','Map','Math','MutationObserver','Number','Object','Promise','Reflect','ResizeObserver','Set','String','WeakMap','WeakSet','Infinity','NaN','undefined','cancelAnimationFrame','clearTimeout','console','document','globalThis','performance','queueMicrotask','requestAnimationFrame','setTimeout','window']);
 const push=(a,b,text,kind)=>{if(js.slice(a,b)===text)return;edits.push({start:a,end:b,text,kind});log.push({kind,oldLength:b-a,newLength:text.length});};
 const source=suffix=>{let ids=rawMap.sources.map((s,i)=>s.replaceAll('\\','/').endsWith('/features/'+suffix)?i:-1).filter(i=>i>=0);
  if(ids.length!==1)throw Error('Module '+suffix+' count '+ids.length);
  const i=ids[0],s=rawMap.sources[i],old=rawMap.sourcesContent[i],latest=fs.readFileSync(path.join(ownFeatures,suffix),'utf8');let vars=new Map(),origins=new Map();
  for(let l=0;l<decoded.length;l++)for(const z of decoded[l])if(z[1]===i&&z.length>=4){
   const origOffset=lines[l]+z[0]+wrap.length; const genName=js.slice(origOffset,origOffset+128).match(/^[A-Za-z_$][\w$]*/)?.[0];
   if(z.length===5&&genName){const n=rawMap.names[z[4]];let m=vars.get(n);if(!m){m=new Set;vars.set(n,m)}m.add(genName);}
   let items=origins.get(z[2]+1);if(!items){items=[];origins.set(z[2]+1,items)}items.push({col:z[3],offset:origOffset});}
  return {s,i,old,latest,vars,origins}};
 function spot(mod,n,sourcefile,kind){const lc=sourcefile.getLineAndCharacterOfPosition(n.name ? n.name.getStart(sourcefile):n.getStart(sourcefile));const row=mod.origins.get(lc.line+1);
  if(!row)throw Error('No mapping '+mod.s+':'+(lc.line+1));for(const segment of [...row].sort((a,b)=>Math.abs(a.col-lc.character)-Math.abs(b.col-lc.character))){
    const chain=chainAt(ast,segment.offset);const x=chain&&[...chain].reverse().find(kind);if(x)return x;}throw Error('Source-mapped node missing '+n.name?.text);}
 function lex(mod,oldNode,jsPart,makeBody,extra={}){const partial=bp.parse(jsPart,{sourceType:'script'});const extern=new Set();
  function external(p,n){if(!p.scope.hasBinding(n,true)&&!globalSafe.has(n))extern.add(n);}
  function lhs(p,x){if(!x)return;if(x.type==='Identifier')external(p,x.name);else if(x.type==='ArrayPattern')x.elements.forEach(y=>lhs(p,y));else if(x.type==='ObjectPattern')x.properties.forEach(y=>lhs(p,y.value||y.argument));else if(x.type==='AssignmentPattern')lhs(p,x.left);else if(x.type==='RestElement')lhs(p,x.argument);}
  tr(partial,{ReferencedIdentifier(p){external(p,p.node.name);},AssignmentExpression(p){lhs(p,p.node.left);},UpdateExpression(p){lhs(p,p.node.argument);},ForOfStatement(p){lhs(p,p.node.left);},ForInStatement(p){lhs(p,p.node.left);}});
  const keys=[...extern]; const box=bp.parse('function __scope('+keys.join(',')+'){'+jsPart+'}',{sourceType:'script'});
  let out;tr(box,{FunctionDeclaration(p){if(p.node.id.name!=='__scope')return;for(const n of keys){const g=extra[n]||[...(mod.vars.get(n)||[])];if(g.length!==1)throw Error('Unresolved lexical name '+n+' ('+g.join(',')+') in '+mod.s);
      if(g[0]!==n)p.scope.rename(n,g[0]);}out=makeBody(p.node.body.body);p.stop();}});
  return prints(out);}
 function classData(suffix,name){const m=source(suffix);const {n:o,file}=tsFind(m.old,name,ts.isClassDeclaration),j=spot(m,o,file,x=>x.type==='ClassDeclaration'||x.type==='ClassExpression');if(!j.id)throw Error('Anonymous class not supported');return {m,j};}
 function standaloneClass(suffix,name){const {m,j}=classData(suffix,name),n=tsFind(m.latest,name,ts.isClassDeclaration).n;const text=jsFromTS(n.getText().replace(/^export\s+/,''));const replacement=lex(m,j,text,body=>{let c=body[0];c.id.name=j.id.name;return c;});push(j.start,j.end,replacement,'class:'+name);}
 function targetedMethod(m,j,name,sourceName,clsName,optional=false){
  const newClass=tsFind(m.latest,clsName,ts.isClassDeclaration).n;const n=newClass.members.find(x=>x.name?.text===sourceName);const old=j.body.body.find(x=>x.key?.name===name);
  if(!n||(!old&&!optional))throw Error('Class method missing: '+sourceName);const part=jsFromTS('class __newMethod{'+n.getText()+'}');
  const newPart=lex(m,old||j,part,b=>b[0].body.body[0]);if(old)push(old.start,old.end,newPart,'method:'+name);else push(j.body.end-1,j.body.end-1,newPart,'add-method:'+name);}
 function func(suffix,name){const m=source(suffix),q=tsFind(m.old,name,ts.isFunctionDeclaration),j=spot(m,q.n,q.file,x=>x.type==='FunctionDeclaration'),n=tsFind(m.latest,name,ts.isFunctionDeclaration).n;
  let part=jsFromTS(n.getText().replace(/^export\s+/,''));const ret=lex(m,j,part,b=>{b[0].id.name=j.id.name;return b[0]});push(j.start,j.end,ret,'function:'+name);}
 standaloneClass('time-lab/rate.ts','MediaRateController');
 const R=classData('audio-lab/engine.ts','GraphRouter');targetedMethod(R.m,R.j,'route','route','GraphRouter');targetedMethod(R.m,R.j,'beginModelHandoff','beginModelHandoff','GraphRouter',true);targetedMethod(R.m,R.j,'setMediaClock','setMediaClock','GraphRouter',true);
 func('audio-lab/index.ts','bindModel');
 const V=source('visualizer/index.ts');func('visualizer/index.ts','measureScene');
 const a=tsFind(V.old,'anchorPosition',ts.isVariableDeclaration), aj=spot(V,a.n,a.file,x=>x.type==='VariableDeclarator');if(aj.init?.type!=='NewExpression'||aj.init.callee?.name!=='MutationObserver'||aj.init.arguments[0]?.type!=='ArrowFunctionExpression')throw Error('Observer shape differs');
 const latestObserver=tsFind(V.latest,'anchorPosition',ts.isVariableDeclaration).n;const cb=latestObserver.initializer.arguments[0];
 const observerPart=lex(V,aj,jsFromTS('const __cb='+cb.getText()),b=>b[0].declarations[0].init);push(aj.init.arguments[0].start,aj.init.arguments[0].end,observerPart,'observer:wave-layout');
 const sp=classData('visualizer/spectrum.ts','Spectrum'),sm=sp.j.body.body.find(x=>x.key?.name==='update');if(!sm)throw Error('No spectrum updater'); const perf=require('./spectrum-step.cjs').patchSpectrumMethod(js.slice(sm.start,sm.end));push(sm.start,sm.end,perf,'method:spectrum.update');
 // Only first-party version constants proven by their source-map modules may change.
 const ver=options.version;if(!/^\d+(\.\d+){2,3}$/.test(ver))throw Error('Unknown version');let search=0,hits=0;
 while((search=js.indexOf('"'+ver+'"',search))!==-1){const at=search;search+=ver.length+2;const [l,c]=lineCol(lines,at-wrap.length);const here=tm.originalPositionFor(map,{line:l+1,column:c});
  if(!here.source||!/\/src\/mod\//.test(here.source.replaceAll('\\','/')))continue;
  const src=here.source.replaceAll('\\','/');if(!/(?:\/updates\/|\/ui\/|\/version[^/]*\.)/.test(src))continue;
  push(at+1,at+1+ver.length,'2.0.3','version:'+src.slice(src.indexOf('src/mod/')));hits++;}
 if(!hits)throw Error('No mod version marker inside owned update/UI modules');
 const patched=applyText(js,edits);new (require('vm').Script)(patched);
 // Keep mappings for all unmodified code. New blocks are explicitly unmapped;
 // the old authored source stays valid for the surviving old mappings.
 const gathered=[], sorted=edits.map(e=>({...e,start:e.start-wrap.length,end:e.end-wrap.length})).sort((a,b)=>a.start-b.start);
 let ei=0,delta=0;const targetLines=startLines(patched.slice(wrap.length)),nmap=Array.from({length:targetLines.length},()=>[]);
 for(let l=0;l<decoded.length;l++)for(const seg of decoded[l]){const pos=lines[l]+seg[0];while(ei<sorted.length&&pos>=sorted[ei].end){delta+=sorted[ei].text.length-(sorted[ei].end-sorted[ei].start);ei++;}
   if(ei<sorted.length&&pos>=sorted[ei].start&&pos<sorted[ei].end)continue;const [nl,nc]=lineCol(targetLines,pos+delta);nmap[nl].push([nc,...seg.slice(1)]);}
 delta=0;for(const e of sorted){const [l,c]=lineCol(targetLines,e.start+delta);nmap[l].push([c]);delta+=e.text.length-(e.end-e.start);}
 for(const row of nmap)row.sort((a,b)=>a[0]-b[0]||(a.length-b.length));const mapping=codec.encode(nmap);return {patched,jsEdits:byteEdits(js,edits),mapping,log};}
module.exports={adaptJS,byteEdits,applyText,hash};
