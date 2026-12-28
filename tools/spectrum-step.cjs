// Developer-only. Operates on one extracted FIRST-PARTY Spectrum.update method, never a whole renderer.
// Unknown layouts reject before generating anything; leave input unmodified on failure.
'use strict';
const {parse}=require('acorn');
function patchSpectrumMethod(methodSource) {
  const wrap='class SpectrumQA{', content=wrap+methodSource+'}';
  const ast=parse(content,{ecmaVersion:'latest'});
  const methods=ast.body[0]?.body?.body||[];
  if(methods.length!==1 || methods[0].key.name!=='update')throw Error('expected exactly one update method');
  const method=methods[0];
  const prop=(n,object,key)=>n?.type==='MemberExpression'&&!n.computed && n.property.name===key && (object==='this'?n.object.type==='ThisExpression':object(n.object));
  function walk(x,cb) {if(!x||typeof x!=='object')return;if(!Array.isArray(x))cb(x);for(const v of Object.values(x))if(v&&typeof v==='object')walk(v,cb);}
  function list(x,pred){const out=[];walk(x,n=>{if(pred(n))out.push(n)});return out;}
  const text=n=>content.slice(n.start,n.end);
  const merge=n=>prop(n,'this','merged');
  const raw=n=>prop(n,'this','raw');
  const isFill=n=>n?.type==='CallExpression' && prop(n.callee,merge,'fill') && n.arguments.length===1 && ['-Infinity','-1/0','-1 / 0'].includes(text(n.arguments[0]));
  const places=[];
  walk(method.value.body,block=>{
    if(block.type!=='BlockStatement')return;
    for(let j=1;j+2<block.body.length;j++){
      const stmt=block.body[j-1],loop=block.body[j],varStmt=block.body[j+1],reduction=block.body[j+2];
      if(stmt?.type!=='ExpressionStatement'||loop.type!=='ForOfStatement'||loop.right?.type!=='Identifier'||varStmt.type!=='VariableDeclaration'||reduction.type!=='ForStatement')continue;
      const expr=stmt.expression, seq=expr.type==='SequenceExpression'?expr.expressions:null;
      const fill=seq?seq[seq.length-1]:expr;
      if(!isFill(fill))continue;
      const reads=list(reduction,merge), rawReads=list(loop,raw), getters=list(loop,n=>n.type==='CallExpression'&&n.callee?.property?.name==='getFloatFrequencyData'&&raw(n.arguments[0]));
      if(reads.length!==2 || !list(reduction,n=>prop(n,'this','bandValues')).length || !list(reduction,n=>prop(n,'this','edges')).length ||
         getters.length!==1 || !rawReads.length || !list(loop,merge).length || !methodSource.includes('this.sampledLoudest') || !methodSource.includes('this.sampledAudio'))continue;
      places.push({seq,stmt,fill,loop,reads});
    }
  });
  if(places.length!==1)throw Error('unrecognized or ambiguous first-party spectrum shape');
  const {seq,stmt,fill,loop,reads}=places[0], id=loop.right.name, single='__yvSpectrumDirect3', bins='__yvSpectrumBins3';
  if(content.includes(single)||content.includes(bins))throw Error('scope collision');
  const pos=seq?seq[seq.length-2].end:stmt.start, prefix=seq?';':'';
  const added=prefix+'const '+single+'='+id+'.length===1&&'+id+'[0].frequencyBinCount===this.raw.length,'+bins+'='+single+'?this.raw:this.merged;if('+single+'){'+id+'[0].getFloatFrequencyData('+bins+')}else{'+text(fill)+';'+text(loop)+'}';
  const edits=[[pos,loop.end,added],...reads.map(n=>[n.start,n.end,bins])].sort((a,b)=>b[0]-a[0]);
  let next=content;for(const [from,to,value] of edits)next=next.slice(0,from)+value+next.slice(to);
  parse(next,{ecmaVersion:'latest'});
  return next.slice(wrap.length,-1);
}
module.exports={patchSpectrumMethod};
