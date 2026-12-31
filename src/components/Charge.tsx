/** Progress, drawn as lit vents. */
export function Charge({ percent, label, height = 10 }: { percent: number; label: string; height?: number }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="charge"
      style={{ '--charge-height': `${height}px` }}
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}
