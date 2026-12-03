import { RiverScene, RiverStrip } from "../brand/RiverArt";
import { Doors } from "../ui/Door";
import { StateTag } from "../ui/Tag";
import { HERO, LABELS } from "./copy";
import { DOORS, href } from "./sections";

// The top of the page: what Kalux is, and the three doors. The river is drawn at the
// right on a wide screen. On a narrow one the words and the doors come first and the
// river runs across the foot of the section.
export function Hero() {
  const id = "top";
  const doors = DOORS.map((door) => ({ title: door.title, line: door.line, href: href(door.to) }));
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="relative overflow-hidden">
      <RiverScene className="pointer-events-none absolute right-0 top-10 hidden aspect-3/2 w-1/2 lg:block" />
      <div className="page relative pt-8 lg:grid lg:min-h-112 lg:grid-cols-12 lg:items-center lg:pt-14">
        <div className="lg:col-span-6">
          <div className="flex flex-wrap items-center gap-3">
            <p className="eyebrow">{HERO.eyebrow}</p>
            <StateTag label={LABELS.beingBuilt} className="sm:hidden" />
          </div>
          <h1 id={`${id}-title`} className="mt-4 text-step-5 font-extrabold">
            {HERO.headline}
          </h1>
          <p className="mt-6 max-w-text text-step-1 text-muted">{HERO.support}</p>
        </div>
      </div>
      <div className="page relative pb-10 pt-8 lg:pb-16 lg:pt-12">
        <Doors doors={doors} label={HERO.doorsLabel} />
      </div>
      <RiverStrip className="block h-30 w-full md:h-44 lg:hidden" />
    </section>
  );
}
