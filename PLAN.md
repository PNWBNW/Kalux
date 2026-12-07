# Kalux: the plan

The only place that says what is being worked on, what is next and what is waiting. Keep the
**Now** table to seven rows at most; a finished slice leaves it.

## Now

Updated 2026-12-04.

| Slice | State | Next step | Waiting on |
|---|---|---|---|
| 2. Landing page | Done 2026-12-03 (#5); words brought up to what is built 2026-12-04 (#33): the hybrid key inside lock two, the signed first message, requests on the board and in private, the network fee. An account saved by a newer version gets its own screen | Read the words again when the programs are deployed. An account whose own record a newer version wrote now gets the newer-version screen at login, said only once the passphrase has opened its key slot (`NEWER_VERSION`; a wrong passphrase, username or role still gets `NO_MATCH`), and is never removed or replaced | Joshua: DNS and a static host |
| 4 and 13. Programs | Six written and tested, none deployed: `kalux_names_v1` (names as keys, reservations, registration closed until the admin opens it; #10, #20), `kalux_letters_v1` (with the signed hello; #25), `kalux_jobs_v1` (with the hybrid hiring key; #25; it also takes an ML-KEM-1024 hiring key and a pay currency code, US dollars only for now, and a name kept for one account registers only as a business: deploy-once slice S1), `kalux_listings_v1`, `kalux_requests_v1`, `kalux_cards_v1` (#24). Joshua's admin address in all six, and the tests fail on any other. A seventh, `kalux_credentials_v1` (#45), is written and tested with the same admin address, not deployed: a business holding a business name issues a credential and can mark it replaced or withdrawn; the issuing account and its name's key are public, the worker and the words are not on chain. For slice 11: the app sends a request's `post` and `close` with a private fee only | Deploy; reserve the 13,678 names of `appReservationOrder()` (the app's 52 words, then the 13,626 business names; 855 `reserve_many` calls, decision 16); then open registration | Joshua: deploying |
| 5. Accounts and the three doors | Built (#16): create an account, link Shield, pick a door; registering a name waits on deploying `kalux_names_v1` | Register a name once the names program is deployed | Joshua: deploying `kalux_names_v1` |
| 7. Jobs: apply | Built (#22, #25, #32): applying, "Your applications", and applications received, with resume facts picked and checked on both sides; an application is one signed hello sealed with the hybrid key to the posting's hiring key, so the business knows which account applied. Tested over a fake chain and the fake wallet | Apply for real once the programs are live | Joshua: deploying `kalux_letters_v1` and `kalux_jobs_v1` |
| 8. Jobs: post | Built (#30): "Post a job", "Edit" and "Close", and "Your postings" with the count against the cap and the changes on their way. Each posting gets a fresh hybrid hiring key whose two private halves are kept in the vault before Shield is asked; an edit sends the same key again; a closed posting keeps its key, so applications already received stay readable. A removed posting's page shows its poster the applications it received; a post given up while it may have landed is cleared once the chain shows it never landed (a post names the last block it may land in, `valid_until`); one send per change across tabs (#38). Tested over a fake jobs program and the fake wallet | Post for real once the programs are live | Joshua: deploying `kalux_names_v1` and `kalux_jobs_v1` |
| 9. Messages | Built (#19, #25): conversations over sealed letters; the first message and its answer are signed in the sender's wallet; the conversation key is P-256 and ML-KEM-768 together, with no fallback to P-256 alone. The cost: the recipient holds proof of who sent the first message | Send for real once the letters program is live | Joshua: deploying `kalux_letters_v1` |
| 14. Selective disclosure: the resume | Built (#26, #32): "Your resume" in the vault, "Show facts", "Check facts" against the full root; chosen facts attached to an application and checked by the business | Facts a business vouches for (later work) | Nothing |
| 10 and 12. The directory and the card | Built (#29): a business publishes, edits and withdraws a listing; the directory reads the chain's indexes, paged, by field, newest first, hides a listing whose name moved and shows a gap for a listed one it cannot read (withdrawn and removed ones are left out whatever their words); every account issues its card and shows or hides it; a profile shows a card by name, with the block it was issued in; "Contact" opens a conversation. The directory is in the top bar (on a phone, behind one button with the other places while Messages and Profile stay) and linked once from the landing page; posted and listed times and the card's date come from each block's own timestamp, read once per height, with the estimate from heights, marked "about", until then (#37). Tested over a sample chain and the fake Shield; every write stops before signing until the programs are deployed | Publish and issue for real once the programs are live. "Your postings" (the postings slice's page) still shows the estimate under its old note: it should read block times like the board, so one posting never shows two times | Joshua: deploying `kalux_listings_v1`, `kalux_cards_v1` and `kalux_names_v1` |
| 11. Customer requests | Built (#31): a customer writes a request, sees every public word, and posts it with a private fee only (no public fallback); "Your requests" opens each answer with the request's own key. A business reads the board of its field and answers once, sealed to that key (P-256 and ML-KEM-768); which business answered is public. A private request goes to up to ten chosen businesses through messages: a signed hello, then the words sealed in the conversation. Tested over a fake chain | Post, answer and send for real once the programs are live | Joshua: deploying `kalux_requests_v1` and `kalux_letters_v1` |

## Slices

Each slice is one pull request (or a few small ones) and ends when its test passes.

| # | Slice | Done when |
|---|---|---|
| 1 | Foundations: workspace, CI, checks, rules | CI is green on `main` |
| 2 | Landing page | The page builds as static files and passes its checks at 375, 768 and 1440 px, light and dark, keyboard only |
| 3 | Core packages | Each package's tests pass: seal and open an envelope; create, lock and reopen a vault; read a mapping with caching and backoff; a write refused when an edition doesn't match |
| 4 | Programs: names, letters, jobs | Leo tests pass, including inputs that must fail |
| 5 | Accounts and the three doors | A person creates an account, links Shield, registers a name and lands on their side |
| 6 | Jobs: browse | The board lists postings from the chain, paged, and one bad posting cannot blank it |
| 7 | Jobs: apply | An application reaches the business sealed; the applicant sees it as sent; applying twice is refused |
| 8 | Jobs: post | A business posts, edits and closes a job |
| 9 | Messages | Two accounts hold a conversation; history survives a lock and a second device |
| 10 | Business listings | A business publishes a listing; the directory shows it. Built (#29) over a sample chain; waits on deploying `kalux_listings_v1` |
| 11 | Customer requests | A customer posts a request on the board (public words, the customer not named, only its field can answer) or sends it privately to businesses they pick; a business answers |
| 12 | The card | Each account's card shows on its profile. Built (#29) over a sample chain; waits on deploying `kalux_cards_v1` |
| 13 | Programs: listings, requests, cards | Leo tests pass, including inputs that must fail |
| 14 | Selective disclosure: the resume | A worker shows chosen facts from a resume and keeps the rest |

Later features, designed 2026-12-04 and being built before the one deployment (decisions 17 to
22): reviews from an account that accepted a job offer, verified work history (credentials), a
business mark (domain checked), Opportunities (business to business). Mainnet comes after the beta.

## Waiting on Joshua

| What | Why it matters | Since |
|---|---|---|
| A DNS record for `kalux.hewnaccounting.com`, and a static host for it | The landing page has nowhere to be seen until it exists | 2026-12-03 |
| A lawyer's read of `LICENSE` | Before the repository is made public | 2026-12-03 |
| Deploying programs to testnet (his admin key) | Slices 5 to 12 run against real programs only after this | 2026-12-03 |
| Decision 14 below | The sizes of structs and inputs are fixed once the programs are deployed | 2026-12-04 |
| Where the admin's launch transactions are signed (decision 22) | GitHub cannot require his review on this private repository on the free plan, which signing from a GitHub secret depends on: GitHub Pro, a public repository at deployment, or signing from his own computer with Leo | 2026-12-04 |
| A check of the landing page in Safari and Firefox, and with a screen reader | Only Chromium was available to the build | 2026-12-03 |
| The record probe: one testnet `transfer_private` to himself through Shield, by the steps in `packages/wallet/RECORD_PROBE.md` | The wallet can now take a record as an input and spend it (for reviews: accepting a job offer, writing a review), but only the fake wallet has been asked. Whether Shield lists a record's program and name as the wallet expects, takes its plaintext, keeps the fee private beside it and refuses a second spend has to be seen before `kalux_reviews_v1` is deployed | 2026-12-06 |

## Open decisions

| # | Decision | Proposal |
|---|---|---|
| 1 | Fee amounts for a job posting and a request | Unset; the programs take the amount from a setting the admin can change during beta |
| 2 | The one-cent fee: on what, and how | On postings and requests only. On a private message a public fee would name the sender each time |
| 3 | Where fees go ("Kalux Foundation") | An address Joshua controls, set in the program by its admin, not written into the code |
| 4 | Moderation: a posting that should not be there | The app keeps a published hide list and a written rule; programs stay upgradeable during beta |
| 5 | Names on mainnet | Kalux's own registry first; the Aleo Name Service later |
| 6 | One wallet, how many kinds of account | A person's worker and customer accounts may share a wallet; a business has its own |
| 7 | The card: what it shows beyond "since when" | Nothing public that counts a person's activity (K-03) |
| 8 | The name's origin on the page | Held back until the review with language and cultural representatives |
| 9 | Which selective-disclosure feature comes first | The resume with chosen facts |
| 10 | How the landing page ends | It says accounts are not open yet. There is no sign-up form because there is no server to hold emails; a contact address could be added |
| 11 | Staying logged in to two accounts | One remembered session per device today; a person with a worker and a customer account stays logged in to one at a time |
| 12 | Are names a public directory? | **Settled by Joshua, 2026-12-04: no.** Built (#20): `kalux_names_v1` takes the name as a private input and keeps only its key, a SHA3-256 hash under `KALUX::NAME_KEY::v1`, in public; someone who knows a name can look it up, and the chain holds no list of names. But the key is an unsalted hash beside its account: every name of up to 6 characters can be found by hashing in under an hour on one CPU core, up to 7 in about a day, longer ones from a list of words and people's names; and the reserved names are public by their list. Registration stays closed until the admin opens it, so the reserved list goes in first. A job posting still shows its business name, and `kalux_jobs_v1` checks the poster owns it through the key |
| 13 | Squatting: names are free and first come, first served | **Settled by Joshua, 2026-12-04:** the admin reserves a list of well-known businesses, as broad as possible, so nobody can pose as them, and the real business can later get its name. Built (#20): `reserve` and `reserve_many` (16 keys a call, skipping a key it cannot reserve) for nobody, `reserve_for` for one account only, `unreserve`, and `open_registration`, which the admin sends after the list is reserved; the admin publishes keys, the list is the app's (`packages/core`). Still a proposal, not decided: a small fee or a business check later if squatting shows up |
| 14 | The sizes the programs allow: a message 992 bytes, or up to 16 pages of 7,936; a posting body 1,488 bytes; 25 open postings per business; a released name held 365 days | As built. Only the sizes of structs and inputs (a message, a page, a posting body, a hiring key) are fixed for good once deployed, since an upgrade can never change a function's inputs; changing one takes a new program version. The 25-posting cap is an admin setting (`set_open_cap`, 1 to 1,000), and the 365-day hold is a constant in on-chain code that an upgrade can change |
| 15 | Customer requests: who reads them | **Settled by Joshua, 2026-12-04:** both. On the board a request is public words with the customer not named, and only businesses in its field can answer (names are free in any field, so sealing to a field would keep nobody out). For something sensitive the customer picks businesses from the directory and sends each one the request as a sealed letter. Built: the board in #24 (the program) and #31 (the app); the private path in #31 (slice 11) as two steps, a signed hello that names the customer's account to each chosen business and then the words sealed in that conversation once the business answers, which Joshua confirmed on 2026-12-04 ("a wallet signature fire the first message"); none of it deployed |
| 16 | The reserved list | **Settled by Joshua, 2026-12-04:** keep all 13,626 names, about 852 `reserve_many` calls of 16, signed by the admin before `open_registration`; with the app's own 52 words first (`docs/RESERVED_NAMES.md`, #43), 13,678 names and 855 calls |
| 17 | Kalux and payment | **Settled by Joshua, 2026-12-04:** Kalux never moves money for a job. Once a job offer or contract is signed in Kalux, paying for the work happens in Hewn. No Kalux program or page has a payment path. Fees for postings and requests (decisions 1 to 3) are a separate matter |
| 18 | Reviews: who may write one | **Settled by Joshua, 2026-12-04:** an account that accepted (signed) a job offer the business signed; the acceptance itself mints a one-use review ticket, so the business cannot withhold it. The page says "From an account that accepted a job offer from this business" and shows the limits (a business can still review itself through accounts it controls). Business accounts only can be reviewed; the reviewer is never named. The program is written and tested, not deployed (`kalux_reviews_v1`, #39); its bindings and pages are later slices |
| 19 | The business mark: who decides | **Settled by Joshua, 2026-12-04:** marker accounts the admin adds and retires check a domain token off chain and sign the mark; each mark carries commands anyone can run to check it again. The label is "Domain checked: <domain>", never "Verified". A mark lasts up to 400 days and shows only after the business accepts it. A name kept for a business can only be registered as a business. The program is built (`kalux_marks_v1`, #49: the business accepts by naming the checks, domain and evidence it read), not deployed; its bindings and pages are later slices |
| 20 | Verified work history and Opportunities | Taken as designed (2026-12-04): a business vouches only for a worker who asked, in `kalux_credentials_v1` (issuer public, the worker never named); Opportunities are a business-to-business board in `kalux_opportunities_v1`, answered only by businesses, each response starting with a signed first message as private requests do. Being built, not deployed. The Opportunities program is written and tested, not deployed (`kalux_opportunities_v1`, #50: only an account posts, a value carries its currency code, and `post`, `update` and `close` each name the last block they may land in); its bindings and pages are later slices |
| 21 | The currency of public pay | **Settled by Joshua, 2026-12-04:** every job posting and opportunity records its currency (`currency: u8`: 0 none, 1 US dollars in cents, 2 USDCx held for later); the programs accept 0 and 1 until an upgrade widens it |
| 22 | The admin and the deployment | **Settled by Joshua, 2026-12-04:** the admin address stays `aleo1z0hm7…wd5z` in every program, and every program is deployed once, in one sitting, when the build is close to complete. No operator key. Open: where the launch transactions are signed (Waiting on Joshua) |
