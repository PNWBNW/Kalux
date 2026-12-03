import { EYE, FISH, RIVER, STRIPE, TAGLINE, WORD } from "./paths";

// The logo, drawn from the traced paths. Its colours are the --logo-* tokens, so it
// follows the surface it sits on (cream, navy or evergreen) with no second file.
// The stripe is the tie colour and the eye is white on every surface (brand/README.md).

const river = { fill: "var(--logo-river)" };
const fish = { fill: "var(--logo-fish)" };
const word = { fill: "var(--logo-word)" };
const tag = { fill: "var(--logo-tag)" };
const stripe = { fill: "var(--tie)" };
const eye = { fill: "var(--logo-eye)" };

function MarkShapes() {
  return (
    <>
      {RIVER.map((d) => (
        <path key={d} d={d} style={river} />
      ))}
      {FISH.map((d) => (
        <path key={d} d={d} style={fish} />
      ))}
      <path d={STRIPE} style={stripe} />
      <circle cx={EYE.cx} cy={EYE.cy} r={EYE.r} style={eye} />
    </>
  );
}

type Props = {
  className?: string;
  // The name read out for the image. Leave it out when the logo sits inside a link or
  // a heading that already has a name; the image is then hidden from assistive tech.
  label?: string;
};

function a11y(label: string | undefined) {
  return label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
}

// The mark alone: two river shapes and the salmon.
export function Mark({ className, label }: Props) {
  return (
    <svg viewBox="28 18 262 97" className={className} {...a11y(label)}>
      <MarkShapes />
    </svg>
  );
}

// The mark beside the wordmark, for a bar where height is short.
export function LogoRow({ className, label }: Props) {
  // The wordmark is moved up beside the mark at 60% of its drawn size, centred on the mark.
  return (
    <svg viewBox="28 18 440 97" className={className} {...a11y(label)}>
      <MarkShapes />
      <path d={WORD} style={word} transform="translate(276 -26) scale(0.6)" />
    </svg>
  );
}

// The full logo: mark, wordmark and tagline, stacked as it was drawn.
export function LogoStacked({ className, label }: Props) {
  return (
    <svg viewBox="24 14 299 200" className={className} {...a11y(label)}>
      <MarkShapes />
      <path d={WORD} style={word} />
      <path d={TAGLINE} style={tag} />
    </svg>
  );
}
