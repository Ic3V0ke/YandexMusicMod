// Отвод звука для визуализатора.
// Плеер приложения сам гоняет звук через Web Audio: audio -> (эквалайзер) -> анализатор -> колонки.
// Мы не трогаем этот путь, а подключаем параллельно свой анализатор к узлу, который идёт в колонки.
// Скрипт мода грузится первым в <head>, поэтому подмена connect успевает раньше плеера
const analysers = new Map<AudioContext, AnalyserNode>();
const ours = new WeakSet<AudioNode>();

let installed = false;

export const FFT_SIZE = 4096;

export function installAudioTap() {
  if (installed || typeof AudioNode === "undefined") return;
  installed = true;

  const proto = AudioNode.prototype as any;
  const originalConnect: (...args: any[]) => any = proto.connect;

  proto.connect = function patchedConnect(this: AudioNode, ...args: any[]) {
    const result = originalConnect.apply(this, args);
    try {
      const target = args[0];
      if (target instanceof AudioDestinationNode && !ours.has(this)) attach(this, originalConnect);
    } catch {
      // Визуализатор не должен ломать звук
    }
    return result;
  };
}

function attach(node: AudioNode, connect: (...args: any[]) => any) {
  const context = node.context;
  if (!(context instanceof AudioContext)) return;

  let analyser = analysers.get(context);
  if (!analyser) {
    analyser = context.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.45;
    analyser.minDecibels = -110;
    analyser.maxDecibels = -10;
    ours.add(analyser);
    analysers.set(context, analyser);
  }
  // Анализатор без выхода всё равно считает спектр: Chromium сам тянет такие узлы
  connect.call(node, analyser);
}

/** Живые анализаторы. Плееров может быть два (кроссфейд), берём громкость по максимуму из них */
export function liveAnalysers(): AnalyserNode[] {
  const result: AnalyserNode[] = [];
  for (const [context, analyser] of analysers) {
    if (context.state === "closed") {
      analysers.delete(context);
      continue;
    }
    if (context.state === "running") result.push(analyser);
  }
  return result;
}
