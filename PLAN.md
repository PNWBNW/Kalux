# Kalux: the plan

The only place that says what is being worked on, what is next and what is waiting. Keep the
**Now** table to seven rows at most; a finished slice leaves it.

## Now

Updated 2026-12-04.

| Slice | State | Next step | Waiting on |
|---|---|---|---|
| 2. Landing page | Done 2026-12-03 (#5) | Somewhere to serve it | Joshua: DNS and a static host |
| 4. Programs | Written and tested (#10): `kalux_names_v1`, `kalux_letters_v1`, `kalux_jobs_v1`. Not deployed | Settle the open decision on names (12 below), then deploy | Joshua: decision 12, the admin address, then deploying |
| 5. Accounts and the three doors | Built (#16): create an account, link Shield, pick a door; registering a name waits on deploying `kalux_names_v1` | Register a name once the names program is deployed | Joshua: deploying `kalux_names_v1` |
| 6. Jobs: browse | In progress this round | The board lists postings from the chain, paged, one bad posting not blanking it | Joshua: deploying `kalux_jobs_v1`, to list real postings |
| 7. Jobs: apply | Built: applying, "Your applications", and applications received on a business's posting; tested over a fake chain and the fake wallet. Nothing is sent until the letters program is deployed | Apply for real once the programs are live; the posting slice (8) keeps the hiring key the business side opens applications with | Joshua: deploying `kalux_letters_v1` and `kalux_jobs_v1` |
| 9. Messages | In progress this round | Two accounts hold a conversation; history survives a lock and a second device | Joshua: deploying `kalux_letters_v1`, to send for real |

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
| 10 | Business listings | A business publishes a listing; the directory shows it |
| 11 | Customer requests | A customer posts a request only one field of work can read; a business answers |
| 12 | The card | Each account's card shows on its profile |
| 13 | Programs: listings, requests, cards | Leo tests pass, including inputs that must fail |
| 14 | Selective disclosure: the resume | A worker shows chosen facts from a resume and keeps the rest |

Later, not yet sliced: reviews from real customers only, verified work history, a verified
business mark, Opportunities (business to business), the post-quantum message layer, mainnet.

## Waiting on Joshua

| What | Why it matters | Since |
|---|---|---|
| A DNS record for `kalux.hewnaccounting.com`, and a static host for it | The landing page has nowhere to be seen until it exists | 2026-12-03 |
| A lawyer's read of `LICENSE` | Before the repository is made public | 2026-12-03 |
| Deploying programs to testnet (his admin key) | Slices 5 to 12 run against real programs only after this | 2026-12-03 |
| Which address administers Kalux's programs | It is written into each program before it is deployed (today a placeholder whose key is public). Using Hewn's would put both apps behind one key | 2026-12-03 |
| Decisions 12 to 14 below | `kalux_names_v1` can't be deployed until 12 is settled: an upgrade can never change a function's inputs | 2026-12-04 |
| A check of the landing page in Safari and Firefox, and with a screen reader | Only Chromium was available to the build | 2026-12-03 |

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
| 12 | Are names a public directory? Today `kalux_names_v1` takes the name in the clear, so anyone can list every name with its account, a person's included | Keep a hash of the name public instead, at least for persons: a name can be looked up by someone who knows it, not listed. A short or common name can still be guessed |
| 13 | Squatting: names are free and first come, first served | The admin reserves a short list of names after deploying (the program allows it; the list is yours to write); a small fee or a business check later if squatting shows up |
| 14 | The sizes the programs allow: a message 992 bytes, or up to 16 pages of 7,936; a posting body 1,488 bytes; 25 open postings per business; a released name held 365 days | As built; each can change only by a new program version once deployed |
