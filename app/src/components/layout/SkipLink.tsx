"use client";

import type { MouseEvent } from "react";

// The first thing the Tab key reaches: a link past the top bar to the page's content.
// It stays off screen until it has focus. With script running it moves focus without touching the
// address: on the app's pages the part after "#" names what the page shows (a posting, a
// conversation), and "#main" there would replace it. Without script it is a plain link to "#main".
export function SkipLink({ to, label }: { to: string; label: string }) {
  function skip(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(to);
    if (target === null) return;
    event.preventDefault();
    target.focus();
    target.scrollIntoView({ block: "start" });
  }
  return (
    <a href={`#${to}`} onClick={skip} className="skip-link">
      {label}
    </a>
  );
}
