import { KaluxCard } from "../cards/KaluxCard";
import { Section, titleId } from "../ui/Section";
import { SampleTag } from "../ui/Tag";
import { CARD, LABELS, SAMPLES } from "./copy";
import { SectionIntro } from "./SectionIntro";

// Relationships and the card: the words at the left, a sample card at the right.
export function CardSection() {
  const id = "card";
  return (
    <Section id={id} band="border-t border-line" className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-8">
      <SectionIntro
        titleId={titleId(id)}
        eyebrow={CARD.eyebrow}
        state={LABELS.beingBuilt}
        heading={CARD.heading}
        className="lg:col-span-6"
      >
        <p>{CARD.text}</p>
      </SectionIntro>
      <div role="group" aria-label={SAMPLES.cardLabel} className="lg:col-span-5 lg:col-start-8">
        <KaluxCard card={SAMPLES.card} tag={<SampleTag label={LABELS.sample} />} />
      </div>
    </Section>
  );
}
