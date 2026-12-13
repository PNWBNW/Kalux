import { describe, expect, it } from "vitest";
import { BUSINESS_SECTORS } from "./business_list";
import {
  BUSINESS_IMPOSTOR_SUFFIXES,
  DEFAULT_RESERVATION_BATCH,
  businessForms,
  businessMatch,
  businessNameCounts,
  businessReservationOrder,
  droppedBusinessForms,
  isBusinessName,
  nameRefusal,
  reservationBatches,
  reservedBusinessNames,
} from "./business_names";
import { isName } from "./names";
import { RESERVED_WORDS, reservedMatch } from "./reserved";

// Ordinary small-business names that must stay free. Many share a word with a famous brand
// ("apple-orchard-farm", "delta-plumbing", "shell-beach-cafe"): a bare brand word is kept only
// as the whole name, so an honest addition leaves it free.
const FAIR_NAMES = [
  "apple-orchard-farm", "target-practice-range", "delta-plumbing", "shell-beach-cafe", "amazon-river-tours",
  "apple-valley-dental", "big-apple-bagels", "pineapple-express-tacos", "crab-apple-bakery",
  "golden-delta-farms", "delta-dental-care", "mississippi-delta-blues", "river-delta-kayaks",
  "sea-shell-crafts", "shell-creek-farm", "nutshell-books", "seashell-motel", "amazon-parrot-rescue",
  "amazonia-coffee", "target-roofing", "bullseye-target-supply", "chase-landscaping",
  "paper-chase-print-shop", "chase-street-tavern", "visa-immigration-law", "square-one-pizza",
  "town-square-books", "times-square-deli", "stripe-auto-detailing", "pinstripe-barbers",
  "red-stripe-painting", "block-party-rentals", "city-block-realty", "discover-scuba",
  "oracle-tarot-reading", "adobe-brick-homes", "adobe-construction", "indeed-cleaning",
  "monster-truck-repair", "cookie-monster-bakery", "rover-dog-walking", "seek-and-find-tutoring",
  "thumbtack-crafts", "handshake-consulting", "dice-board-game-cafe", "gusto-italian-kitchen",
  "sage-and-thyme-catering", "sage-hill-hr-consulting", "workday-lunch-cafe", "frontier-fencing",
  "frontier-trading-post", "spectrum-painting", "sprint-courier", "orange-grove-farm", "sky-high-roofing",
  "big-sky-ranch", "optimum-fitness", "claro-language-school", "cricket-pub", "dish-and-spoon-diner",
  "visible-signs", "rogers-hardware", "mobil-home-repair", "coke-oven-bbq", "corona-tire-shop",
  "dominos-game-club", "subway-sandwich-art", "wendys-flower-shop", "dennys-auto-body", "macys-hair-studio",
  "kohls-farm-stand", "lowes-family-dental", "sears-plumbing", "dillards-barn", "staples-and-nails-hardware",
  "michaels-landscaping", "marshalls-moving", "boots-and-saddles", "argos-pet-supplies",
  "burlington-coat-repair", "hollister-surf-school", "lawson-electric", "whole-foods-kitchen",
  "dollar-tree-nursery", "tractor-supply-repair", "olive-garden-nursery", "papa-johns-tacos",
  "best-buy-auto-sales", "best-buy-furniture", "family-dollar-savers", "american-eagle-roofing",
  "trader-joes-guitars", "four-seasons-landscaping", "four-seasons-heating", "greyhound-rescue",
  "carnival-games-rentals", "kayak-rentals", "hilton-head-tours", "hyatt-street-bakery",
  "marriott-family-farm", "wyndham-orchard", "radisson-street-deli", "best-western-wear", "alamo-cleaners",
  "enterprise-plumbing", "starship-enterprise-toys", "tesla-electric", "tesla-coil-labs", "lincoln-tire",
  "lincoln-park-dental", "ford-family-farm", "dodge-city-saddlery", "jeep-tour-company",
  "jaguar-martial-arts", "cadillac-ranch-bbq", "caterpillar-daycare", "bentley-tailors", "mercedes-cleaners",
  "mclaren-plumbing", "lucid-dreams-yoga", "forbes-hardware", "marvel-cleaning", "pandora-jewelry-repair",
  "paramount-roofing", "peacock-flower-farm", "vogue-hair-salon", "progressive-dental", "nationwide-movers",
  "allstate-plumbing", "all-state-roofing", "farmers-insurance-agency", "liberty-mutual-aid-society",
  "prudential-planning", "travelers-rest-inn", "the-hartford-deli", "kaiser-bakery", "lemonade-stand-co",
  "state-farm-road-stand", "garden-state-farm-market", "bain-marie-catering", "kearney-auto",
  "abbott-cleaners", "baxter-plumbing", "lilly-flower-shop", "berkshire-orchards", "chevron-paving",
  "waste-management-solutions", "shell-oil-change", "mobil-detailing", "olympics-gym",
  "super-bowl-sports-bar", "wimbledon-tennis-club", "amnesty-law", "goodwill-hunting-tours",
  "rotary-engine-shop", "ally-fitness", "goldman-dental", "state-street-deli", "first-citizens-church",
  "first-horizon-church", "acorns-daycare", "betterment-coaching", "blackrock-quarry", "black-rock-cafe",
  "blackstone-griddle-cafe", "bridgewater-pool-supply", "citadel-security-services", "fidelity-roofing",
  "morningstar-bakery", "robin-hood-archery", "robinhood-pub", "stash-storage-units", "vanguard-roofing",
  "affirm-counseling", "braintree-landscaping", "clover-cleaning", "plaid-pajama-boutique",
  "wise-owl-tutoring", "avalanche-snow-removal", "circle-k9-training", "cosmos-pizza", "exodus-moving",
  "gemini-twins-salon", "ledger-bookkeeping", "optimism-coaching", "phantom-paintball",
  "polygon-construction", "ripple-pools", "stellar-cleaning", "uphold-law", "acer-tree-nursery",
  "alibaba-kebab", "ali-baba-kebab", "alphabet-preschool", "android-repair-shop", "blizzard-snow-plowing",
  "cisco-tacos", "discord-music-school", "intel-security-group", "messenger-courier", "meta-yoga",
  "notion-sewing", "outlook-farm", "red-hat-society", "slack-key-guitar", "snap-fitness-gym",
  "snowflake-bakery", "telegram-books", "yahoo-saloon", "zoom-car-wash", "glass-door-repair",
  "glassdoor-repair", "dice-and-slice", "seek-ministries", "rover-cafe", "sage-bakery", "workday-coffee",
  "caixa-tea-house", "tangerine-salon", "halifax-movers", "claro-cleaning", "frontier-dental",
  "optimum-pest-control", "orange-county-roofing", "sky-blue-pools", "spectrum-autism-center",
  "sprint-car-racing", "visible-difference-salon", "rogers-family-farm", "acme-plumbing", "joes-roofing",
  "river-works", "sunrise-bakery", "hometown-hardware", "chase-the-sun-tours", "target-tutoring",
  "delta-hr-consulting", "apple-pie-bakery", "appleseed-learning", "snapple-farms", "grapple-climbing-gym",
  "visalia-auto", "visage-salon", "discovery-kids-school", "goggles-optometry", "paypath-consulting",
  "venom-tattoo", "nestled-inn", "oracle-ridge-winery", "east-hampton-inn", "circle-k-ranch",
  "one-main-street-cafe", "rocket-pool-cleaning", "next-door-cafe", "fresh-works-bakery",
  "kick-starter-fitness", "home-goods-outlet", "on-deck-decking", "get-around-tours", "double-tree-farm",
  "asahi-sushi", "caseys-pub", "home-office-furniture", "toast-and-jam-cafe", "swish-car-wash",
  "tabby-cat-rescue", "cielo-restaurant", "base-camp-outfitters", "ice-cream-parlor", "mars-bar-grill",
  "steam-cleaning-pros", "signal-electric", "atlas-moving", "sterling-silver-jewelry", "greenhouse-nursery",
  "remote-tutoring", "zip-line-adventures", "corona-del-mar-dental", "ford-river-cabins",
  "ups-and-downs-yoga", "abc-inc", "abc-learning-center", "the-target", "delta-services", "chase-services",
  "apple-team", "shell-team", "global-payments-consulting", "sun-country-pools", "mandarin-oriental-cuisine",
  "party-city-rentals", "meals-on-wheels-of-springfield", "harbor-freight-lines", "energy-transfer-solar",
  "the-guardian-security", "tropicana-juice-bar", "grayscale-photography", "yearn-coaching",
  "electrum-jewelry", "injective-molding-co", "tinder-and-flint", "docker-street-pub", "bluesky-pools",
  "nextdoor-neighbors-realty", "freshworks-juice", "workable-solutions", "overstock-furniture-outlet",
  "decathlon-running-club", "cadbury-lane-cafe", "fandango-dance-studio", "globo-tacos", "le-monde-bistro",
  "amica-pizzeria", "getaround-bikes", "holland-america-imports", "goodyear-family-dental",
  "carlyle-hotel-bar", "fitch-family-farm", "jefferies-catering", "schroders-bakery", "avanza-tutoring",
  "angel-one-salon", "legal-and-general-services", "personal-capital-planning", "concur-legal",
  "sofort-bakery", "tabby-and-tom", "cielo-azul-cafe", "brookfield-dental", "toast-bakery",
  "swish-basketball-camp", "pix-photo-studio", "mars-hill-coffee", "maple-street-bakery", "the-candle-shoppe", "automatic-transmission-repair",
  "blue-ridge-plumbing", "sunset-auto-repair", "golden-gate-tailors", "river-bend-farm",
  // Words that begin or end with an impostor word, around a short form or a letter that reads as a digit.
  "helping", "misprize", "helping-hands-cleaning",
  // Trades that work on a brand's goods or know its rules: a trade word lets them name the brand.
  "toyota-repair", "honda-specialist", "porsche-repair", "rolex-repair", "iphone-repair", "samsung-repair",
  "shopify-developer", "quickbooks-bookkeeping", "google-ads-agency", "medicare-advisors",
  "medicaid-planning-law", "social-security-lawyer", "samsung-repair-center", "bmw-parts-dealer",
  // Brands that are also ordinary words, places, breeds or surnames ("~" in the list).
  "visa-services", "us-visa-services", "polka-dot-boutique", "solana-beach-surf", "shiba-inu-rescue",
  "cardano-farms", "merrill-construction", "schwab-roofing", "ferrari-pizzeria", "bosch-electric",
  "heinz-bakery", "dupont-dental", "philips-hardware", "santander-cafe", "lloyds-farm", "barclays-pub",
  "michelin-star-bistro", "signal-hill-cafe", "bumble-bee-daycare", "siemens-family-farm",
  // Brands outside the sectors impostors use are not read out of the parts of a longer name.
  "costco-crossing", "game-stop-cafe", "liberty-tax-prep", "dior-bridal", "gucci-nails",
  // A security guard firm or a courier named after an ordinary-word brand: one service word is not enough.
  "delta-security", "delta-delivery", "citadel-security-services",
];

// Names that pose as a business of the list: refused by the app (business_names.ts or reserved.ts).
const IMPOSTOR_NAMES = [
  "chase", "chase-support", "chasesupport", "chase-help", "chase-bank-help", "chase-customer-support",
  "official-chase", "paypal", "paypa1", "pay-pal-help", "paypal-refunds", "paypalrefunds", "paypal-billing",
  "my-paypal", "amazon-jobs", "amazon-careers", "amaz0n", "arnazon", "amazon-hr", "coinbase-wallet-help",
  "coinbase-pro", "coin-base", "metamask-recovery", "metamask", "rnetamask", "binance-support",
  "binance-us-help", "walmart-hiring", "wal-mart-careers", "micorsoft",
  "microsoft-support", "rnicrosoft", "linkedln", "linkedin-jobs", "apple-support", "app1e", "apple-help",
  "applepayhelp", "icloud-help", "google-verify", "g00gle", "goog1e-pay", "netflix-billing", "netf1ix",
  "usps-delivery-help", "usps-help", "fedex-support", "dhl-support", "ups-help", "irs-refund",
  "irs-payments", "delta-support", "delta-careers", "target-jobs", "indeed-jobs", "indeed-hiring",
  "ziprecruiter-hr", "upwork-pay", "adp-payroll", "paychex-support", "venmo-help", "venmo-support",
  "zelle-pay", "cashapp-support", "cash-app-refund", "wells-fargo-alerts", "wellsfargo-help",
  "bank0famerica", "bank-of-america-help", "verizon-billing", "att-support", "tmobile-help", "t-mobile-pay",
  "trust-wallet-help", "ledger-support", "phantom-wallet", "kraken-support", "geico-claims",
  "stripe-support", "square-pay", "shopify-help", "airbnb-host-help", "uber-support", "doordash-pay",
  "instagram-verify", "facebook-security", "whatsapp-help", "tiktok-official", "youtube-partner",
  "x-corp-support", "chatgpt-plus", "openai-hiring", "starbucks-careers", "mcdonalds-jobs", "usaa-help",
  "navy-federal-help", "fidelity-support", "vanguard-help", "robinhood-support", "schwab-help",
  "etrade-login", "social-security-help", "ssa-help", "medicare-help", "fbi-help", "hmrc-refund",
  "dvla-help", "canada-post-help", "royal-mail-help", "aleo-foundation-help", "usdcx", "leo-wallet-help",
  "puzzle-wallet", "coinbase", "coinbasesupport", "usps-tracking", "walmart-online", "okta-login",
  "geeksquad-support", "geek-squad-refund", "teamviewer-support", "credit-karma-help", "zomato-careers",
  "sbi-support", "dhl-delivery", "ups-tracking", "fedex-delivery", "amazon-prime-help",
  "prime-video-billing", "binance-official", "official-paypal", "support-coinbase", "login-chase",
  "zelle-payments", "cashapp-refund", "bank-of-america-alerts", "chase-careers", "target-careers",
  "delta-hiring", "shell-careers", "usdcx-support", "aleo-support", "shield-wallet-help", "leo-wallet",
  "fox-wallet-support",
  // A short form written together with strong words after it.
  "irsrefund", "uspshelp", "hsbcsupport", "dhlsupport", "citisupport", "hmrcrefund", "upsjobs", "hpsupport",
  "bofalogin", "sbiverify",
  // A short form with service words as whole parts.
  "irs-tax-refund", "irs-gov", "usps-package",
  // Words scams use beside a brand that is also an ordinary word.
  "amazon-customer-service", "amazon-account", "amazon-fraud-alert", "amazon-giftcard", "amazon-gift-card",
  "amazon-recruiter", "apple-account", "chase-fraud", "chase-alerts", "chase-secure", "chase-customer-service",
  "stripe-account", "indeed-recruiter", "phantom-account", "delta-customer-care", "target-giveaway",
  // The canonical, hyphenated form with an impostor word.
  "wells-fargo-support", "bank-of-america-help", "cash-app-support", "social-security-help",
  // Brands added after review.
  "cra", "ato", "cra-refund", "aliexpress", "poshmark-support", "mercari", "vinted", "depop", "onlyfans",
  "walletconnect", "interac-e-transfer", "signal", "signal-support", "heroku", "offerup", "redfin", "bumble",
];

// Fair names the rule still refuses, on purpose (docs/policy/RESERVED_NAMES.md lists the kinds).
const BLOCKED_ON_PURPOSE = [
  // A run of whole parts spells a coined brand of a sector impostors use.
  "linked-in-heart-counseling", "key-bank-street-cafe", "pay-pal-pottery",
  // An ordinary-word brand beside a strong word: a visa help center reads as Visa's help line.
  "visa-help-center",
  // A coined brand beside a service word.
  "walmart-online",
  // A single word that folds to a brand, as the whole name.
  "goggle", "chasse", "shoppe", "automatic", "mig", "channel",
];

describe("the list of businesses", () => {
  it("holds thousands of valid names, sorted, each once", () => {
    const names = reservedBusinessNames();
    expect(names.length).toBeGreaterThan(10_000);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(names);
    for (const n of names) expect(isName(n), n).toBe(true);
  });

  it("gives each form once in the whole source, lines sorted within each sector", () => {
    const seen = new Set<string>();
    for (const sector of BUSINESS_SECTORS) {
      const firsts = sector.organisations.map((line) => line.split(" ")[0]?.replace(/^~/, "") ?? "");
      expect([...firsts].sort(), sector.key).toEqual(firsts);
      for (const line of sector.organisations)
        for (const raw of line.split(" ")) {
          expect(raw.length, `${sector.key}: "${line}"`).toBeGreaterThan(0);
          const form = raw.replace(/^~/, "");
          expect(seen.has(form), form).toBe(false);
          seen.add(form);
          expect(/^[a-z0-9-]+$/.test(form) && !form.startsWith("-") && !form.endsWith("-") && !form.includes("--"), form).toBe(true);
          expect(form.length, form).toBeLessThanOrEqual(31);
        }
    }
    expect(new Set(BUSINESS_SECTORS.map((s) => s.key)).size).toBe(BUSINESS_SECTORS.length);
  });

  it("drops only forms too short to be a name, and keeps their impostor forms", () => {
    const dropped = droppedBusinessForms();
    for (const d of dropped) expect(d.length).toBeLessThan(3);
    expect(dropped).toContain("hp");
    expect(reservedBusinessNames()).not.toContain("hp");
    expect(reservedBusinessNames()).toContain("hp-support");
    expect(businessForms().filter((f) => f.form.length < 3).length).toBe(dropped.length);
  });

  it("builds impostor forms on the first form as people write it, hyphens and all", () => {
    const names = new Set(reservedBusinessNames());
    for (const n of ["wells-fargo-support", "wellsfargo-support", "bank-of-america-help", "bankofamerica-help", "bofa-help", "cash-app-support", "cashapp-support", "social-security-help", "royal-mail-help", "canada-post-help", "navy-federal-help", "capital-one-support", "american-express-help", "google-pay-help", "trust-wallet-help"])
      expect(names.has(n), n).toBe(true);
  });

  it("covers the forms people type and the impostor forms of the imitated sectors", () => {
    const names = new Set(reservedBusinessNames());
    for (const n of ["jpmorgan", "jp-morgan", "jpmorgan-chase", "chase", "paypal", "coinbase", "usdcx", "aleo-foundation", "usps", "irs", "indeed", "adp", "walmart", "delta"])
      expect(names.has(n), n).toBe(true);
    for (const s of BUSINESS_IMPOSTOR_SUFFIXES) expect(names.has(`chase-${s}`), `chase-${s}`).toBe(true);
    expect(names.has("jpmorgan-careers")).toBe(true);
    // Not an imitated sector: the forms only.
    expect(names.has("walmart-support")).toBe(false);
  });

  it("counts by sector add up to the list", () => {
    const counts = businessNameCounts();
    expect(counts.map((c) => c.sector)).toEqual(BUSINESS_SECTORS.map((s) => s.key));
    expect(counts.reduce((sum, c) => sum + c.forms + c.impostor, 0)).toBe(reservedBusinessNames().length);
    for (const c of counts) expect(c.forms, c.sector).toBeGreaterThan(0);
  });

  it("never lists one of the app's own reserved words: those keep their own rule", () => {
    const names = new Set(reservedBusinessNames());
    for (const w of RESERVED_WORDS) expect(names.has(w), w).toBe(false);
  });
});

describe("the order the admin reserves the list in", () => {
  it("is the same names as the sorted list, imitated sectors first, impostor forms last", () => {
    const order = businessReservationOrder();
    expect([...order].sort()).toEqual(reservedBusinessNames());
    expect(order[0]).toBe(BUSINESS_SECTORS[0]?.organisations[0]?.split(" ")[0]?.replace(/^~/, ""));
    const firstImpostor = order.indexOf("chase-support");
    expect(order.indexOf("walmart")).toBeLessThan(firstImpostor);
    expect(order.indexOf("chase")).toBeLessThan(order.indexOf("walmart"));
  });

  it("cuts into batches of 16 by default, or any size the names program takes", () => {
    const order = businessReservationOrder();
    const batches = reservationBatches(order);
    expect(batches.ok).toBe(true);
    if (!batches.ok) return;
    expect(DEFAULT_RESERVATION_BATCH).toBe(16);
    expect(batches.value.length).toBe(Math.ceil(order.length / 16));
    expect(batches.value.slice(0, -1).every((b) => b.length === 16)).toBe(true);
    expect(batches.value.flat()).toEqual(order);
    const eight = reservationBatches(["a", "b", "c"], 2);
    expect(eight).toEqual({ ok: true, value: [["a", "b"], ["c"]] });
    expect(reservationBatches(order, 0)).toEqual({ ok: false, reason: "bad_size" });
    expect(reservationBatches(order, 1.5)).toEqual({ ok: false, reason: "bad_size" });
    expect(reservationBatches([], 16)).toEqual({ ok: true, value: [] });
  });
});

describe("businessMatch", () => {
  it("refuses every name of the list exactly", () => {
    for (const n of reservedBusinessNames()) expect(businessMatch(n), n).toEqual({ entry: n, exact: true });
  });

  it("leaves ordinary small-business names free", () => {
    expect(FAIR_NAMES.length).toBeGreaterThanOrEqual(200);
    for (const n of FAIR_NAMES) {
      expect(isName(n), n).toBe(true);
      expect(businessMatch(n), n).toBeNull();
    }
  });

  it("refuses look-alikes of a form: digits, doubled letters, hyphens, l for i", () => {
    expect(businessMatch("app1e")).toEqual({ entry: "apple", exact: false });
    expect(businessMatch("pay-pal-help")?.entry).toBe("paypal");
    expect(businessMatch("paypa1")?.entry).toBe("paypal");
    expect(businessMatch("chasse")?.entry).toBe("chase");
    expect(businessMatch("linkedln")?.entry).toBe("linkedin");
    expect(businessMatch("rnicrosoft")?.entry).toBe("microsoft");
  });

  it("refuses two letters swapped only for long coined forms, and no other near miss", () => {
    expect(businessMatch("micorsoft")?.entry).toBe("microsoft");
    // A letter dropped or added is too often an ordinary word ("energy" beside "entergy").
    expect(businessMatch("walmrt")).toBeNull();
    expect(businessMatch("energy")).toBeNull();
    expect(businessMatch("general")).toBeNull();
    expect(businessMatch("password")).toBeNull();
    // "apple" is a word ("~"), and short: a near miss is a different word.
    expect(businessMatch("apply")).toBeNull();
    expect(businessMatch("ample")).toBeNull();
    // Short forms keep l apart from i and repeated letters apart.
    expect(businessMatch("deli")).toBeNull();
    expect(businessMatch("shel")).toBeNull();
    expect(businessMatch("she11")?.entry).toBe("shell");
  });

  it("refuses a form with impostor words around it, by how strong they are", () => {
    expect(businessMatch("chase-helpline")?.entry).toBe("chase");
    expect(businessMatch("delta-careers")?.entry).toBe("delta");
    expect(businessMatch("official-target")?.entry).toBe("target");
    expect(businessMatch("usps-tracking")?.entry).toBe("usps");
    expect(businessMatch("walmart-online")?.entry).toBe("walmart");
    // A "~" form with service words only, or any form with filler only, stays free.
    expect(businessMatch("delta-services")).toBeNull();
    expect(businessMatch("the-target")).toBeNull();
    expect(businessMatch("abc-inc")).toBeNull();
  });

  it("refuses a coined form as a run of whole parts, never as part of a word", () => {
    expect(businessMatch("paypal-refunds")?.entry).toBe("paypal");
    expect(businessMatch("my-coin-base")?.entry).toBe("coinbase");
    expect(businessMatch("walmartdeals-shop")).toBeNull();
    expect(businessMatch("revolutionary-fitness")).toBeNull();
    expect(businessMatch("green-energy-solutions")).toBeNull();
    expect(businessMatch("general-contractors")).toBeNull();
    // Words around a short form count only as whole parts.
    expect(businessMatch("irs-refund")?.entry).toBe("irs");
    expect(businessMatch("accounting")).toBeNull();
    expect(businessMatch("helping-hands")).toBeNull();
    // A "~" form never counts as a part: these are fair.
    expect(businessMatch("amazon-river-tours")).toBeNull();
    expect(businessMatch("shell-beach-cafe")).toBeNull();
  });

  it("still refuses the fair names written down as blocked on purpose", () => {
    for (const n of BLOCKED_ON_PURPOSE) expect(isBusinessName(n), n).toBe(true);
  });
});

describe("nameRefusal", () => {
  it("refuses every impostor name, with the app's own words checked first", () => {
    for (const n of IMPOSTOR_NAMES) expect(nameRefusal(n), n).not.toBeNull();
    expect(nameRefusal("aleo-support")).toMatchObject({ reason: "app" });
    expect(nameRefusal("support")).toEqual({ reason: "app", word: "support", exact: true });
  });

  it("gives the business reason, exact or close", () => {
    expect(nameRefusal("paypal")).toEqual({ reason: "business", word: "paypal", exact: true });
    expect(nameRefusal("paypa1")).toEqual({ reason: "business", word: "paypal", exact: false });
    expect(nameRefusal("river-works")).toBeNull();
  });

  it("leaves the app's own words to reserved.ts, unchanged", () => {
    for (const n of FAIR_NAMES) expect(reservedMatch(n) === null || nameRefusal(n)?.reason === "app", n).toBe(true);
  });

  it("answers a long name of many parts within budget", () => {
    const worst = ["a-b-c-d-e-f-g-h-i-j-k-l-m-n-o-p", "a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a", "usps-help-support-desk-team-app"];
    for (const n of worst) expect(n.length, n).toBeLessThanOrEqual(31);
    nameRefusal("warm-up");
    const start = performance.now();
    for (let i = 0; i < 20; i++) for (const n of worst) nameRefusal(n);
    expect((performance.now() - start) / (20 * worst.length)).toBeLessThan(5);
  });

  it("answers fast enough to run as a person types", () => {
    nameRefusal("warm-up");
    const start = performance.now();
    for (const n of FAIR_NAMES) nameRefusal(n);
    expect((performance.now() - start) / FAIR_NAMES.length).toBeLessThan(5);
  });
});
