import { Hammer } from "lucide-react";
import { Doors } from "../ui/Door";
import { Section, titleId } from "../ui/Section";
import { CLOSING } from "./copy";
import { DOORS, href } from "./sections";

// The close: the three doors again, smaller, and a plain line that accounts are not open.
export function Closing() {
  const id = "doors";
  const doors = DOORS.map((door) => ({ title: door.title, line: door.line, href: href(door.to) }));
  return (
    <Section id={id} band="border-t border-line bg-sunk">
      <h2 id={titleId(id)} className="text-step-4 font-extrabold">
        {CLOSING.heading}
      </h2>
      <div className="mt-8">
        <Doors doors={doors} size="small" label={CLOSING.heading} />
      </div>
      <p className="mt-6 flex items-start gap-2.5 font-medium">
        <Hammer aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        {CLOSING.note}
      </p>
    </Section>
  );
}
