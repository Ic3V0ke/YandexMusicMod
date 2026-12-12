const shifts = new WeakMap<Element,()=>number>();
export function linkWaveLyricsShift(el: Element, read:()=>number) {
  shifts.set(el,read);
  return ()=> {if(shifts.get(el)===read)shifts.delete(el);};
}
export function readWaveLyricsShift(el:Element|null|undefined) {
  return el ? shifts.get(el)?.()??0 : 0;
}
