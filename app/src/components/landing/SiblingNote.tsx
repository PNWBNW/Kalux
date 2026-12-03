import { ArrowUpRight } from "lucide-react";
import { Section, titleId } from "../ui/Section";
import { SIBLING, SIBLING_NOTE } from "./copy";

// One quiet row about the sibling product, near the foot of the page: a small heading,
// a sentence and a plain link. Kalux stands alone, so this is kept light on purpose.
export function SiblingNote() {
  const id = "sibling";
  return (
    <Section id={id} band="border-t border-line" className="md:flex md:items-baseline md:gap-10">
      <h2 id={titleId(id)} className="shrink-0 text-step-1 font-bold">
        {SIBLING_NOTE.heading}
      </h2>
      <p className="mt-2 max-w-text text-muted md:mt-0">{SIBLING_NOTE.text}</p>
      <a
        href={SIBLING.url}
        rel="noopener"
        className="mt-1 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm font-medium text-primary underline-offset-4 hover:underline md:ml-auto md:mt-0"
      >
        {SIBLING_NOTE.link}
        <ArrowUpRight aria-hidden="true" size={16} strokeWidth={1.75} />
      </a>
    </Section>
  );
}
