import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// The landing-only build (KALUX_SITE=landing, app/next.config.ts) holds none of the app's pages,
// so the landing page links to none of them there; the whole site's build keeps its one link.

async function customersHtml(): Promise<string> {
  vi.resetModules();
  const { ForCustomers } = await import("./ForCustomers");
  return renderToStaticMarkup(<ForCustomers />);
}

afterEach(() => vi.unstubAllEnvs());

describe("the landing-only build", () => {
  it("leaves out the link to the directory", async () => {
    vi.stubEnv("NEXT_PUBLIC_KALUX_SITE", "landing");
    const html = await customersHtml();
    expect(html).not.toMatch(/href="\//);
    expect(html).toContain('id="customers"');
  });

  it("keeps it in the whole site's build", async () => {
    vi.stubEnv("NEXT_PUBLIC_KALUX_SITE", "full");
    expect(await customersHtml()).toContain('href="/directory/"');
  });
});
