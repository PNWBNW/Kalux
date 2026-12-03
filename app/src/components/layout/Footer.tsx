import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { LogoStacked } from "../brand/Logo";

// The page's foot, on the evergreen surface: the full logo, the page's links, the way
// out to the sibling product, and a closing line.

export type FooterLink = { label: string; href: string };

type Props = {
  logoLabel: string;
  navLabel: string;
  links: readonly FooterLink[];
  elsewhereLabel: string;
  elsewhere: readonly FooterLink[];
  // Drawn above the evergreen surface, such as the river edge. Decoration only.
  edge?: ReactNode;
  children: ReactNode;
};

const LINK =
  "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-sm text-text underline-offset-4 hover:underline";

export function Footer({ logoLabel, navLabel, links, elsewhereLabel, elsewhere, edge, children }: Props) {
  return (
    <footer>
      {edge}
      <div className="on-evergreen">
        <div className="page grid gap-x-8 gap-y-10 py-14 md:grid-cols-12 md:py-16">
          <div className="md:col-span-4">
            <LogoStacked label={logoLabel} className="h-auto w-48" />
          </div>
          <nav aria-label={navLabel} className="md:col-span-5">
            <h2 className="eyebrow font-sans">{navLabel}</h2>
            <ul className="mt-2 grid grid-cols-2 gap-x-6">
              {links.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className={LINK}>
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="md:col-span-3">
            <h2 className="eyebrow font-sans">{elsewhereLabel}</h2>
            <ul className="mt-2">
              {elsewhere.map((link) => (
                <li key={link.label}>
                  <a href={link.href} rel="noopener" className={LINK}>
                    {link.label}
                    <ArrowUpRight aria-hidden="true" size={16} strokeWidth={1.75} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="page flex flex-col gap-1 py-6 text-step--1 text-muted sm:flex-row sm:justify-between sm:gap-6 [&>p]:max-w-md">
            {children}
          </div>
        </div>
      </div>
    </footer>
  );
}
