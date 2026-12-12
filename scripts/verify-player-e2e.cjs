'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {performance} = require('node:perf_hooks');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const wavePlay = '[data-yavibe-wave-play][data-test-id="PLAY_BUTTON"]';
const wavePause = '[data-yavibe-wave-play][data-test-id="PAUSE_BUTTON"]';
const footer = '[data-test-id="VIBE_PLAYERBAR"]';
const timeline = 'input[aria-label="Управление таймкодом"]';

function observe() {
  const meter = window.__qaPlaybackProbe;
  const rpc = window.__getPlayerState?.();
  const g = meter?.graphs.find(x => x.audioElement && !x.audioElement.paused)
    ?? meter?.graphs.find(x => x.audioElement?.currentTime > 0) ?? meter?.graphs[0];
  const el = g?.audioElement ?? window.__qaNativeMedia?.find(e=>!e.paused) ?? window.__qaNativeMedia?.find(e=>e.currentTime>0) ?? window.__qaNativeMedia?.at(0);
  let scopedPlayer;
  if (rpc?.track?.id == null) {
    const key=Object.keys(document).find(k=>k.startsWith('__reactContainer$'));
    const stack=key?[document[key]]:[];
    for(let i=0;stack.length&&i<12000;i++){
      const n=stack.pop();if(!n)continue;
      if(n.tag===10&&typeof n.memoizedProps?.value?.playContext==='function'){scopedPlayer=n.memoizedProps.value;break}
      stack.push(n.sibling,n.child);
    }
  }
  let rms = null;
  const config = g?.config;
  const tapSource = config?.useGain ? g?.gainNode : config?.useAnalyser ? g?.analyserNode : null;
  if (tapSource && g.context?.state === 'running') {
    let a = meter.taps.get(tapSource);
    if (!a) { a = g.context.createAnalyser(); a.fftSize = 1024; tapSource.connect(a); meter.taps.set(tapSource,a); }
    const pcm = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(pcm);
    rms = Math.sqrt(pcm.reduce((sum,x)=>sum+x*x,0)/pcm.length);
  }
  const controls=[...document.querySelectorAll('input[aria-label="Управление таймкодом"]')].filter(e=>e.getBoundingClientRect().width);
  const duration=el?.duration ?? rpc?.duration ?? Number(controls.find(e=>Number(e.max)>0)?.max ?? NaN);
  const visible=s=>[...document.querySelectorAll(s)].some(e=>e.getBoundingClientRect().width&&!e.disabled);
  const uiPaused=visible('[data-yavibe-wave-play][data-test-id="PLAY_BUTTON"],[data-test-id="VIBE_PLAYERBAR"] button[aria-label="Воспроизведение"]')
    ?true:visible('[data-yavibe-wave-play][data-test-id="PAUSE_BUTTON"],[data-test-id="VIBE_PLAYERBAR"] button[aria-label="Пауза"]')?false:null;
  return { id: rpc?.track?.id ?? scopedPlayer?.state?.queueState?.currentEntity?.value?.entity?.data?.meta?.id ?? null, pos: el?.currentTime ?? rpc?.position ?? scopedPlayer?.state?.playerState?.progress?.value?.position ?? null, duration: Number.isFinite(duration)?duration:null,
    ready: el?.readyState ?? null, paused: el?.paused ?? uiPaused, rms, rate:el?.playbackRate??null,
    route:location.pathname, graphs:meter?.graphs.length??0 };
}
function addProbe() {
  const bridge = window.__yavibeAudioLab;
  if (!bridge?.routeGraphs) return false;
  if (window.__qaPlaybackProbe) return true;
  const probe = {graphs:[],taps:new Map(),bridge,base:bridge.routeGraphs};
  window.__qaPlaybackProbe=probe;
  probe.wrapper=function(manager,graphs,preset,enabled,policy){
    probe.graphs=[...graphs];
    return probe.base.call(this,manager,graphs,preset,enabled,policy);
  };
  bridge.routeGraphs=probe.wrapper;
  return true;
}
function removeProbe(){
  const p=window.__qaPlaybackProbe;if(!p)return;
  if(p.bridge.routeGraphs===p.wrapper)p.bridge.routeGraphs=p.base;
  for(const [src,tap] of p.taps) try{src.disconnect(tap)}catch{}
  delete window.__qaPlaybackProbe;
}
async function runPlaybackE2E(window, reportPath) {
  const wc = window.webContents, checks = [], started = performance.now(); let lastObservation = null; window.show(); window.focus(); wc.focus();
  function safeSnapshot({id,...rest}) {return {...rest,hasTrack:id!==null};}
  const page = (fn,...args) => {
    const url = new URL(wc.getURL());
    if (url.protocol!=='music-application:' || url.hostname!=='desktop') throw new Error('Player-only test requires desktop product screen');
    return wc.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  };
  const measure=async()=>{const s=await page(observe);lastObservation=safeSnapshot(s);return s;};
  const poll=async(name, fn, ms=12000)=>{
    const start=performance.now();
    while(performance.now()-start<ms){ const x=await fn();if(x)return x;await sleep(250); }
    throw Error('Timed out: '+name);
  };
  const visible=(sel)=>page(sel=>[...document.querySelectorAll(sel)].some(e=>e.getBoundingClientRect().width&&!e.disabled),sel);
  async function click(sel, at=.5, scope=''){
    const target=await poll('visible control '+sel,()=>page((sel,at,scope)=>{
      const root=scope?[...document.querySelectorAll(scope)].find(e=>e.getBoundingClientRect().width):document;
      const e=[...(root?.querySelectorAll(sel)??[])].find(el=>el.getBoundingClientRect().width&&!el.disabled);
      if(!e)return null;
      const r=e.getBoundingClientRect();
      const x=Math.round(r.left+r.width*at),y=Math.round(r.top+r.height/2);
      const hit=document.elementFromPoint(x,y);
      return hit&&e.contains(hit)?{x,y}:null;
    },sel,at,scope),6000);
    for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...target,button:'left',clickCount:1});
  }
  async function run(name,fn){const t=performance.now();try{const detail=await fn();checks.push({name,status:'PASS',ms:Math.round(performance.now()-t),detail})}catch(e){checks.push({name,status:'FAIL',ms:Math.round(performance.now()-t),detail:String(e.message).slice(0,200)});throw e}}
  const same=(a,b)=>a.id!==null&&a.id===b.id;
  let motion, initial, parked, resumed, next;
  try {
    await poll('ready authenticated Wave with native controls',async()=>await visible(wavePlay)||await visible(wavePause),45000);
    wc.setAudioMuted(true);
    await poll('native audio bridge',()=>page(addProbe));
    motion=await page(()=>{const a=[];let last, handle;const cb=t=>{if(last!==undefined&&a.length<18000)a.push(t-last);last=t;handle=requestAnimationFrame(cb)};handle=requestAnimationFrame(cb);window.__qaFrames={a,stop:()=>cancelAnimationFrame(handle)};return true});
    if(await visible(wavePause)) {await click(wavePause);await poll('paused button',()=>visible(wavePlay))}
    await run('Play: native clock advances',async()=>{
      await click(wavePlay);
      const a=await poll('native media running',async()=>{const s=await measure();return s.id!==null&&s.paused===false&&(s.ready===null||s.ready>=2)&&s.pos>=0&&s;},25000);
      initial=await poll('same track advances',async()=>{const s=await measure();return same(a,s)&&s.pos>a.pos+.55&&s;});
      return {from:safeSnapshot(a),to:safeSnapshot(initial)};
    });
    // If the native manager existed before the hook, exercise the actual Time Lab controls to trigger routing.
    if (!(await measure()).graphs) {
      try {
        await click('button[data-yavibe-time-lab="wave"]');
        try {
          await click('#yavibe-time-lab [data-time-preset="hyperspeed"]');
          await sleep(350);
        } finally {
          await click('#yavibe-time-lab [data-time-preset="original"]').catch(()=>{});
          await click('#yavibe-time-lab .yal-close').catch(()=>{});
        }
      } catch { /* No production change; absence of a digital meter remains a release blocker. */ }
    }
    const audioAt=performance.now();
    try {
      const row=await poll('digital signal above -80 dBFS',async()=>{const s=await measure();return s.rms>0.0001&&s},7000);
      checks.push({name:'Play: nonzero post-gain digital RMS',status:'PASS',ms:Math.round(performance.now()-audioAt),detail:safeSnapshot(row)});
    } catch {
      const row=await measure();
      checks.push({name:'Play: nonzero post-gain digital RMS',status:row.rms===null?'BLOCKED':'FAIL',detail:safeSnapshot(row)});
    }
    await run('Pause: clock holds',async()=>{
      await click(wavePause);parked=await poll('native paused',async()=>{const s=await measure();return s.paused===true&&s;});
      await sleep(900);const b=await measure();assert.ok(same(parked,b)&&Math.abs(b.pos-parked.pos)<.12,'Paused clock moved or track changed');return safeSnapshot(b);
    });
    await run('Seek on range',async()=>{
      assert.ok(parked.duration>20,'Track unsuitable for seek');
      const fraction=parked.pos/parked.duration<.45 ? .55 : .25;
      await click(timeline,fraction);
      const b=await poll('seek reaches requested part of track',async()=>{const s=await measure();return same(parked,s)&&Math.abs(s.pos-parked.duration*fraction)<Math.max(3,parked.duration*.06)&&s;});
      return safeSnapshot(b);
    });
    await run('Resume',async()=>{
      const a=await measure();await click(wavePlay);
      resumed=await poll('resumed native clock',async()=>{const s=await measure();return same(a,s)&&s.paused===false&&s.pos>a.pos+.55&&s;});
      return safeSnapshot(resumed);
    });
    await run('Manual Next changes track ID',async()=>{
      await click('button[aria-label="Следующая песня"]');
      next=await poll('different native track',async()=>{const s=await measure();return s.id!==null&&!same(resumed,s)&&s.paused===false&&s.pos>.3&&s;},25000);
      return safeSnapshot(next);
    });
    await run('Wave to lower player and back without reset',async()=>{
      await click('aside [data-yavibe-nav="search"], aside a[href="/search"]');
      await poll('search and footer',async()=>page(()=>location.pathname==='/search'&&
        [...document.querySelectorAll('button[data-yavibe-time-lab="player"], button[data-yavibe-audio-lab="player"], [data-test-id="VIBE_PLAYERBAR"]')]
          .some(e=>e.getBoundingClientRect().width>0)));
      const b=await poll('same track on search route',async()=>{const s=await measure();return s.route==='/search'&&same(next,s)&&s.pos>next.pos+.25&&s;});
      await click('aside [data-yavibe-nav="wave"]');
      const c=await poll('same track back on Wave',async()=>{const s=await measure();return s.route==='/'&&same(b,s)&&s.pos>b.pos+.25&&s;});
      return {onSearch:safeSnapshot(b),onWave:safeSnapshot(c)};
    });
    await run('Automatic Next after seek near end',async()=>{
      const a=await measure();assert.ok(a.duration>20,'Track unsuitable for ending test');
      const to=Math.min(.99,1-2/a.duration);await click(timeline,to);
      await poll('native clock is near end',async()=>{const s=await measure();return same(a,s)&&s.pos>=a.duration-6&&s;},6500);
      const b=await poll('new track after end without Next click',async()=>{const s=await measure();return s.id!==null&&!same(a,s)&&s.paused===false&&s.pos>.35&&s;},22000);
      return safeSnapshot(b);
    });
  } catch(e) {if(!checks.length)checks.push({name:'Preflight',status:'BLOCKED',detail:String(e.message).slice(0,200)});}
  finally {
    try{if(await visible(wavePause))await click(wavePause);else if(await visible(footer+' button[aria-label="Пауза"]'))await click(footer+' button[aria-label="Пауза"]');}catch{}
    try{await page(removeProbe);}catch{}
    let timing=[];
    if(motion)try{timing=await page(()=>{const f=window.__qaFrames;f.stop();delete window.__qaFrames;return f.a;});}catch{}
    const sorted=timing.filter(Number.isFinite).sort((a,b)=>a-b);
    const pct=p=>sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];
    const slow=sorted.slice(-Math.max(1,Math.ceil(sorted.length*.01)));
    const fps=a=>a.length&&1000*a.length/a.reduce((s,n)=>s+n,0);
    const result={checks,passed:checks.length===8&&checks.every(c=>c.status==='PASS'),elapsedMs:Math.round(performance.now()-started),lastObservation,
      frames:sorted.length?{scenario:'combined E2E, not steady state',n:sorted.length,fps:fps(sorted),low1:fps(slow),p50:pct(.50),p95:pct(.95),p99:pct(.99),max:sorted.at(-1)}:null};
    await fs.writeFile(reportPath,JSON.stringify(result,null,2),'utf8');
    return result;
  }
}
module.exports={runPlaybackE2E};
