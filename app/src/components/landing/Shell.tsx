import type { ReactNode } from "react";
import { Footer } from "../layout/Footer";
import { Header } from "../layout/Header";
import { SkipLink } from "../layout/SkipLink";
import { FOOTER, LABELS, SIBLING, SIBLING_NOTE, SITE, STATUS } from "./copy";
import { MAIN_ID, NAV_LINKS, href } from "./sections";

// What every page of the site shares: the skip link, the top bar, the main landmark and
// the footer. The links scroll to the landing page's sections; from another page, `from`
// is the landing page's path.
type Props = {
  from?: string;
  // Drawn above the footer, such as the river edge.
  footerEdge?: ReactNode;
  children: ReactNode;
};

export function Shell({ from = "", footerEdge, children }: Props) {
  const links = NAV_LINKS.map((link) => ({ label: link.label, href: href(link.to, from) }));
  return (
    <>
      <SkipLink to={MAIN_ID} label={LABELS.skip} />
      <Header
        links={links}
        homeHref={href("top", from)}
        labels={{
          home: LABELS.home,
          nav: LABELS.nav,
          menu: LABELS.menu,
          toDark: LABELS.toDark,
          toLight: LABELS.toLight,
          state: LABELS.beingBuilt,
        }}
      />
      <main id={MAIN_ID} tabIndex={-1} className="outline-none">
        {children}
      </main>
      <Footer
        logoLabel={`${SITE.name}: ${SITE.tagline.replaceAll(" · ", ", ")}`}
        navLabel={FOOTER.navLabel}
        links={links}
        elsewhereLabel={FOOTER.elsewhereLabel}
        elsewhere={[{ label: SIBLING_NOTE.link, href: SIBLING.url }]}
        edge={footerEdge}
      >
        <p>{FOOTER.builtIn}</p>
        <p>{STATUS}</p>
      </Footer>
    </>
  );
}
