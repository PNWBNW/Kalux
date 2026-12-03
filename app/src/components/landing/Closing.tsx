import { Doors } from "../ui/Door";
import { Section, titleId } from "../ui/Section";
import { CLOSING } from "./copy";
import { DOORS, href } from "./sections";

// The close. There is nothing to join yet, so the page ends by saying so in its last
// heading. The three doors under it, smaller, lead back to what is planned for each
// kind of visitor.
export function Closing() {
  const id = "closing";
  const doors = DOORS.map((door) => ({ title: door.title, line: door.line, href: href(door.to) }));
  return (
    <Section id={id} band="border-t border-line bg-sunk">
      <h2 id={titleId(id)} className="text-step-4 font-extrabold">
        {CLOSING.heading}
      </h2>
      <p className="mt-4 max-w-lead text-step-1">{CLOSING.text}</p>
      <div className="mt-8">
        <Doors doors={doors} size="small" label={CLOSING.doorsLabel} />
      </div>
    </Section>
  );
}
