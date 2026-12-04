import { Fragment, type ReactNode } from "react";

// Terms that must not break across lines. A browser may wrap at a hyphen, so on a phone
// "ML-KEM-768" could end one line with "ML-KEM-" and start the next with "768". Each term is
// set in a span that does not wrap; the text itself, hyphens included, is unchanged.
export const UNBROKEN_TERMS = ["ML-KEM-768", "P-256"] as const;

const SPLIT = new RegExp(`(${UNBROKEN_TERMS.map((term) => term.replace(/[-]/g, "\\-")).join("|")})`);

export function keepTogether(text: string): ReactNode {
  const parts = text.split(SPLIT);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
