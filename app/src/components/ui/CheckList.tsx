import { Check } from "lucide-react";

// A short list of plain statements, each with a check beside it.
export function CheckList({ items, className = "" }: { items: readonly string[]; className?: string }) {
  return (
    <ul className={`flex flex-col gap-3 ${className}`}>
      {items.map((item) => (
        <li key={item} className="flex max-w-text gap-3">
          <Check aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-teal" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
