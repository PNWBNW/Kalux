import { Section, titleId } from "../ui/Section";
import { StateTag } from "../ui/Tag";
import { COST, LABELS } from "./copy";

// What it costs: the heading at the left, the words and a short list at the right.
export function CostSection() {
  const id = "cost";
  return (
    <Section id={id} band="border-t border-line" className="grid gap-8 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <StateTag label={LABELS.beingBuilt} />
        <h2 id={titleId(id)} className="mt-4 text-step-4 font-extrabold">
          {COST.heading}
        </h2>
      </div>
      <div className="lg:col-span-7 lg:col-start-6">
        <p className="max-w-prose text-step-1 text-muted">{COST.text}</p>
        <dl className="mt-8 border-t border-line">
          {COST.rows.map((row) => (
            <div key={row.who} className="flex flex-col gap-1 border-b border-line py-4 sm:flex-row sm:justify-between sm:gap-8">
              <dt className="font-semibold">{row.who}</dt>
              <dd className="text-muted sm:text-right">{row.what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
