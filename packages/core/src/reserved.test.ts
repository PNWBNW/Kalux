import { describe, expect, it } from "vitest";
import { isName } from "./names";
import { PRODUCT_NAME } from "./product";
import { PRODUCT_SOUND_ALIKES, RESERVED_WORDS, foldName, isLookAlike, isReservedName, lookAlikeOf, nearFolded, reservedMatch } from "./reserved";

describe("foldName", () => {
  it("removes hyphens, reads digits as letters, merges look-alike pairs and repeats", () => {
    expect(foldName("ka-lux")).toBe("kalux");
    expect(foldName("ka1ux")).toBe("kalux");
    expect(foldName("adm1n", "i")).toBe("admin");
    expect(foldName("r00t")).toBe("rot");
    expect(foldName("kaaluxx")).toBe("kalux");
    expect(foldName("rnod")).toBe("mod");
    expect(foldName("vvallet")).toBe("walet");
    expect(foldName("5h13ld", "i")).toBe("shield");
  });
});

describe("nearFolded", () => {
  it("counts one letter dropped, added or swapped, for targets of five letters or more", () => {
    expect(nearFolded("kalx", "kalux")).toBe(true);
    expect(nearFolded("kaluxs", "kalux")).toBe(true);
    expect(nearFolded("aklux", "kalux")).toBe(true);
    expect(nearFolded("kalua", "kalux")).toBe(false);
    expect(nearFolded("steam", "team")).toBe(false);
    expect(nearFolded("team", "team")).toBe(true);
  });
});

describe("the reserved list", () => {
  it("starts with the product's own name", () => {
    expect(RESERVED_WORDS[0]).toBe(PRODUCT_NAME.toLowerCase());
  });

  it("reserves every word on it, and each is a valid name", () => {
    for (const word of [...RESERVED_WORDS, ...PRODUCT_SOUND_ALIKES]) {
      expect(isName(word), word).toBe(true);
      expect(isReservedName(word), word).toBe(true);
    }
  });

  it.each([
    "kalux",
    "kalux1",
    "1kalux",
    "ka1ux",
    "ka-lux",
    "kaalux",
    "kalx",
    "kaulx",
    "kalux-support",
    "kalux-team",
    "my-kalux",
    "thekalux",
    "ka1ux-help",
    "calux",
    "calux-support",
    "kaluks",
    "hewn",
    "hevvn",
    "h3wn",
    "admin",
    "adm1n",
    "admin1",
    "admins",
    "a-dmin",
    "administrator",
    "supp0rt",
    "support2",
    "help",
    "he1p",
    "helpdesk",
    "0fficial",
    "offic1al",
    "security",
    "team",
    "t3am",
    "te-am",
    "staff",
    "5taff",
    "moderator",
    "system",
    "root",
    "r00t",
    "wallet",
    "shield",
    "aleo",
    "a1eo",
    "support-team",
    "admin-help",
    "official-support",
    "verified",
    "noreply",
  ])("refuses %s", (name) => {
    expect(isName(name), name).toBe(true);
    expect(isReservedName(name), name).toBe(true);
  });

  it.each([
    "joes-plumbing",
    "steam-cleaning",
    "hand-hewn-tables",
    "kalua-pig-roast",
    "kalua",
    "teamster-moving",
    "helper-bees",
    "root-and-branch",
    "rooted",
    "mystaff-cafe",
    "sunrise-roofing",
    "acme",
    "shielded-fencing",
    "wallets-and-bags",
    "bling",
  ])("allows %s", (name) => {
    expect(isName(name), name).toBe(true);
    expect(reservedMatch(name), name).toBeNull();
  });

  it("says which word a name stood too close to", () => {
    expect(reservedMatch("ka1ux")).toBe("kalux");
    expect(reservedMatch("adm1n")).toBe("admin");
    expect(reservedMatch("support-team")).toBe("support-team");
  });
});

describe("look-alikes", () => {
  it.each([
    ["acme-plumbing", "acme-p1umbing"],
    ["acme-plumbing", "acmeplumbing"],
    ["acme-plumbing", "ac-me-plumbing"],
    ["acme-plumbing", "acme-plumbbing"],
    ["acme-plumbing", "acme-pumbing"],
    ["acme-plumbing", "acme-pulmbing"],
    ["acme-plumbing", "acme-plumbing1"],
    ["acme-plumbing", "4cme-plumbing"],
    ["joes-roofing", "j0es-r00fing"],
    ["modern-homes", "rnodern-homes"],
  ])("%s and %s look alike", (trusted, name) => {
    expect(isLookAlike(name, trusted)).toBe(true);
  });

  it.each([
    ["acme-plumbing", "acme-plumbing"],
    ["acme-plumbing", "acme-heating"],
    ["acme-plumbing", "best-plumbing"],
    ["joes-roofing", "joes-painting"],
    ["bob", "bobs"],
    ["team", "steam"],
    ["acme-plumbing", "plumbing-acme"],
    // Not caught: one letter put for another outside the folds (l for i, m for n). See the README.
    ["acme-plumbing", "acme-plumblng"],
    ["joes-roofing", "joes-roofimg"],
  ])("%s and %s do not", (trusted, name) => {
    expect(isLookAlike(name, trusted)).toBe(false);
  });

  it("finds which trusted name is mimicked", () => {
    expect(lookAlikeOf("acme-p1umbing", ["joes-roofing", "acme-plumbing"])).toBe("acme-plumbing");
    expect(lookAlikeOf("someone-else", ["joes-roofing", "acme-plumbing"])).toBeNull();
  });
});
