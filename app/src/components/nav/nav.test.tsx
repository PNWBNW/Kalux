import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { LANDING_DIRECTORY, PLACES } from "./copy";
import { type Place, PlacesNav, currentPlace, isCurrent } from "./PlacesNav";

const SIGNED_IN: Place[] = [
  { href: "/side/", label: "Discover" },
  { href: "/jobs/", label: "Jobs" },
  { href: "/directory/", label: "Directory", also: ["/card/", "/profile/"] },
  { href: "/requests/", label: "Requests" },
  { href: "/messages/", label: "Messages" },
  { href: "/account/", label: "Profile" },
];

describe("which place is current", () => {
  it("its own path, any path under it, and the paths that belong to it", () => {
    const dir = SIGNED_IN[2]!;
    for (const path of ["/directory/", "/directory", "/directory/listing/", "/card/", "/profile/"]) expect(isCurrent(dir, path), path).toBe(true);
    for (const path of ["/", "/jobs/", "/directoryx/", "/account/"]) expect(isCurrent(dir, path), path).toBe(false);
    expect(currentPlace(SIGNED_IN, "/jobs/posting/")).toBe("/jobs/");
    expect(currentPlace(SIGNED_IN, "/start/")).toBeNull();
  });
});

describe("the places row", () => {
  const html = (pathname: string, keep = 2) => renderToStaticMarkup(<PlacesNav label="Your account" places={SIGNED_IN} pathname={pathname} keep={keep} />);

  it("from 640px every place, in order, the current one marked", () => {
    const out = html("/directory/");
    const wide = out.slice(out.indexOf("<ul"), out.indexOf("</ul>"));
    expect(wide).toContain("hidden sm:flex");
    expect(readable(wide).trim().split(/\s+/)).toEqual(["Discover", "Jobs", "Directory", "Requests", "Messages", "Profile"]);
    expect(wide.match(/aria-current="page"/g)).toHaveLength(1);
    const marked = wide.match(/<a[^>]*aria-current="page"[^>]*>([^<]*)<\/a>/);
    expect(marked?.[1]).toBe("Directory");
  });

  it("below 640px Messages and Profile stay and the others fold behind one button", () => {
    const out = html("/messages/");
    const phone = out.slice(out.indexOf("sm:hidden"));
    expect(phone).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="[^"]+"/);
    // The current page is a kept one: the button says More, and the kept link is marked.
    const button = phone.slice(phone.indexOf("<button"), phone.indexOf("</button>"));
    expect(readable(button).trim()).toBe(PLACES.more);
    expect(button).not.toContain("data-current");
    expect(phone.match(/<a[^>]*aria-current="page"[^>]*>([^<]*)<\/a>/)?.[1]).toBe("Messages");
    // The folded list is shut until the button opens it, and holds the four others.
    const list = phone.slice(phone.indexOf("<ul", phone.indexOf("</button>")));
    expect(list).toMatch(/^<ul[^>]*hidden/);
    expect(readable(list.slice(0, list.indexOf("</ul>"))).trim().split(/\s+/)).toEqual(["Discover", "Jobs", "Directory", "Requests"]);
  });

  it("names the button for the current page when that page is folded, and marks it", () => {
    const phone = html("/directory/listing/").split("sm:hidden")[1] ?? "";
    const button = phone.slice(phone.indexOf("<button"), phone.indexOf("</button>"));
    expect(button).toContain('data-current="true"');
    expect(readable(button)).toContain("Directory");
    expect(readable(button)).toContain(PLACES.moreLabel);
  });

  it("every row of places may wrap, so large text never pushes a place off the side of a phone", () => {
    for (const path of ["/messages/", "/directory/"]) {
      const out = html(path);
      const phone = out.slice(out.lastIndexOf("<div", out.indexOf("sm:hidden")));
      const row = phone.slice(0, phone.indexOf(">"));
      expect(row).toContain("sm:hidden");
      expect(row).toContain("flex-wrap");
      // The places row from 640px, the phone row's kept links: each a list that wraps.
      const lists = [...out.matchAll(/<ul class="([^"]*)"/g)].map((m) => m[1]!).filter((c) => !c.includes("absolute"));
      expect(lists).toHaveLength(2);
      for (const list of lists) expect(list).toContain("flex-wrap");
    }
  });

  it("folds nothing when every place is kept", () => {
    const out = renderToStaticMarkup(<PlacesNav label="Places" places={SIGNED_IN.slice(1, 3)} pathname="/jobs/" keep={2} />);
    expect(out).not.toContain("<button");
    expect(out).not.toContain("hidden sm:flex");
    expect(readable(out).trim().split(/\s+/)).toEqual(["Jobs", "Directory"]);
  });
});

describe("the words", () => {
  it("have no em dash and no word from fishing, and do not call the directory live", () => {
    const all = strings({ PLACES, LANDING_DIRECTORY }).join("\n");
    expect(all.includes(EM_DASH)).toBe(false);
    for (const word of FISHING) expect(word.test(all.toLowerCase()), String(word)).toBe(false);
    expect(LANDING_DIRECTORY.note).toMatch(/once the listings program is deployed/);
  });
});
