import { RiverEdge } from "../brand/RiverArt";
import { CardSection } from "./CardSection";
import { Closing } from "./Closing";
import { CostSection } from "./CostSection";
import { ForBusinesses } from "./ForBusinesses";
import { ForCustomers } from "./ForCustomers";
import { ForWorkers } from "./ForWorkers";
import { Hero } from "./Hero";
import { PrivacySection } from "./PrivacySection";
import { Questions } from "./Questions";
import { Shell } from "./Shell";
import { SiblingNote } from "./SiblingNote";
import { StatusLine } from "./StatusLine";

// The landing page, top to bottom, in the order of docs/design/LANDING_PAGE.md. The footer's
// top edge is the page's one river curve, drawn on the closing section's colour.
export function LandingPage() {
  return (
    <Shell footerEdge={<RiverEdge className="bg-sunk text-evergreen" />}>
      <Hero />
      <StatusLine />
      <ForWorkers />
      <ForCustomers />
      <ForBusinesses />
      <CardSection />
      <PrivacySection />
      <CostSection />
      <Questions />
      <SiblingNote />
      <Closing />
    </Shell>
  );
}
