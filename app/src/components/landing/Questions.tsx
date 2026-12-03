import { Plus } from "lucide-react";
import { Section, titleId } from "../ui/Section";
import { StateTag } from "../ui/Tag";
import { LABELS, QUESTIONS } from "./copy";

// Questions and answers. Each one is a native details element, so it opens with the
// keyboard and needs no script. The answers describe what is planned, so the section
// carries the same tag as the ones above it.
export function Questions() {
  const id = "questions";
  return (
    <Section id={id} band="border-t border-line" className="grid gap-8 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <div className="lg:sticky lg:top-28">
          <StateTag label={LABELS.beingBuilt} />
          <h2 id={titleId(id)} className="mt-4 text-step-4 font-extrabold">
            {QUESTIONS.heading}
          </h2>
        </div>
      </div>
      <div className="border-t border-line lg:col-span-7 lg:col-start-6">
        {QUESTIONS.items.map((item) => (
          <details key={item.q} className="group border-b border-line">
            <summary className="-mx-2 flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm px-2 py-3 text-step-1 font-semibold [&::-webkit-details-marker]:hidden">
              {item.q}
              <Plus
                aria-hidden="true"
                size={20}
                strokeWidth={1.75}
                className="shrink-0 text-primary transition-transform group-open:rotate-45"
              />
            </summary>
            <p className="max-w-text pb-6 text-muted">{item.a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
