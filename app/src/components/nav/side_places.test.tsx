// The places each door reaches beyond the top bar: job offers, reviews, credentials and the mark,
// which before were reached only from panels in a conversation. Each door's own page links them,
// a business and a person see different ones, and every link is a route of the app.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Role } from "@kalux/vault";
import { EM_DASH, FISHING } from "../copy_rules";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => "/side/" }));

const { SIDE_PLACES, SideFor } = await import("../app/SidePage");

const routes = fileURLToPath(new URL("../../app/(app)", import.meta.url));
const isRoute = (href: string) => existsSync(join(routes, href, "page.tsx"));
/** The links a door's page draws. Next's Link drops the trailing slash; the paths are written with it. */
const hrefs = (role: Role) =>
  [...renderToStaticMarkup(<SideFor role={role} field="none" />).matchAll(/href="([^"]+)"/g)].map((m) => {
    const href = m[1] as string;
    return href.endsWith("/") ? href : `${href}/`;
  });

describe("each door's own page links the places beyond the top bar", () => {
  it("a worker: its credentials, job offers and reviews; nothing a business does", () => {
    const h = hrefs("worker");
    for (const p of ["/credentials/", "/offers/", "/reviews/"]) expect(h, p).toContain(p);
    for (const p of ["/credentials/vouched/", "/credentials/check/", "/mark/"]) expect(h, p).not.toContain(p);
  });

  it("a customer: job offers and reviews", () => {
    const h = hrefs("customer");
    for (const p of ["/offers/", "/reviews/"]) expect(h, p).toContain(p);
    for (const p of ["/credentials/", "/credentials/vouched/", "/mark/"]) expect(h, p).not.toContain(p);
  });

  it("a business: job offers, reviews, the credentials it vouched, checking one, and its mark", () => {
    const h = hrefs("business");
    for (const p of ["/offers/", "/reviews/", "/credentials/vouched/", "/credentials/check/", "/mark/"]) expect(h, p).toContain(p);
    expect(h).not.toContain("/credentials/");
  });

  it("every link on every door's page is a route, and each place is linked once", () => {
    for (const role of ["worker", "customer", "business"] as const) {
      for (const href of hrefs(role)) expect(isRoute(href), `${role}: ${href}`).toBe(true);
      const places = SIDE_PLACES[role].map((p) => p.href);
      expect(new Set(places).size, role).toBe(places.length);
      for (const p of places) expect(hrefs(role).filter((h) => h === p), `${role}: ${p}`).toHaveLength(1);
    }
  });

  it("the words follow the voice rules and never say verified", () => {
    for (const role of ["worker", "customer", "business"] as const)
      for (const { label } of SIDE_PLACES[role]) {
        expect(label.includes(EM_DASH), label).toBe(false);
        for (const f of FISHING) expect(f.test(label.toLowerCase()), label).toBe(false);
        expect(/\bverified\b/i.test(label), label).toBe(false);
      }
  });
});
