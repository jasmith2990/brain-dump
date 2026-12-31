import hero from '../../assets/brain-hero.jpg';
import { useEffect, useRef } from 'react';
import { onStrike } from '../../lib/feedback.ts';
import { useMediaQuery } from '../../lib/hooks.ts';
import { ART, Storm } from './storm.ts';

/** The artwork, alive: lightning from the painted anchors and current in the painted circuits. */
export function BrainStage({ size = 'normal', overlap }: { size?: 'normal' | 'large' | 'small'; overlap?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    if (isStill || !box.current || !canvas.current) return;
    const element = box.current;
    const storm = new Storm(canvas.current);
    let onScreen = true;
    // Nothing is drawn while nobody can see it.
    const update = () => (onScreen && document.visibilityState === 'visible' ? storm.start() : storm.stop());

    const resizing = new ResizeObserver(() => storm.resize(element.clientWidth, element.clientHeight));
    resizing.observe(element);
    const watching = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true;
      update();
    });
    watching.observe(element);
    document.addEventListener('visibilitychange', update);
    const stopListening = onStrike(() => storm.strike());
    return () => {
      storm.stop();
      resizing.disconnect();
      watching.disconnect();
      document.removeEventListener('visibilitychange', update);
      stopListening();
    };
  }, [isStill]);

  return (
    <div className={`stage stage-${size}`} style={{ '--stage-overlap': overlap ? '4.75rem' : undefined }}>
      <div ref={box} className="stage-art">
        <img
          src={hero}
          width={ART.width}
          height={ART.height}
          alt="Brain Dump, Thought Engine and Project Lab, Powered by Jake: a brain crackling with green lightning"
          fetchPriority="high"
        />
        <canvas ref={canvas} aria-hidden />
      </div>
    </div>
  );
}
