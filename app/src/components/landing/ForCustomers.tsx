import { BusinessCard } from "../cards/BusinessCard";
import { RequestCard } from "../cards/RequestCard";
import { CheckList } from "../ui/CheckList";
import { Section, titleId } from "../ui/Section";
import { SampleTag } from "../ui/Tag";
import { CUSTOMERS, LABELS, SAMPLES } from "./copy";
import { SectionIntro } from "./SectionIntro";

// For customers: a sample listing and a sample request at the left, the words at the
// right. On a phone the words come first.
export function ForCustomers() {
  const id = "customers";
  return (
    <Section id={id} band="border-t border-line" className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-8">
      <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
        <SectionIntro
          titleId={titleId(id)}
          eyebrow={CUSTOMERS.eyebrow}
          state={LABELS.beingBuilt}
          heading={CUSTOMERS.heading}
        >
          <p>{CUSTOMERS.text}</p>
        </SectionIntro>
        <CheckList items={CUSTOMERS.points} className="mt-8" />
      </div>
      <div className="flex flex-col gap-4 lg:order-1 lg:col-span-6">
        <div role="group" aria-label={SAMPLES.listingLabel} className="lg:mr-16">
          <BusinessCard listing={SAMPLES.listing} tag={<SampleTag label={LABELS.sample} />} />
        </div>
        <div id="requests" role="group" aria-label={SAMPLES.requestLabel} className="scroll-mt-4 lg:ml-16">
          <RequestCard request={SAMPLES.request} tag={<SampleTag label={LABELS.sample} />} />
        </div>
      </div>
    </Section>
  );
}
