import { RiverArt } from "../brand/RiverArt";
import { Doors } from "../ui/Door";
import { StateTag } from "../ui/Tag";
import { HERO, LABELS } from "./copy";
import { DOORS, href } from "./sections";

// The top of the page: what Kalux is, and the three doors.
export function Hero() {
  const doors = DOORS.map((door) => ({ title: door.title, line: door.line, href: href(door.to) }));
  return (
    <section id="discover" aria-labelledby="discover-title" className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="ml-auto w-[72%] pt-4 sm:w-[56%] lg:absolute lg:right-0 lg:top-12 lg:w-1/2 lg:pt-0"
      >
        <RiverArt className="block aspect-[325/170] w-full" />
      </div>
      <div className="page pt-6 lg:grid lg:min-h-[28rem] lg:grid-cols-12 lg:items-center lg:pt-14">
        <div className="lg:col-span-6">
          <div className="flex flex-wrap items-center gap-3">
            <p className="eyebrow">{HERO.eyebrow}</p>
            <StateTag label={LABELS.beingBuilt} className="sm:hidden" />
          </div>
          <h1 id="discover-title" className="mt-4 text-step-5 font-extrabold">
            {HERO.headline}
          </h1>
          <p className="mt-6 max-w-[34rem] text-step-1 text-muted">{HERO.support}</p>
        </div>
      </div>
      <div className="page pb-12 pt-10 lg:pb-20 lg:pt-14">
        <Doors doors={doors} label={HERO.doorsLabel} />
      </div>
    </section>
  );
}
