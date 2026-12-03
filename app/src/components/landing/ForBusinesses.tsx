import { RequestList } from "../cards/RequestList";
import { CheckList } from "../ui/CheckList";
import { Section, titleId } from "../ui/Section";
import { SampleTag } from "../ui/Tag";
import { BUSINESS, LABELS, SAMPLES } from "./copy";
import { SectionIntro } from "./SectionIntro";

// For businesses: the words across the top in two columns, and under them the request
// list as a business would see it.
export function ForBusinesses() {
  const id = "business";
  const inbox = SAMPLES.inbox;
  return (
    <Section id={id} band="border-t border-line">
      <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
        <SectionIntro
          titleId={titleId(id)}
          eyebrow={BUSINESS.eyebrow}
          state={LABELS.beingBuilt}
          heading={BUSINESS.heading}
          className="lg:col-span-6"
        >
          <p>{BUSINESS.text}</p>
        </SectionIntro>
        <CheckList items={BUSINESS.points} className="lg:col-span-5 lg:col-start-8" />
      </div>
      <div role="group" aria-label={SAMPLES.inboxLabel} className="mt-12 rounded-lg bg-sunk p-3 sm:p-6 lg:p-10">
        <RequestList
          title={inbox.title}
          field={inbox.field}
          hidden={inbox.hidden}
          rows={inbox.rows}
          actions={[inbox.answer, inbox.pass]}
          tag={<SampleTag label={LABELS.sample} />}
        />
      </div>
    </Section>
  );
}
