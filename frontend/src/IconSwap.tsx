import type { ReactNode } from 'react';

const layerBase =
  '[grid-area:1/1] inline-flex items-center justify-center transition-[opacity,filter,transform] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transform-none motion-reduce:blur-none';
const shown = 'scale-100 opacity-100 blur-0';
const hidden = 'scale-[0.25] opacity-0 blur-[4px]';

export function IconSwap({
  active,
  activeIcon,
  inactiveIcon,
}: {
  active: boolean;
  activeIcon: ReactNode;
  inactiveIcon: ReactNode;
}) {
  return (
    <span className="grid place-items-center" aria-hidden="true">
      <span className={`${layerBase} ${active ? shown : hidden}`}>{activeIcon}</span>
      <span className={`${layerBase} ${active ? hidden : shown}`}>{inactiveIcon}</span>
    </span>
  );
}
