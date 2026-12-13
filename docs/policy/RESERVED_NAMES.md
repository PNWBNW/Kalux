# Kalux: names kept for well-known businesses

Written 2026-12-04, from Joshua's decision of that day (`docs/plan/PLAN.md`, decision 13). Nothing on
chain is deployed yet, so nothing below is enforced on chain today.

## Why the list exists

Names on Kalux are free and first come, first served. Without a list, anyone could register
`paypal`, `chase-support` or `irs-refund` and write to people as that organisation. The admin
reserves the names of well-known businesses and institutions, so that nobody can register them
exactly; the app also refuses look-alikes on its name step. The names program can keep a name
for one business's own account (`reserve_for`, #20); how a business asks for it is not set up yet
(see the last sections).

The list holds real, well-known organisations only. No entry is there for a person; some brands
are also given names or surnames (`chase`, `tiffany`, `mercedes`, `lincoln`, `hilton`, `dyson`),
and those exact names are kept from everyone.

Not yet covered: the messages code drops a hello or an application only for the app's own words
(`reserved.ts`). A business look-alike registered directly with the program is not flagged in
hellos or messages; whether it should be is undecided.

## What it covers

The list is `packages/core/src/business_list.ts`: one line per organisation, with the forms people
type for it (`jpmorgan`, `jp-morgan`, `jpmorgan-chase`, `chase`). 2,419 organisations in 26 sectors
give 2,985 forms. Every form must be a valid name (3 to 31 characters of a to z, 0 to 9 and the
hyphen); the 14 forms under three characters (`hp`, `ge`, `bp` and the like) are kept in the source,
because people type them, and dropped from what is reserved, since no such name can be registered
at all.

For the sectors people are most often deceived in (banks, investing, payments, crypto, technology,
job boards, payroll and staffing, carriers, telecoms and government), each organisation also gets
the forms impostors use: its name with `-support`, `-help`, `-official`, `-jobs`, `-careers`, `-hr`
and `-pay` (`chase-support`, `usps-help`, `irs-pay`). These are built on the organisation's first
form, the way people write it (`wells-fargo-support`, `bank-of-america-help`), and on every form
without a hyphen (`wellsfargo-support`, `bofa-help`). An impostor form longer than 31 characters is
left out. These seven endings are all the chain holds of impostor forms; every other look-alike is
refused by the app only (next section but one).

In all, 13,626 business names, each once (2,971 forms and 10,655 impostor forms). With the app's
own 52 words (next section), the list the admin reserves holds 13,678:

| Sector | Organisations | Names | Impostor forms | Reserved |
|---|---:|---:|---:|---:|
| Banks, lenders and credit bureaus in the United States | 64 | 129 | 704 | 833 |
| Banks in Canada and Latin America | 40 | 58 | 346 | 404 |
| Banks in Europe | 81 | 111 | 652 | 763 |
| Banks in Asia, the Pacific, the Middle East and Africa | 109 | 145 | 802 | 947 |
| Brokers, asset managers, exchanges and ratings | 93 | 120 | 693 | 813 |
| Card networks, payments and money apps | 170 | 203 | 1,320 | 1,523 |
| Crypto exchanges, wallets, chains and stablecoins (Aleo's own included) | 142 | 171 | 1,099 | 1,270 |
| Technology, software, social media, marketplaces and the web | 224 | 281 | 1,848 | 2,129 |
| Job boards, gig and freelance marketplaces | 60 | 69 | 437 | 506 |
| Payroll, HR and staffing | 58 | 66 | 437 | 503 |
| Postal services, parcel carriers and logistics | 75 | 91 | 574 | 665 |
| Telecoms, internet providers and pay television | 90 | 106 | 665 | 771 |
| Government bodies and international institutions | 137 | 171 | 1,078 | 1,249 |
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

## The app's own words, on chain too

The app's own words (`kalux`, `admin`, `support` and the rest, in `reserved.ts`) have their own
look-alike rule in the app (`packages/core/README.md`, "Reserved"). The app has always refused
them; until this list, the chain would not have: anyone calling the names program directly after
registration opens could take `kalux`, `support` or `verified`. The admin is to reserve them
first, exactly as written, before opening registration (not yet done: no program is deployed).
There are 52, none of them on the business list:

- the 34 reserved words: `kalux`, `hewn`, `admin`, `administrator`, `sysadmin`, `support`, `help`,
  `helpdesk`, `helpcenter`, `info`, `official`, `security`, `team`, `staff`, `moderator`, `mod`,
  `mods`, `system`, `root`, `wallet`, `shield`, `aleo`, `provable`, `verified`, `verify`, `trust`,
  `safety`, `abuse`, `noreply`, `donotreply`, `postmaster`, `webmaster`, `billing`, `foundation`;
- the 4 sound-alikes of the product's name: `calux`, `kaluks`, `kalucks`, `qalux`;
- the product's name with the seven impostor endings the business list uses, with a hyphen
  (`kalux-support`, `kalux-help`, `kalux-official`, `kalux-jobs`, `kalux-careers`, `kalux-hr`,
  `kalux-pay`) and without (`kaluxsupport`, `kaluxhelp`, `kaluxofficial`, `kaluxjobs`,
  `kaluxcareers`, `kaluxhr`, `kaluxpay`).

As with the business list, the chain refuses only these exact forms: `kalux-pro` or `kaiux` can
still be registered by calling the program directly, and only the app refuses them.

## What the chain refuses, and what only the app refuses

The names program refuses a reserved name **exactly as written**, and nothing else. Once the admin
has reserved `paypal`, the program refuses `paypal`; it does not refuse `paypa1`, `pay-pal-help` or
`paypal-refunds`. Those look-alikes are refused by the Kalux app, before anything is sent. Someone
who calls the names program without the app can register a look-alike.

Since decision 12 (#20), the program keeps a key, a hash of each name, rather than the name
itself. For these names that hides nothing: the list is in this repository.

## The app's look-alike rule

The rule is written at the top of `packages/core/src/business_names.ts`, and the tests prove it on
more than 380 ordinary small-business names that must stay free and more than 190 impostor names
that must be refused. In short:

- Names are folded as in `reserved.ts`: hyphens out, digits read as the letters they look like,
  `rn` as `m`, `vv` as `w`, a letter repeated in a row kept once. For a form of five folded letters
  or more, `l` and `i` count as one letter (`linkedln`).
- A form marked `~` in the list is also an ordinary word, a place or a name (`apple`, `delta`,
  `shell`, `target`, `amazon`). It is refused as the whole name, and inside a longer name only
  beside words such as `support`, `help`, `careers`, `login` or `refund` (`delta-careers`). With
  honest words it is free: `apple-orchard-farm`, `delta-plumbing`, `shell-beach-cafe`,
  `amazon-river-tours` and `target-practice-range` can all be registered.
- Strong words include `support`, `help`, `login`, `verify`, `refund`, `account`, `fraud`,
  `alert`, `secure`, `recruiter` and `giveaway`, and two service words together that say as much
  (`customer-service`, `customer-care`, `gift-card`): `amazon-account`, `chase-fraud`,
  `amazon-customer-service` and `indeed-recruiter` are refused. One service word beside a `~` form
  is not enough, so `delta-security` (a guard firm) and `delta-delivery` (a courier) stay free, and
  so do `amazon-security` and `chase-security`.
- Other forms are coined names (`paypal`, `walmart`, `coinbase`). They are also refused beside
  service words such as `online` or `tracking` (`walmart-online`, `usps-tracking`). For the sectors
  impostors use most (the ones that get impostor forms), a coined form is also refused as a whole
  part, or a run of whole parts, of a longer name (`paypal-refunds`, `my-coin-base`), unless the
  name also holds a trade word such as `repair`, `parts`, `specialist`, `developer`, `agency`,
  `advisors`, `planning`, `lawyer` or `law` (`iphone-repair`, `shopify-developer`,
  `medicare-advisors`, `social-security-lawyer` are free). Brands of the other sectors are not read out of the parts of a longer name, so
  `toyota-repair`, `ferrari-pizzeria` and `costco-crossing` are free.
- A short form (under five folded letters, such as `irs`, `usps`, `hsbc`) is found beside
  impostor words standing as whole parts (`irs-refund`, `irs-tax-refund`), or written together
  with strong words after it, letter for letter (`irsrefund`, `hsbcsupport`). Strong words written
  before a short form are not read, because too many words begin with one (`helping` is not `help`
  and `ing`).
- A long coined form with two neighbouring letters swapped is refused (`micorsoft`). A letter
  dropped or added is not, because too many ordinary words sit one letter from a brand (`energy`
  and `entergy`, `general` and `generali`). So `walmrt` is free; the program refuses only `walmart`.

Fair names the rule still refuses, and why:

- A run of parts that spells a coined brand of a sector impostors use, with no trade word:
  `linked-in-heart-counseling`, `key-bank-street-cafe`, `pay-pal-pottery`. A business named after
  a brand of those sectors with a word that is not a trade word is refused the same way: a
  `paypal-themed-cafe` is not free.
- A `~` brand beside a strong word, even when meant fairly: `visa-help-center` for help with
  travel visas.
- A single word that folds to a brand, as the whole name: `goggle` (google), `chasse` (chase),
  `shoppe` (shopee), `automatic` (automattic), `mig` (mi6). Inside a longer name a `~` brand is
  free, so `the-candle-shoppe` and `automatic-transmission-repair` can be registered.
- A coined brand beside a service word, even when meant fairly: `walmart-online`.
- Any exact name on the list, including the brands that are also ordinary words, places or
  surnames (`delta`, `signal`, `lincoln`).

An English word list (hunspell's `en_US`, 61,717 words of 3 to 31 letters) was run through the rule
on 2026-12-04, and brands that are ordinary words were marked `~` as a result. After that, 181
words are refused because they are a form on the list exactly (`apple`, `delta`, `signal`), and 13
more for reading as one (`goggle`, `chasse`, `channel` next to `chanel`, `rebook` next to
`reebok`, and the like). 6 words also refuse a longer name around them (`joes-google`): 5 are a
brand's own name (`google`, `bitcoin`, `medicare`, `medicaid`, `redfin`), and `goggle` reads as
google.

When the app refuses a name for this reason it says so: "paypal is kept for the business it names,
so it cannot be registered here", or that the name reads too close to one.

## Reserving the list

The admin reserves the list after deploying the names program, before names open to everyone
(`programs/README.md`, "Before deploying", step 5). Registration is closed until the admin opens
it, so nobody can take one of these names while the list goes in; a name that is not reserved when
registration opens can be taken by anyone calling the program directly.

The program reserves up to 16 keys a call with `reserve_many` (#20), so the whole list of 13,678
names (the app's 52 words and the 13,626 business names) is 855 calls (854 of 16 and a last one
of 14), each signed with the admin key: about 17 credits at the 0.019780 credits one call paid on
a local devnode (`programs/README.md`, measured before the registration gate was added, so a
little different now). Joshua settled on 2026-12-04 to keep all 13,626 business names (docs/plan/PLAN.md,
decision 16). Registration stays closed until the admin opens it after the list is in, so nobody
can take a listed name while the calls go out (`programs/README.md`, "Registration starts
closed").

`appReservationOrder()` (`packages/core/src/reservation_order.ts`) gives the order the admin sends:
the app's 52 words first, which fill the first four calls (the fourth also takes the first 12
business names), then the business list in `businessReservationOrder()` order: the forms of the
most imitated sectors first, then the other sectors, then the impostor forms; within each sector,
sorted. Each name appears once. `appReservationBatches()` cuts it into batches of 16 by default,
the number `reserve_many` takes (`reservationBatches(names, size)` does the same for any list), and
`checkReservationOrder(names)` checks a list read back against it: every name valid and given
once, none missing or added, the app's words before any business name; what is not a list is
refused, not thrown on. Turning each name into what the program takes (its key, a hash, under
decision 12) is `packages/chain`'s job (`nameKey`, `reserveManyInputs`), not this list's.

### Writing the batches and checking them on chain

Two commands in `scripts/deploy/` turn the list into the calls and read them back
(`scripts/deploy/README.md` has every option). Neither takes a key or sends a transaction.
Run them from the repository root after `pnpm install --frozen-lockfile`, with Node 22.15 or newer:

```
node scripts/deploy/reservation_batches.mjs                       # the counts and the SHA-256, nothing written
node scripts/deploy/reservation_batches.mjs --out <folder>        # write the batch file and its manifest
node scripts/deploy/reservation_batches.mjs --verify <file> --expect <sha256>
node scripts/deploy/check_reserved.mjs --batches 1-200            # read chosen batches back from the chain
node scripts/deploy/check_reserved.mjs --file <file> --expect <sha256> --report <file>
```

The batch file has one line per `reserve_many` call, line N for batch N, exactly the input the
call takes. Its SHA-256 is written in the pull request that reviews the list and handed back with
`--expect` whenever the file is used; it changes whenever the list changes.

The checker answers `done` (exit 0) only when every chosen key reads as reserved or kept for one
account. A key no reservation holds is `missing` (exit 1) and its batch is listed to send again; a
key an account holds without the reservation is also `missing`, listed but not to send again. Any
read that fails, or a batch file that is not the one this checkout writes (unless `--expect` names
it), is `could not check` (exit 2), never done. Open registration only after a check of every
batch answers `done`. Before the names program is deployed it can only answer `could not check`.

## How a real business gets its name

A reserved name stays reserved until the admin acts. The flow is built in the app (slices M5 and
M6, #67 and #71) and waits on deploying `kalux_names_v1` and `kalux_marks_v1`; none of it has been
done on chain. The marking policy it follows is `docs/policy/MARKING_POLICY.md`.

1. **The name step refuses it, and offers a way to ask.** A business account that types its own
   name, exactly as a form on its organisation's line, is refused like anyone else, and under that
   refusal the step links to "Ask for your name" (`/mark/name/`). An impostor form such as
   `paypal-help`, a look-alike or one of the app's own words gets no such link.
2. **The business builds its token.** "Ask for your name" takes the name and the business's
   domain, says first what the token makes public (a box must be ticked), and refuses a request no
   marker could ever mark (the marking rule, with a placeholder marker): a subdomain, a shared
   host, a suffix, a domain that reads like the app's words or another business's kept name, and a
   domain whose first part is not one of that business's own names on the list. It then shows the
   token line, `kalux-mark v1 network=… name=… account=…`, to publish at
   `https://<domain>/.well-known/kalux.txt` or in a TXT record at `_kalux.<domain>`, and keeps the
   request on the device (the vault's `mark_asks`, ten at most). Nothing is sent: there is no
   contact address for this yet, and the page says so.
3. **A marker checks it.** On "Check a business" (`/mark/check/`), a marker the admin added pastes
   the token, reads the file or the DNS record from its own machine, and types in what it read.
   For a name nobody holds that the admin may keep for the token's account (an organisation's own
   name on the business list, kept back for nobody or for another account), the check passes the
   same rules as a mark, and the marker keeps its evidence record in its vault and signs nothing.
4. **The admin keeps the name for that account.** The admin's part of the same page sends the
   names program's `reserve_for` (#20) from the business's token: only for an organisation's own
   name on the business list that the chain keeps reserved, never for a name someone holds, one in
   its release hold, a person's account or the admin's own. When the admin is a marker on that
   device and keeps no record of that token, it is refused; when the admin is not a marker, the
   page says to keep a name only once the marker who checked the token says it keeps the record.
5. **The business registers it.** The name step reads `reserved_for` for an exact business-list
   name typed by a business account, and lets that exact name through only when it names the
   connected Shield account. Its look-alikes, the app's own words and the same name for any other
   account are still refused. The program registers a name kept for one account only as a business
   name, and only for that account.
6. **The mark, if wanted.** Once the admin has kept the name, the marker can make the mark from the
   record it kept (the same commitment), and the business accepts it on "Your mark" (`/mark/`).

## Adding or removing an entry

1. Edit `packages/core/src/business_list.ts`: put the organisation's line in its sector, in sorted
   order, with the forms people type. Mark a form `~` when it is also an ordinary word, place or
   name. No entry for a person.
2. Run `pnpm test`. The tests refuse a duplicate form, an unsorted line, an invalid or overlong
   form, and any change that blocks one of the fair names in `business_names.test.ts`; add the new
   brand's ordinary-word neighbours there if there are any.
3. Open a pull request. Once it merges the app refuses the new names at once.
4. On chain, the admin reserves the new names, or unreserves a removed one. Until the admin does,
   the program and the app disagree on that name.
