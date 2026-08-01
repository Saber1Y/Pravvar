"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Fades/slides children in when they enter the viewport. Respects reduced motion. */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  readonly children: ReactNode;
  readonly delay?: number;
  readonly className?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true);
            io.disconnect();
          }
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal${shown ? " shown" : ""} ${className}`.trim()}
      style={{ transitionDelay: shown ? `${delay}ms` : undefined }}
    >
      {children}
    </div>
  );
}
