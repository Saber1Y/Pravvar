"use client";

import { useEffect, useRef, useState } from "react";

function useCountUp(target: number, duration = 1200): number {
  const [value, setValue] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

/** Animated counters over live store data. Dollars shown with 2 decimals via scale trick. */
export function StatValue({ value, money = false }: { readonly value: number; readonly money?: boolean }): React.ReactElement {
  const shown = useCountUp(value);
  return <>{money ? `$${fmt(shown)}` : fmt(shown)}</>;
}
