import type { ReactNode } from "react";

// The base of every card: the surface colour, a hairline border, 12px corners, no shadow.
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-md border border-line bg-surface p-5 text-text ${className}`}>{children}</div>;
}
