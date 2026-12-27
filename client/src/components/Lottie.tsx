import { useEffect, useRef } from 'react';
import { animations, type AnimationName } from '../lottie/animations';

/** Plays one of our animations. People who switched animations off in Windows see the last picture instead. */
export function Lottie({ name, size, loop = true, label }: { name: AnimationName; size: number; loop?: boolean; label?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const data = animations[name];
  useEffect(() => {
    let live = true;
    let stop = () => {};
    // The "light" player is loaded only when needed. It does not use eval, so the strict security policy stays on.
    void import('lottie-web/build/player/lottie_light').then(({ default: player }) => {
      if (!live || !box.current) return;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const item = player.loadAnimation({ container: box.current, renderer: 'svg', loop: loop && !calm, autoplay: !calm, animationData: structuredClone(data) });
      if (calm) item.goToAndStop(data.op * 0.7, true);
      stop = () => item.destroy();
    });
    return () => { live = false; stop(); };
  }, [data, loop]);
  return <span ref={box} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="inline-block shrink-0" style={{ width: size, height: (size * data.h) / data.w }} />;
}
