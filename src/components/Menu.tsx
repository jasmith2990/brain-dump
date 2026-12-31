import { DropdownMenu, Tooltip } from 'radix-ui';
import type { ReactNode } from 'react';

export function Menu({
  trigger,
  children,
  align = 'end',
  label,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  label?: string;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu anim-fade"
          align={align}
          sideOffset={6}
          collisionPadding={10}
          aria-label={label}
          // React also sends clicks in here to the row or card the menu belongs to.
          onClick={(event) => event.stopPropagation()}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({
  children,
  onSelect,
  hint,
  active,
  danger,
  disabled,
}: {
  children: ReactNode;
  onSelect: () => void;
  /** Keyboard shortcut shown on the right. */
  hint?: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Item
      className={`menu-item [&>svg:not([viewBox='0_0_27_14'])]:size-4.5 ${danger ? 'text-critical' : ''} ${active ? 'font-semibold text-volt' : ''}`}
      onSelect={onSelect}
      disabled={disabled}
    >
      {children}
      {hint && <kbd className="kbd ml-auto">{hint}</kbd>}
    </DropdownMenu.Item>
  );
}

export const MenuLine = () => <DropdownMenu.Separator className="mx-1 my-1.5 h-px bg-line" />;

/** Names an icon button and shows its shortcut. */
export function Tip({ label, keys, children, side = 'top' }: { label: string; keys?: string; children: ReactNode; side?: 'top' | 'bottom' | 'left' }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="cut z-60 flex items-center gap-2 border border-line-strong bg-raised px-2.5 py-1 text-[0.9375rem] shadow-float"
          style={{ '--cut': '6px' }}
        >
          {label}
          {keys && <kbd className="kbd">{keys}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
