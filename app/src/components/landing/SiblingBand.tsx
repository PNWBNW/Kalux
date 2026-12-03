import { ArrowUpRight } from "lucide-react";
import { RiverEdge, RiverShape } from "../brand/RiverArt";
import { ButtonLink } from "../ui/Button";
import { SIBLING, SIBLING_BAND } from "./copy";

// The evergreen band about the sibling product. Its top edge is the page's one river curve.
export function SiblingBand() {
  const id = "sibling";
  return (
    <section id={id} aria-labelledby={`${id}-title`}>
      <RiverEdge className="text-evergreen" />
      <div className="on-evergreen relative overflow-hidden">
        <RiverShape className="pointer-events-none absolute -bottom-10 -right-24 hidden w-[44rem] text-surface md:block" />
        <div className="page relative pb-20 pt-10 lg:pb-28 lg:pt-12">
          <div aria-hidden="true" className="h-1 w-16 rounded-full bg-tie" />
          <h2 id={`${id}-title`} className="mt-6 max-w-[22ch] text-step-4 font-extrabold">
            {SIBLING_BAND.heading}
          </h2>
          <p className="mt-5 max-w-prose text-step-1 text-muted">{SIBLING_BAND.text}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            <ButtonLink href={SIBLING.url} rel="noopener" size="large">
              {SIBLING_BAND.link}
              <ArrowUpRight aria-hidden="true" size={20} strokeWidth={1.75} />
            </ButtonLink>
            <span className="text-step--1 text-muted">{SIBLING.shownUrl}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
