/** Checkbox drawn as a small cut plate. */
export function Tick({
  checked,
  label,
  onChange,
  disabled,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="group/tick -m-2 grid size-9 shrink-0 place-items-center pointer-coarse:size-11"
      onClick={(event) => {
        event.stopPropagation();
        onChange(!checked);
      }}
    >
      <span
        className={`cut grid size-5 place-items-center border transition-colors ${
          checked ? 'border-transparent bg-volt-deep text-bg' : 'border-line-strong text-transparent group-hover/tick:border-volt group-hover/tick:text-volt'
        }`}
        style={{ '--cut': '5px' }}
      >
        <svg viewBox="0 0 12 12" className="size-3.5" aria-hidden>
          <path d="M2 6.500 5 9.200 10 3" fill="none" stroke="currentColor" strokeWidth="2.200" />
        </svg>
      </span>
    </button>
  );
}
