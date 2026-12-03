# Kalux landing page: sections and exact copy

Written 2026-12-03, and brought in line with the built page the same day. Follows `DESIGN.md`.
The page has one job: a visitor understands in a few seconds what Kalux is and picks the door
that fits them.

Nothing is live, and the page says so. Every listing shown is a labelled sample. No testimonials,
user counts, partner logos or prices appear, because there are none yet.

Kalux stands alone (Joshua, 2026-12-03): its own programs, its own accounts and storage, its own
web origin. Hewn is a sibling product by the same builder. The two share an approach to privacy
and nothing else, and the page never says or suggests more than that.

The page is the home route of `app/`. Its words are in `app/src/components/landing/copy.ts` and
its anchors in `app/src/components/landing/sections.ts`. Change the words there and here
together: a test reads this document and fails when a string in `copy.ts` is not in it.

## Page details

- **Title:** Kalux: work, trade, connect
- **Description:** Find work, find a business, or find customers. Kalux is a private-by-default marketplace being built on Aleo.
- **Address:** https://kalux.hewnaccounting.com, an origin of its own. Nothing is served there yet.
- **Sharing image:** the app icon, described as "The Kalux logo on evergreen".
- **Themes:** light and dark, following the device, with a switch. The switch's choice is the one
  thing the page remembers on the device.
- **Nothing else leaves or stays:** no analytics, no cookies, no request to another site. Fonts and
  icons are bundled.

## How the words are written

Four rules, each held by a test in `app/src/components/landing/landing.test.tsx`.

1. **Each sentence says for itself that the thing is not built (rule K-04).** A reader must never
   need to remember a tag from a screen earlier. Every sentence that describes a feature is in the
   future tense ("Applying will be free."), or says "being built", "planned", "later" or "yet". The
   few sentences that are true today as written are listed by name in the test.
2. **No prices and no word on where fees go.** Neither is decided (`PLAN.md`, open decisions 1 to
   3). The page says only that applying will be free, that posting a job or a request for work will
   carry a small fee, and that prices are not set yet.
3. **Nothing public about a person's activity (rule K-03).** The card shows that an account exists
   and since when. Reviews are later work, so the page says they are planned and never that they
   exist.
4. **No word from fishing.** The salmon and the river stand for the visitor's own strength: finding
   the way, going upstream, arriving. The visitor is never the prey. The words the page and its
   metadata may not use are listed in the test.

The page also says plainly that nothing exists yet, in these places. Keep every one through any
redesign:

- the tag **Being built** beside the logo in the top bar (beside the hero's eyebrow on a phone);
- the status line under the hero (section 3), and again in the footer;
- the tag **Being built** at the head of sections 4 to 10;
- the word **Sample** on every example, and **Planned** on the third layer in the lock drawing;
- the line under the privacy section (section 8);
- the closing section's heading (section 12).

No button on the page leads into the app, because there is no app to enter. The doors scroll to
the section written for that visitor.

## 1. Navigation

Logo at the left, with the tag "Being built" beside it. The links are the page's own, named for
the section each scrolls to and not for an area of the app:

| Link | Goes to |
|---|---|
| For workers | Section 4 |
| For customers | Section 5 |
| For businesses | Section 6 |
| The card | Section 7 |
| Privacy | Section 8 |
| Cost | Section 9 |
| Questions | Section 10 |

A light and dark switch at the right. Below 1024px the links fold into a menu that closes on
Escape. A "Skip to the content" link comes first for the keyboard.

Labels a screen reader hears: the logo link is "Kalux, top of the page"; the links are the
navigation called "Main"; the menu button is "Menu"; the switch is "Switch to the dark theme" or
"Switch to the light theme".

Before script has run, or with script off: the page follows the device's light or dark setting,
the switch and the menu button are not shown, and below 1024px the links are laid out under the
top bar.

## 2. Hero

- **Eyebrow:** Work · Trade · Connect
- **Headline:** Where People and Opportunity Connect.
- **Support:** Kalux is being built as a marketplace for work and trade between real people and businesses, private by default. Your applications and messages will be sealed, nobody will sell your data, and no company server will hold it.
- **Three doors**, as large buttons of equal weight, in a list called "Which one are you?":

| Button | Line under it | Goes to |
|---|---|---|
| I'm looking for work | You will see jobs from local businesses and apply in private. | Section 4 |
| I run a business | You will post jobs, answer requests, and be found. | Section 6 |
| I need work done | You will find a business, or post what you need. | Section 5 |

- **Visual:** a river between its banks in evergreen, sage and stone, with one salmon and its
  cyan stripe making its way upstream. It is a scene, not the logo enlarged. On a wide screen it
  sits at the right and runs off the right edge. Below 1024px the words and the doors come first
  and the river runs across the foot of the section, off both sides. No photograph.

## 3. Status line

A thin band under the hero:

Kalux is being built and is not live yet. The listings on this page are samples.

## 4. For people looking for work

- **Eyebrow:** Looking for work
- **Heading:** Find meaningful work.
- **Text:** You will be able to browse jobs from businesses near you: full-time, part-time, seasonal, contract, temporary and apprenticeships. You will build your resume once. When you apply, it will go to that business and no one else.
- **Three points:**
  - Nobody will be able to see where you applied, or even how many people applied.
  - Applying will be free.
  - Interviews, offers and messages will stay between you and the business.
- **Shown:** three sample job cards, each marked "Sample", in a list called "Sample job postings".

## 5. For customers

- **Eyebrow:** Need work done
- **Heading:** Discover local businesses.
- **Text:** You will be able to look up businesses by the kind of work they do and where they do it. Or you will post what you need, so the right businesses can answer.
- **Three points:**
  - Your request will be read only by businesses in the field you pick.
  - A business will learn who you are when you answer it, not before.
  - Reviews are planned for later, and only from real customers.
- **Shown:** a "Sample business listing" and a "Sample request", each marked "Sample".

## 6. For businesses

- **Eyebrow:** Running a business
- **Heading:** Connect with new customers.
- **Text:** You will be able to list what you do and whether you are taking clients, see requests from customers in your field and answer the ones that fit, and post a job when you need hands.
- **Three points:**
  - One account will cover hiring and finding customers.
  - Applicants and customer conversations will be yours alone. No one will sell them back to you.
  - Business-to-business postings, under Opportunities, are planned for later.
- **Shown:** the "Sample request list, as a business will see it", marked "Sample". Each row says
  "Customer not shown until they reply". The list holds nothing that looks like a button. One line
  at its foot says what a business will do with a request: A business will be able to answer a request or pass on it.

## 7. Relationships and the card

- **Eyebrow:** Over time
- **Heading:** Build lasting commercial relationships.
- **Text:** Every account will carry a Kalux card. It will be yours alone, never sold or handed on, and it will show how long you have been here. The people you work with will be able to check it, and you will decide what else they see.
- **Shown:** a "Sample Kalux card", marked "Sample". It carries no date, no count and nothing about
  activity: the name reads "Your name", and "On Kalux since" reads "The day you join".

## 8. Private by default

- **Eyebrow:** Privacy
- **Heading:** Private by default. Public on purpose.
- **Text:** People have to be able to find each other, so some things will be public: a job posting, a business listing. Everything else will start private, and you will choose who sees it.
- **Three lists side by side** (stacked on a phone), following `docs/PRIVACY_MODEL.md`:

| Public, so you can be found | Yours to show | Private, always |
|---|---|---|
| Job postings | Your resume | Your messages |
| Business listings | Your work history and credentials | Who applied to what |
| That your account exists, and since when | What a request says | Offers and agreements |
| That a request exists, and when | | |

- **Under it, "Two locks on every message":** A message will be sealed to the other person's account on Aleo. Inside that, it will be sealed again with a key only the two of you hold. A third layer, built to hold against quantum computers, is planned.
- **The known limits, stated with it** (`ARCHITECTURE.md` requires them on any page that describes
  the locks): Two limits to know about: the key the two of you hold does not change over time yet, and nothing sent to Aleo is ever deleted.
- **Drawn beside it:** the message inside two boxes, one for each lock, with the third layer as a
  dashed box around them marked "Planned". The labels, from the outside in:
  - A third layer, built to hold against quantum computers
  - Lock one: sealed to the other person's account on Aleo
  - Lock two: sealed again with a key only the two of you hold
  - Your message
  - For a screen reader the drawing is described as: A message inside two locks, with a third layer planned around them.
- **And, "No server":** Kalux will have no company server and no company database. Your account will live on your own device, encrypted, and what you send will travel as sealed records on the Aleo network.
- **Small print:** This is how Kalux is being built. It is not live yet.

## 9. What it will cost

- **Heading:** What it will cost
- **Text:** Prices are not set yet. This is what is planned.
- **Under it, a short list:**

| What | Cost |
|---|---|
| Applying to a job | Free |
| Posting a job | A small fee |
| Posting a request for work | A small fee |

No amount appears and nothing says where a fee goes, until both are decided.

## 10. Questions

Marked "Being built" like the sections above it, and written in the same tense.

| Question | Answer |
|---|---|
| Is Kalux live? | Not yet. It is being built, and this page shows what it will do. |
| Will I need a wallet? | You will not need one to look around. To create an account you will need the Shield wallet. Your messages and applications will be private records on the Aleo network, and the wallet will sign them and read them back for you. |
| What will other people see about me? | They will see what you publish, such as a job posting or a business listing, and that your account exists and since when. If you post a request, the fact that it exists will be public and what it says will not. Your resume, your messages and where you applied will stay private unless you show them. |
| Where will my data be kept? | It will be kept on your own device, encrypted, and as sealed records on the Aleo network that only you and the people you send them to will be able to open. Nothing sent to Aleo is ever deleted. Kalux will have no company server holding it. |
| What will it cost? | Applying to a job will be free. Posting a job or a request for work will carry a small fee. Prices are not set yet. |
| What is Aleo? | A blockchain built for privacy. It lets an app prove something is true without showing the details behind it. |
| How is Kalux related to Hewn? | They come from the same builder and share an approach to privacy, and nothing else: Kalux will have its own programs and its own accounts. Hewn is for running a business, and Kalux is being built for finding work, customers and businesses. |

## 11. Kalux and Hewn

One quiet row near the foot of the page, on the page's own background: a small heading, one
sentence and a plain text link. It is one of the lightest things on the page, with no filled
button and no block of colour, because Kalux stands alone.

- **Heading:** Kalux and Hewn
- **Text:** Kalux is a sibling of Hewn, open-source accounting and payroll on Aleo, from the same builder. The two share an approach to privacy and nothing else: Kalux will have its own programs and its own accounts.
- **Link:** Visit Hewn (https://hewnaccounting.com)

## 12. Closing

There is no server to collect an address and nothing to join, so the page has no form and no
contact address. It ends by saying so.

- **Heading:** Accounts are not open yet.
- **Text:** Kalux is still being built, and there is nothing to join today. Until it opens, each door shows what is planned for you.
- The three doors again, smaller, in a list called "What is planned, by who you are".

## 13. Footer (evergreen)

Its top edge is the page's one river curve. Logo, the tagline "Work · Trade · Connect", the page's
links under "On this page", a link to Hewn ("Visit Hewn") under "Elsewhere", the line
"Built in the Pacific Northwest." and the status line from section 3 again.

The name is inspired by the Sahaptin word for sockeye salmon. Whether the page says so, and how,
waits on review with language and cultural representatives, as the brand brief requires. Until
then the page says nothing about where the name comes from, and a test keeps it so.

## 14. A wrong address

Any address that is not a page gets the same top bar and footer, and:

- **Title:** Kalux: page not found
- **Eyebrow:** Wrong address
- **Heading:** That page is not here
- **Text:** The address may be mistyped. Kalux is still being built, and so far it is one page.
- **Button:** Find your way back to the front page

It asks search engines to leave it out and names no canonical address.

## The samples

None is a real posting, business or person. Businesses are described, not named, so no sample can
be mistaken for a real business. No sample shows a pay figure, a date or a count.

| Where | Sample |
|---|---|
| 4 | Harvest crew, cherries. A family orchard. Wenatchee, WA. On site. Seasonal. |
| 4 | Apprentice electrician. An electrical contractor. Yakima, WA. On site. Apprenticeship. |
| 4 | Bookkeeper. A hardware store. Hood River, OR. Hybrid. Part-time. |
| 5 | Business listing: A two-bay auto shop. Auto repair. Brakes, tires, oil changes and inspections. Ellensburg, WA and nearby. Taking clients. |
| 5 | A request for work: "Our fence came down in the wind, about 40 feet of cedar. Looking for someone who can rebuild it this month." Fencing. Near Ellensburg, WA. Shown to: businesses in Fencing. |
| 6 | Requests in your field (Fencing): the fence request above; "A new gate for a gravel driveway, 12 feet wide." Near Cle Elum, WA; "Repair a sagging chain-link run behind a shop." Near Yakima, WA. |
| 7 | Kalux card: Your name. Kind of account: Worker. On Kalux since: The day you join. Cannot be sold or handed on. |

## Checks before it ships

Phone (375px), tablet (768px), desktop (1440px); light and dark; keyboard only, with visible
focus; text contrast; script off; no claim on the page that is not true on the day.

`app/src/components/landing/landing.test.tsx` holds the part of this that needs no browser: this
document and `copy.ts` agree, the four rules under "How the words are written", every link lands
on an anchor that exists and the only links off the page go to Hewn, one h1 and headings in order,
"Being built" in each section that describes a feature, "Sample" on every example, nothing drawn
as a button that is not one, and the known limits beside the two locks.
`app/src/styles/styles.test.ts` holds the style rules a browser is not needed for: the dark
colours are the same whether the page or the device chose them, and the fallback for a page
without script is in place.
