import { Eye, Globe, Hammer, Lock, ServerOff } from "lucide-react";
import { Section, titleId } from "../ui/Section";
import { LABELS, PRIVACY } from "./copy";
import { SectionIntro } from "./SectionIntro";
import { keepTogether } from "./keep_together";
import { TwoLocks } from "./TwoLocks";

// Private by default: what is public, what is yours to show and what is always private,
// then how a message is locked and where an account lives.

const LEVEL = {
  public: { Icon: Globe, edge: "border-t-tie" },
  yours: { Icon: Eye, edge: "border-t-sage" },
  private: { Icon: Lock, edge: "border-t-primary" },
} as const;

export function PrivacySection() {
  const id = "privacy";
  const { locks, noServer } = PRIVACY;
  return (
    <Section id={id} band="border-t border-line">
      <SectionIntro
        titleId={titleId(id)}
        eyebrow={PRIVACY.eyebrow}
        state={LABELS.beingBuilt}
        heading={PRIVACY.heading}
      >
        <p>{PRIVACY.text}</p>
      </SectionIntro>

      <div className="mt-12 grid gap-4 md:grid-cols-3">
        {PRIVACY.levels.map((level) => {
          const { Icon, edge } = LEVEL[level.key];
          return (
            <div key={level.key} className={`rounded-md border border-t-4 border-line bg-surface p-6 ${edge}`}>
              <h3 className="flex items-center gap-2.5 text-step-1 font-bold">
                <Icon aria-hidden="true" size={20} strokeWidth={1.75} className="shrink-0" />
                {level.title}
              </h3>
              <ul className="mt-4 flex flex-col">
                {level.items.map((item) => (
                  <li key={item} className="border-t border-line py-3 last:pb-0">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="mt-16 grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-8">
        <div className="lg:col-span-6">
          <TwoLocks {...locks.diagram} />
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          <h3 className="text-step-3 font-bold">{locks.title}</h3>
          <p className="mt-3 max-w-text text-muted">{keepTogether(locks.text)}</p>
          <p className="mt-3 max-w-text text-muted">{locks.limits}</p>
          <h3 className="mt-10 flex items-center gap-3 text-step-3 font-bold">
            <ServerOff aria-hidden="true" size={24} strokeWidth={1.75} className="shrink-0" />
            {noServer.title}
          </h3>
          <p className="mt-3 max-w-text text-muted">{noServer.text}</p>
        </div>
      </div>
      <p className="mt-12 flex items-start gap-2.5 border-t border-line pt-6 font-medium">
        <Hammer aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        {PRIVACY.smallPrint}
      </p>
    </Section>
  );
}
