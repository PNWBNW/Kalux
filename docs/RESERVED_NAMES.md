# Kalux: names kept for well-known businesses

Written 2026-12-04, from Joshua's decision of that day (`../PLAN.md`, decision 13). Nothing on
chain is deployed yet, so nothing below is enforced on chain today.

## Why the list exists

Names on Kalux are free and first come, first served. Without a list, anyone could register
`paypal`, `chase-support` or `irs-refund` and write to people as that organisation. The admin
reserves the names of well-known businesses and institutions, so nobody can pose as them, and the
real organisation can be given its name later.

The list holds real, well-known organisations only, and no person's name.

## What it covers

The list is `packages/core/src/business_list.ts`: one line per organisation, with the forms people
type for it (`jpmorgan`, `jp-morgan`, `jpmorgan-chase`, `chase`). 2,407 organisations in 26 sectors
give 2,969 forms. Every form must be a valid name (3 to 31 characters of a to z, 0 to 9 and the
hyphen); the 14 forms under three characters (`hp`, `ge`, `bp` and the like) are kept in the source,
because people type them, and dropped from what is reserved, since no such name can be registered
at all.

For the sectors people are most often deceived in (banks, investing, payments, crypto, technology,
job boards, payroll and staffing, carriers, telecoms and government), each organisation also gets
the forms impostors use: its name with `-support`, `-help`, `-official`, `-jobs`, `-careers`, `-hr`
and `-pay` (`chase-support`, `usps-help`, `irs-pay`). An impostor form longer than 31 characters is
left out.

In all, 12,700 names, each once:

| Sector | Organisations | Names | Impostor forms | Reserved |
|---|---:|---:|---:|---:|
| Banks, lenders and credit bureaus in the United States | 64 | 129 | 539 | 668 |
| Banks in Canada and Latin America | 40 | 58 | 300 | 358 |
| Banks in Europe | 81 | 111 | 575 | 686 |
| Banks in Asia, the Pacific, the Middle East and Africa | 109 | 145 | 753 | 898 |
| Brokers, asset managers, exchanges and ratings | 93 | 120 | 649 | 769 |
| Card networks, payments and money apps | 170 | 202 | 1,236 | 1,438 |
| Crypto exchanges, wallets, chains and stablecoins (Aleo's own included) | 142 | 171 | 1,029 | 1,200 |
| Technology, software, social media and the web | 212 | 268 | 1,687 | 1,955 |
| Job boards, gig and freelance marketplaces | 60 | 69 | 430 | 499 |
| Payroll, HR and staffing | 58 | 66 | 416 | 482 |
| Postal services, parcel carriers and logistics | 75 | 91 | 525 | 616 |
| Telecoms, internet providers and pay television | 90 | 106 | 644 | 750 |
| Government bodies and international institutions | 137 | 169 | 962 | 1,131 |
| Retailers and supermarkets | 174 | 202 | | 202 |
| Food, drink and restaurant brands | 91 | 113 | | 113 |
| Clothing, luxury, beauty, household and toy brands | 104 | 113 | | 113 |
| Airlines | 78 | 89 | | 89 |
| Hotels, travel, car rental, cruises and trains | 62 | 70 | | 70 |
| Carmakers, motorcycles and heavy machinery | 82 | 93 | | 93 |
| Media, streaming, news, film, music and tickets | 98 | 119 | | 119 |
| Insurers and health plans | 63 | 78 | | 78 |
| Consulting, accounting and tax firms | 31 | 39 | | 39 |
| Health care and pharmaceuticals | 54 | 59 | | 59 |
| Energy, industry, materials and other large companies | 125 | 137 | | 137 |
| Sports leagues, governing bodies and clubs | 50 | 64 | | 64 |
| Charities, nonprofits and international organisations | 64 | 74 | | 74 |

A name counts in the first sector it appears in. The counts come from `businessNameCounts()` in
`packages/core/src/business_names.ts`, and the tests check they add up to the list.

The app's own words (`kalux`, `admin`, `support` and the rest, in `reserved.ts`) are a separate
list with their own rule, and are not repeated here.

## What the chain refuses, and what only the app refuses

The names program refuses a reserved name **exactly as written**, and nothing else. Once the admin
has reserved `paypal`, the program refuses `paypal`; it does not refuse `paypa1`, `pay-pal-help` or
`paypal-refunds`. Those look-alikes are refused by the Kalux app, before anything is sent. Someone
who calls the names program without the app can register a look-alike.

When decision 12 lands, the program keeps a hash of each name rather than the name itself. For
these names that hides nothing: the list is in this repository.

## The app's look-alike rule

The rule is written at the top of `packages/core/src/business_names.ts`, and the tests prove it on
more than 300 ordinary small-business names that must stay free and more than 140 impostor names
that must be refused. In short:

- Names are folded as in `reserved.ts`: hyphens out, digits read as the letters they look like,
  `rn` as `m`, `vv` as `w`, a letter repeated in a row kept once. For a form of five folded letters
  or more, `l` and `i` count as one letter (`linkedln`).
- A form marked `~` in the list is also an ordinary word, a place or a name (`apple`, `delta`,
  `shell`, `target`, `amazon`). It is refused as the whole name, and inside a longer name only
  beside words such as `support`, `help`, `careers`, `login` or `refund` (`delta-careers`). With
  honest words it is free: `apple-orchard-farm`, `delta-plumbing`, `shell-beach-cafe`,
  `amazon-river-tours` and `target-practice-range` can all be registered.
- Other forms are coined names (`paypal`, `walmart`, `coinbase`). They are also refused as a whole
  part, or a run of whole parts, of a longer name (`paypal-refunds`, `my-coin-base`), and beside
  service words such as `online` or `tracking` (`walmart-online`, `usps-tracking`).
- A long coined form with two neighbouring letters swapped is refused (`micorsoft`). A letter
  dropped or added is not, because too many ordinary words sit one letter from a brand (`energy`
  and `entergy`, `general` and `generali`). So `walmrt` is free; the program refuses only `walmart`.

Fair names the rule still refuses, and why:

- A run of parts that spells a coined brand: `costco-crossing`, `linked-in-heart-counseling`.
- A single word that folds to a brand, as the whole name: `goggle` (google), `chasse` (chase),
  `shoppe` (shopee), `automatic` (automattic), `mig` (mi6). Inside a longer name a `~` brand is
  free, so `the-candle-shoppe` and `automatic-transmission-repair` can be registered.
- A coined brand beside a service word, even when meant fairly: `walmart-online`.

An English word list (hunspell's `en_US`) was run through the rule on 2026-12-04, and brands that
are ordinary words were marked `~` as a result. After that, 13 of 61,701 words are refused as a
whole name for reading as a brand (`goggle`, `chasse`, `channel` next to `chanel`, and the like).
11 words also refuse a longer name around them (`joes-google`): 9 are a brand's own name
(`google`, `bitcoin`, `medicare`), and `goggle` and `rebook` read as google and reebok.

When the app refuses a name for this reason it says so: "paypal is kept for the business it names,
so it cannot be registered here", or that the name reads too close to one.

## Reserving the list

The admin reserves the list after deploying the names program, before names open to everyone
(`../programs/README.md`, "Before deploying", step 5). Until those transactions land, anyone calling
the program directly could take one of these names first.

`businessReservationOrder()` gives the order: the forms of the most imitated sectors first, then
the other sectors, then the impostor forms; within each sector, sorted. `reservationBatches(names,
size)` cuts it into batches; the batch size is the names program's to decide, and 16 is the default
until it does. Turning each name into what the program takes (its hash, under decision 12) is
`packages/chain`'s job, not this list's.

## How a real business gets its name

A reserved name stays reserved until the admin acts. The plan, being built:

1. The business asks for its name. There is no contact address for this yet.
2. The admin checks that it is that business.
3. The admin gives the name to the business's own Shield account with the names program's
   `reserve_for`, which the names slice is adding with decision 12. Today's `kalux_names_v1` has no
   such function: the admin can only unreserve a name, or take it for the admin's own account
   (`claim_reserved`).

Later, the claim opens with the verified business mark (`../PLAN.md`, "Later"), which is not built.

## Adding or removing an entry

1. Edit `packages/core/src/business_list.ts`: put the organisation's line in its sector, in sorted
   order, with the forms people type. Mark a form `~` when it is also an ordinary word, place or
   name. No person's name.
2. Run `pnpm test`. The tests refuse a duplicate form, an unsorted line, an invalid or overlong
   form, and any change that blocks one of the fair names in `business_names.test.ts`; add the new
   brand's ordinary-word neighbours there if there are any.
3. Open a pull request. Once it merges the app refuses the new names at once.
4. On chain, the admin reserves the new names, or unreserves a removed one. Until the admin does,
   the program and the app disagree on that name.
