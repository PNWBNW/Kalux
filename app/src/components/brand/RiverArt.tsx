import { EYE, FISH, RIVER, STRIPE } from "./paths";

// The illustration: the logo's river shapes, large and cropped, in evergreen, sage and
// stone, with one salmon and its stripe. Decoration only, so it is hidden from
// assistive tech. Colours come from tokens and follow the theme.

const evergreen = { fill: "var(--logo-river)" };
const sage = { fill: "var(--sage)" };
const stone = { fill: "var(--art-1)" };
const mist = { fill: "var(--art-2)" };
const fish = { fill: "var(--logo-fish)" };
const stripe = { fill: "var(--tie)" };

const [CREST, WAVE] = RIVER;

// The hero picture. Everything is drawn inside the box at the left, top and bottom; the
// back shapes run past the right edge, which is where the page crops them.
export function RiverArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="-20 4 325 170" aria-hidden="true" focusable="false" className={className}>
      <path d={WAVE} style={stone} transform="translate(-78 -92) scale(2.05)" />
      <path d={CREST} style={mist} transform="translate(-112 -22) scale(1.75)" />
      <path d={WAVE} style={sage} transform="translate(124 22) scale(1.3)" />
      <path d={CREST} style={evergreen} />
      <path d={WAVE} style={evergreen} />
      {FISH.map((d) => (
        <path key={d} d={d} style={fish} />
      ))}
      <path d={STRIPE} style={stripe} />
      <circle cx={EYE.cx} cy={EYE.cy} r={EYE.r} fill="#fff" />
    </svg>
  );
}

// A single river shape, for a quiet corner of a band.
export function RiverShape({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="30 50 164 64" aria-hidden="true" focusable="false" className={className}>
      <path d={WAVE} fill="currentColor" />
    </svg>
  );
}

// The river edge: a band's top border drawn as one slow curve, after the wave in the
// logo. One a page. It takes the colour of the band below it.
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
