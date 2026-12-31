import icon from '../assets/icon.svg';
import { useEffect, useState } from 'react';

/** The <J/> plate from the artwork. */
export function Emblem({ size = 38, className = '' }: { size?: number; className?: string }) {
  return <img src={icon} width={size} height={size} alt="" className={`emblem shrink-0 ${className}`} />;
}

export function Loading() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="grid min-h-dvh place-items-center" role="status">
      <div className="grid justify-items-center gap-4">
        <Emblem size={88} className="anim-hum" />
        <p className="font-cond text-lg text-muted">{isSlow ? 'Still opening your notes' : 'Warming up'}</p>
      </div>
    </div>
  );
}
