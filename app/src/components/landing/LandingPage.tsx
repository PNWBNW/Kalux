import { Footer } from "../layout/Footer";
import { Header } from "../layout/Header";
import { SkipLink } from "../layout/SkipLink";
import { CardSection } from "./CardSection";
import { Closing } from "./Closing";
import { FOOTER, LABELS, SIBLING, SIBLING_BAND, SITE, STATUS } from "./copy";
import { CostSection } from "./CostSection";
import { ForBusinesses } from "./ForBusinesses";
import { ForCustomers } from "./ForCustomers";
import { ForWorkers } from "./ForWorkers";
import { Hero } from "./Hero";
import { PrivacySection } from "./PrivacySection";
import { Questions } from "./Questions";
import { MAIN_ID, NAV_LINKS, href } from "./sections";
import { SiblingBand } from "./SiblingBand";
import { StatusLine } from "./StatusLine";

// The landing page, top to bottom, in the order of docs/LANDING_PAGE.md.
export function LandingPage() {
  const links = NAV_LINKS.map((link) => ({ label: link.label, href: href(link.to) }));
  return (
    <>
      <SkipLink to={MAIN_ID} label={LABELS.skip} />
      <Header
        links={links}
        homeHref={href("discover")}
        labels={{
          home: LABELS.home,
          nav: "Main",
          menu: LABELS.menu,
          toDark: LABELS.toDark,
          toLight: LABELS.toLight,
          state: LABELS.beingBuilt,
        }}
      />
      <main id={MAIN_ID} tabIndex={-1} className="outline-none">
        <Hero />
        <StatusLine />
        <ForWorkers />
        <ForCustomers />
        <ForBusinesses />
        <CardSection />
        <PrivacySection />
        <CostSection />
        <SiblingBand />
        <Questions />
        <Closing />
      </main>
      <Footer
        logoLabel={`${SITE.name}: ${SITE.tagline.replaceAll(" · ", ", ")}`}
        navLabel={FOOTER.navLabel}
        links={links}
        elsewhereLabel={FOOTER.elsewhereLabel}
        elsewhere={[{ label: SIBLING_BAND.link, href: SIBLING.url }]}
      >
        <p>{FOOTER.builtIn}</p>
        <p>{STATUS}</p>
      </Footer>
    </>
  );
}
