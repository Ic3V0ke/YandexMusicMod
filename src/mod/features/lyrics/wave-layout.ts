import { animate, canAnimate } from "../app-animations/motion";
import { SPRINGS, stepGlassSpring, type SpringPoint } from "../ui/glass/spring";
import { linkWaveLyricsShift } from "./wave-shift";

const WAVE = '[data-yavibe-wave-layout][class*="VibePage_root__"]';
const PLAYER = 'section[data-test-id="VIBE_PLAYERBAR"]';
const PANEL_BODY = '[class*="VibePage_playerBlock__"]';
const still = (value: number): SpringPoint => ({value,velocity:0});
const clamp = (x: number) => Math.min(1,Math.max(0,x));
type Surface = { node: HTMLElement; translate: string };
type Run = { player: Animation; animations: Animation[]; from: SpringPoint[]; to: number[]; duration: number };

export class WaveLyricsLayout {
  private wave: HTMLElement | null = null;
  private opened = false;
  private compact = false;
  private readonly sizes = new ResizeObserver(() => this.prepare(!this.opened));
  private surfaces: Surface[] = [];
  private run?: Run;
  private state = [still(0),still(0)];
  private lastTarget?: [number,number];
  private unlink?: () => void;
  private firstOpening = true;
  private warmedShift?: number;

  constructor(private readonly panel: HTMLElement) {}

  private sample() {
    const run=this.run;
    if (!run) return this.state;
    const t=Math.max(0,Number(run.player.currentTime ?? 0));
    if (t >= run.duration) return run.to.map(still);
    return run.from.map((point,i)=>stepGlassSpring(point,run.to[i]!,t/1000,SPRINGS.panel));
  }

  prepareClosedWave() { if (!this.opened) this.refresh(false, true); }

  afterOpening(callback: () => void) {
    const run = this.run;
    if (!this.opened || !run || run.to[1] !== 1) { callback(); return; }
    const finish = () => {
      if (this.opened && this.run && this.run !== run) this.afterOpening(callback);
      else callback();
    };
    void run.player.finished.then(finish, finish);
  }

  refresh(opened: boolean, warm = false): boolean {
    const root = document.querySelector<HTMLElement>(WAVE);
    const player = root?.querySelector(PLAYER);
    const wave = player && root?.isConnected ? root : null;
    const unchanged = this.opened === opened && wave === this.wave && this.panel.parentElement === wave;
    this.opened = opened;
    if (unchanged && !warm && player && this.surfaces[0]?.node === player.closest(PANEL_BODY) &&
        this.surfaces[1]?.node === (wave?.querySelector(".yavibe-wave-heading") ?? undefined)) return true;
    if (wave !== this.wave) {
      this.release();
      this.wave = wave;
      if(wave) this.unlink=linkWaveLyricsShift(wave,()=>this.sample()[0]?.value??0);
    }
    if (!wave || !opened && !warm && this.panel.parentElement !== wave) return false;
    if (!opened && !warm && this.panel.dataset.waveVisible === undefined) return true;
    if (this.panel.parentElement !== wave) {
      this.panel.dataset.wave = "";
      this.panel.setAttribute("role", "region");
      wave.append(this.panel);
      this.sizes.observe(wave);
    }
    // Desktop opening changes no layout geometry. Reuse the values measured
    // by the closed layout and its resize observer before revealing the panel.
    if (opened && !this.compact && this.warmedShift !== undefined &&
        this.surfaces[0]?.node === player?.closest(PANEL_BODY) &&
        this.surfaces[1]?.node === (wave.querySelector(".yavibe-wave-heading") ?? undefined)) {
      this.panel.dataset.waveVisible = "";
      this.move([this.warmedShift, 1]);
      return true;
    }
    if (opened) this.panel.dataset.waveVisible = "";
    this.prepare(warm);
    return true;
  }

  private prepare(warm = false) {
    const wave=this.wave;
    if(!wave || !warm && this.panel.dataset.waveVisible===undefined)return;
    const player=wave.querySelector<HTMLElement>(PLAYER);
    const block=player?.closest<HTMLElement>(PANEL_BODY);
    if(!player||!block)return;
    const heading=wave.querySelector<HTMLElement>(".yavibe-wave-heading");
    const surfaces=heading?[block,heading]:[block];
    if(surfaces.length!==this.surfaces.length || surfaces.some((el,i)=>this.surfaces[i]?.node!==el)){
      this.halt();
      this.restoreSurfaces();
      this.sizes.disconnect();
      this.sizes.observe(wave);
      this.sizes.observe(player);
      this.surfaces=surfaces.map(node=>({node,translate:node.style.translate}));
      this.lastTarget=undefined;
      this.warmedShift=undefined;
      this.paint(this.state[0]!.value,this.state[1]!.value);
    }
    const width=wave.clientWidth, playerWidth=player.offsetWidth;
    const edge=Math.min(38,Math.max(14,width*.034)), gutter=Math.min(48,Math.max(18,width*.033));
    const compact=width < playerWidth+258+2*edge+gutter;
    if (this.compact!==compact) this.lastTarget=undefined;
    this.compact=compact;
    this.panel.toggleAttribute("data-wave-compact",compact);
    wave.toggleAttribute("data-yavibe-lyrics-stacked",compact&&(this.opened||this.sample()[1]!.value>0));
    const column=compact?Math.min(width-36,580):Math.min(640,width-playerWidth-2*edge-gutter,Math.max(258,width*.45));
    const left=compact?0:width-edge-column;
    const content=wave.getBoundingClientRect(), geometry=block.getBoundingClientRect();
    const scale=content.width/width||1;
    const baseline=(geometry.left+geometry.width/2-content.left)/scale-this.sample()[0]!.value;
    const center=compact?baseline:(edge+left-gutter)/2;
    this.setColumn("--ymml-wave-column",column.toFixed(2)+"px");
    this.setColumn("--ymml-wave-start",left.toFixed(2)+"px");
    const shift=Math.round((center-baseline)*20)/20;
    this.warmedShift=compact ? undefined : shift;
    if (warm && !this.opened && this.panel.dataset.waveVisible===undefined) {
      // Keep just the two visible moving surfaces ready for their first transition.
      wave.dataset.yavibeLyricsMotionReady = "";
      return;
    }
    this.move(this.opened?[shift,1]:[0,0]);
  }

  private setColumn(key: string,value: string){
    if(this.panel.style.getPropertyValue(key)!==value)this.panel.style.setProperty(key,value);
  }

  private panelTranslate(opacity:number) {
    return this.compact ? "0 "+((1-clamp(opacity))*22)+"px" : ((1-clamp(opacity))*22)+"px 0";
  }

  private paint(x:number,p:number){
    for(const {node} of this.surfaces)node.style.translate=x+"px 0";
    this.panel.style.opacity=String(clamp(p));
    this.panel.style.translate=this.panelTranslate(p);
  }

  private halt() {
    const run=this.run;
    if(!run)return;
    this.state=this.sample();
    this.run=undefined;
    for(const anim of run.animations)anim.cancel();
  }

  private move(target:[number,number]){
    if(this.lastTarget && Math.abs(this.lastTarget[0]-target[0])<.35 && this.lastTarget[1]===target[1])return;
    this.lastTarget=target;
    this.halt();
    const from=this.state;
    if(!canAnimate() || !this.surfaces.length){this.finish(target);return;}
    const points:Array<{x:number;p:number;t:number}>=[];
    const stepMs=6;
    for(let t=0;t<=690;t+=stepMs){
      const xy=from.map((point,i)=>stepGlassSpring(point,target[i]!,t/1000,SPRINGS.panel));
      const settled=t>50 && xy.every((point,i)=>Math.abs(point.value-target[i]!)<.01&&Math.abs(point.velocity)<.07);
      points.push({x:settled?target[0]:xy[0]!.value,p:settled?target[1]:xy[1]!.value,t});
      if(settled)break;
    }
    const duration=points.at(-1)!.t;
    const slide=points.map(({x,t})=>({offset:t/duration,translate:x+"px 0"}));
    const fade=points.map(({p,t})=>({offset:t/duration,opacity:clamp(p),translate:this.panelTranslate(p)}));
    const config={duration,fill:"both" as const};
    const animations=[...this.surfaces.map(({node})=>animate(node,slide,config)),animate(this.panel,fade,config)];
    const master=animations[0];
    if(!master || animations.some(item=>!item)){
      for(const item of animations)item?.cancel();
      this.finish(target);return;
    }
    const run:Run={player:master,animations:animations.filter((item):item is Animation=>!!item),duration,from,to:target};
    this.run=run;
    const finish=()=>{if(this.run===run)this.finish(target);};
    master.addEventListener("finish",finish,{once:true});
    master.addEventListener("cancel",finish,{once:true});
    if (this.firstOpening && target[1]) {
      this.firstOpening = false;
      for (const item of run.animations) {
        item.pause();
        item.currentTime = 0;
      }
      // A cold paint can outlive half the spring. Present its initial state
      // before releasing all layers on a fresh display frame, rather than
      // backdating to the previous timeline sample from a click handler.
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (this.run !== run) return;
        const start = document.timeline.currentTime;
        for (const item of run.animations) {
          item.play();
          if (typeof start === "number") item.startTime = start;
        }
      })));
    } else {
      const start = document.timeline.currentTime;
      if (typeof start === "number") for (const item of run.animations) item.startTime = start;
    }
  }

  private finish(target:number[]){
    const run=this.run;
    this.run=undefined;
    this.state=target.map(still);
    this.paint(target[0]!,target[1]!);
    for(const anim of run?.animations??[])anim.cancel();
    if(!this.opened && !target[1]){
      delete this.panel.dataset.waveVisible;
      this.wave?.removeAttribute("data-yavibe-lyrics-stacked");
      this.panel.style.removeProperty("opacity");
      this.panel.style.removeProperty("translate");
      this.restoreSurfaces();
    }
  }

  private restoreSurfaces(){
    for(const {node,translate} of this.surfaces)node.style.translate=translate;
  }

  destroy() { this.opened=false;this.release(); }

  private release(){
    const old=this.wave;
    this.wave=null;
    this.sizes.disconnect();
    this.halt();
    this.restoreSurfaces();
    this.surfaces=[];
    this.state=[still(0),still(0)];this.lastTarget=undefined;this.firstOpening=true;this.warmedShift=undefined;
    this.unlink?.();this.unlink=undefined;
    old?.removeAttribute("data-yavibe-lyrics-stacked");
    old?.removeAttribute("data-yavibe-lyrics-motion-ready");
    delete this.panel.dataset.wave;
    delete this.panel.dataset.waveVisible;
    delete this.panel.dataset.waveCompact;
    for(const key of ["opacity","translate","--ymml-wave-column","--ymml-wave-start"])this.panel.style.removeProperty(key);
    this.panel.setAttribute("role","dialog");
    if(this.panel.parentElement!==document.body)document.body.append(this.panel);
  }
}
