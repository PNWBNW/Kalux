import { ArrowRight } from "lucide-react";

// One of the three entry buttons: a title, one line under it, an arrow. The three always
// look the same; none is ranked above another by colour. The door the visitor is already
// in is marked as current.

type Props = {
  title: string;
  line: string;
  href: string;
  size?: "large" | "small";
  current?: boolean;
};

export function Door({ title, line, href, size = "large", current = false }: Props) {
  const large = size === "large";
  return (
    <a
      href={href}
      aria-current={current ? "true" : undefined}
      className={`group flex h-full items-start justify-between gap-4 rounded-md border bg-surface text-text transition-colors hover:border-primary aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary ${
        large ? "min-h-24 border-line-strong p-4 sm:min-h-28 sm:p-6" : "min-h-20 border-line-strong p-4 sm:p-5"
      }`}
    >
      <span className="flex flex-col gap-1.5">
        <span className={`font-display font-bold tracking-display ${large ? "text-step-2" : "text-step-1"}`}>
          {title}
        </span>
        <span className={`text-pretty text-muted ${large ? "text-step-0" : "text-step--1"}`}>{line}</span>
      </span>
      <span
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-full border border-line text-primary transition-[transform,background-color,color,border-color] group-hover:translate-x-1 group-hover:border-primary group-hover:bg-primary group-hover:text-on-primary ${
          large ? "size-10" : "size-9"
        }`}
      >
        <ArrowRight size={18} strokeWidth={1.75} />
      </span>
    </a>
  );
}

type DoorItem = { title: string; line: string; href: string };

// The three doors as a list: side by side on a wide screen, stacked on a phone or a tablet.
export function Doors({ doors, size, label }: { doors: readonly DoorItem[]; size?: "large" | "small"; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-3 lg:grid-cols-3 lg:gap-4">
      {doors.map((door) => (
        <li key={door.href}>
          <Door {...door} size={size} />
        </li>
      ))}
    </ul>
  );
}
