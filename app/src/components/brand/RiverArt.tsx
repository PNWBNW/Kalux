import { EYE, FISH, STRIPE } from "./paths";
import { RIVER_SCENE, RIVER_STRIP, type RiverCut, type RiverFill } from "./river";

// The illustration: a river between its banks, in evergreen, sage and stone, with one
// salmon making its way upstream. It is not the logo: only the salmon is shared with it.
// Decoration only, so it is hidden from assistive tech. Colours come from tokens and
// follow the theme.

const FILL: Record<RiverFill, string> = {
  water: "var(--art-1)",
  far: "var(--art-2)",
  bank: "var(--logo-river)",
  near: "var(--sage)",
};

const fish = { fill: "var(--logo-fish)" };
const stripe = { fill: "var(--tie)" };
const eye = { fill: "var(--logo-eye)" };

function River({ cut, fit, className }: { cut: RiverCut; fit: string; className: string }) {
  return (
    <svg
      viewBox={cut.viewBox}
      preserveAspectRatio={fit}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {cut.shapes.map((shape) => (
        <path key={shape.d} d={shape.d} style={{ fill: FILL[shape.fill] }} />
      ))}
      <g transform={cut.salmon}>
        {FISH.map((d) => (
          <path key={d} d={d} style={fish} />
        ))}
        <path d={STRIPE} style={stripe} />
        <circle cx={EYE.cx} cy={EYE.cy} r={EYE.r} style={eye} />
      </g>
    </svg>
  );
}

// The tall cut, for the wide hero. Every shape tapers to a point at the left and runs
// off the right edge, which is where the page crops it.
export function RiverScene({ className = "" }: { className?: string }) {
  return <River cut={RIVER_SCENE} fit="xMaxYMid meet" className={className} />;
}

// The low cut, for narrow screens: the river runs off both sides of the screen.
export function RiverStrip({ className = "" }: { className?: string }) {
  return <River cut={RIVER_STRIP} fit="xMidYMid slice" className={className} />;
}

// The river edge: a band's top border drawn as one slow curve. One a page. It takes the
// colour of the band below it.
export function RiverEdge({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 96"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={`block h-12 w-full sm:h-16 lg:h-24 ${className}`}
    >
      <path d="M0 96V74C150 40 330 14 560 8C800 2 950 40 1130 58C1260 71 1360 62 1440 40V96Z" fill="currentColor" />
    </svg>
  );
}
