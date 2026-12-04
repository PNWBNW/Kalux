import { describe, expect, it } from "vitest";
import { isName } from "./names";
import { PRODUCT_NAME } from "./product";
import {
  CLAIM_WORDS,
  FILLER_WORDS,
  PRODUCT_SOUND_ALIKES,
  RESERVED_WORDS,
  foldName,
  isLookAlike,
  isReservedName,
  lightFold,
  lookAlikeOf,
  nearFolded,
  reservedMatch,
} from "./reserved";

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

  it("the light form keeps repeated letters", () => {
    expect(lightFold("r00t")).toBe("root");
    expect(lightFold("Te-am")).toBe("team");
    expect(lightFold("rnods")).toBe("mods");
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
    for (const word of [...RESERVED_WORDS, ...CLAIM_WORDS, ...PRODUCT_SOUND_ALIKES]) {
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
    // One letter put for another inside the product's name.
    "kalvx",
    "kaiux",
    "kelux",
    "kalox",
    "katux",
    "my-ka-lux",
    "ka-lux-pro",
    "kalx-help",
    // Claim words as any part of a name, also behind "the", "sys" or "site".
    "the-admin",
    "site-admin",
    "siteadmin",
    "sysadmin",
    "theadmin",
    "verified-business",
    "verified-pro",
    "staff-only",
    "official-plumbing",
    "mod",
    "mods",
    "postmaster",
    "webmaster",
    // Names made only of reserved and filler words.
    "customer-support",
    "the-support-team",
    "support-teams",
    "trust-and-safety",
    "help-center",
    "the-team",
    "do-not-reply",
    "no-reply",
    // Whole words added to the list.
    "billing",
    "info",
    "foundation",
    "trust",
    "admins",
    "amdin",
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
    // A dropped letter does not count for words of five or six folded letters.
    "sport",
    "sport-shop",
    "walt",
    "wale",
    "amin",
    "shied",
    // Folding "root" whole gives "rot"; short words compare by the light form.
    "rot",
    "rott",
    // The product's name across a part boundary that is not one.
    "alaska-luxury-homes",
    "polka-luxe",
    "eureka-luxury-rentals",
    "osaka-lux",
    "vodka-luxury",
    "sitka-luxury-cabins",
    // Trades whose names hold a reserved word that is not a claim.
    "ace-security-services",
    "medical-billing",
    "abc-heating-systems",
    "family-support-services",
    "safety-first",
    "trust-roofing",
    "billings-plumbing",
    // One letter from a short word, or from a sound-alike, is not near.
    "calyx",
    "stuff-n-things",
    "admit-one",
    // Known gaps, kept as free on purpose (see the README): one letter put for another in a short word.
    "admim",
    "sypport",
  ])("allows %s", (name) => {
    expect(isName(name), name).toBe(true);
    expect(reservedMatch(name), name).toBeNull();
  });

  it("says which word a name stood too close to", () => {
    expect(reservedMatch("ka1ux")).toBe("kalux");
    expect(reservedMatch("adm1n")).toBe("admin");
    expect(reservedMatch("support-team")).toBe("support-team");
    expect(reservedMatch("verified-pro")).toBe("verified");
    expect(reservedMatch("alaska-kalux")).toBe("kalux");
  });

  // A doubled v reads as w when pairs are merged first ("vverify" as "werify"); with repeats kept
  // once first it reads as the word itself.
  it("refuses a claim word with a doubled letter that folds into a pair", () => {
    expect(reservedMatch("vverify")).toBe("verify");
    expect(reservedMatch("vverify-pro")).not.toBeNull();
    expect(reservedMatch("vverify-shop")).not.toBeNull();
    expect(reservedMatch("savvy-tools")).toBeNull();
    expect(reservedMatch("savvy-verify")).toBe("verify");
  });

  it("every filler word is a valid name part and is free on its own", () => {
    for (const word of FILLER_WORDS) {
      expect(/^[a-z]+$/.test(word), word).toBe(true);
      if (word.length >= 3 && !RESERVED_WORDS.includes(word)) expect(reservedMatch(word), word).toBeNull();
    }
  });
});

describe("look-alikes", () => {
  // Each kind of change, made to either name: the answer is the same both ways round.
  it.each([
    ["doubled letter", "river-works", "rivver-works"],
    ["doubled letter", "acme-plumbing", "acme-plumbbing"],
    ["doubled letter", "savvy-tools", "savy-tools"],
    ["doubled letter", "summit-roofing", "summmit-roofing"],
    ["dropped letter", "acme-plumbing", "acme-pumbing"],
    ["dropped letter", "river-works", "rivr-works"],
    ["swapped neighbours", "acme-plumbing", "acme-pulmbing"],
    ["swapped neighbours", "river-works", "rievr-works"],
    ["digit for a letter", "acme-plumbing", "acme-p1umbing"],
    ["digit for a letter", "river-works", "r1ver-works"],
    ["digit for a letter", "joes-roofing", "j0es-r00fing"],
    ["added hyphen", "river-works", "riverworks"],
    ["added hyphen", "acme-plumbing", "ac-me-plumbing"],
    ["digits added at the end", "river-works", "river-works123"],
    ["digits added at the start", "joes-roofing", "2024joes-roofing"],
    ["digits added at the end", "acme-plumbing", "acme-plumbingx1"],
  ])("%s: %s and %s look alike, both ways", (_kind, a, b) => {
    expect(isLookAlike(b, a)).toBe(true);
    expect(isLookAlike(a, b)).toBe(true);
  });

  it.each([
    ["river-works", "rover-works"],
    ["river-works", "silver-works"],
    ["river-works", "works-river"],
    ["river-works", "river-wares"],
    ["savvy-tools", "sassy-tools"],
    ["acme-plumbing", "acme-heating"],
    ["acme-plumbing", "best-plumbing"],
    ["joes-roofing", "joes-painting"],
    ["bob", "bobs"],
    ["team", "tram"],
    // A letter added to a word of four is not near, whichever name is the shorter.
    ["team", "steam"],
    ["team-a", "eam-a"],
  ])("%s and %s do not, either way", (a, b) => {
    expect(isLookAlike(b, a)).toBe(false);
    expect(isLookAlike(a, b)).toBe(false);
  });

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
    // Not found: one letter put for another outside the folds (l for i, m for n). See the README.
    ["acme-plumbing", "acme-plumblng"],
    ["joes-roofing", "joes-roofimg"],
  ])("%s and %s do not", (trusted, name) => {
    expect(isLookAlike(name, trusted)).toBe(false);
  });

  it("gives the same answer whichever name was changed", () => {
    const bases = ["river-works", "joes-roofing", "acme-plumbing", "team-a", "savvy-tools", "oak-mill", "bike-shop", "summit"];
    const changes = (n: string): string[] => [
      `${n}123`,
      `2024${n}`,
      `${n}x1`,
      `${n.slice(0, 2)}${n[1]}${n.slice(2)}`,
      n.slice(1),
      `${n.slice(0, 2)}${n.slice(3)}`,
      `${n[1]}${n[0]}${n.slice(2)}`,
      n.replaceAll("-", ""),
      n.replace("l", "1").replace("o", "0"),
    ];
    const names = bases.flatMap((b) => [b, ...changes(b)]);
    for (const a of names) for (const b of names) expect(isLookAlike(a, b), `${a} / ${b}`).toBe(isLookAlike(b, a));
  });

  it("finds which trusted name is mimicked", () => {
    expect(lookAlikeOf("acme-p1umbing", ["joes-roofing", "acme-plumbing"])).toBe("acme-plumbing");
    expect(lookAlikeOf("someone-else", ["joes-roofing", "acme-plumbing"])).toBeNull();
  });
});
