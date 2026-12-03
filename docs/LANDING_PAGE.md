# Kalux landing page: sections and exact copy

Written 2026-12-03, and brought in line with the built page the same day. Follows `DESIGN.md`.
The page has one job: a visitor understands in a few seconds what Kalux is and picks the door
that fits them.

Nothing is live, and the page says so. Every listing shown is a labelled sample. No testimonials,
user counts, partner logos or prices appear, because there are none yet.

Kalux stands alone (Joshua, 2026-12-03): its own programs, its own accounts and storage, its own
address. Hewn is a sibling product by the same builder. The two share an approach to privacy and
nothing else, and the page never says or suggests more than that.

The page is the home route of `app/`. Its words are in `app/src/components/landing/copy.ts` and
its anchors in `app/src/components/landing/sections.ts`; change them and this document together.

## Page details

- **Title:** Kalux: work, trade, connect
- **Description:** Find work, find a business, or find customers. Kalux is a private-by-default
  marketplace being built on Aleo.
- **Address:** `kalux.hewnaccounting.com`, an origin of its own. Nothing is served there yet.
- **Themes:** light and dark, following the device, with a switch. The switch's choice is the one
  thing the page remembers on the device.
- **Nothing else leaves or stays:** no analytics, no cookies, no request to another site. Fonts and
  icons are bundled.

## Saying it is not built (rule K-04)

The words below describe what Kalux will do, in the present tense, so the page has to say plainly
that none of it exists yet. It does so in five places:

- the tag **Being built** beside the logo in the top bar (beside the hero's eyebrow on a phone);
- the status line under the hero (section 3);
- the tag **Being built** at the head of sections 4 to 9;
- the word **Sample** on every example;
- the line under the closing doors (section 12), and the status line again in the footer.

No button on the page leads into the app, because there is no app to enter. The doors scroll to
the section written for that visitor.

## 1. Navigation

Logo at the left, with the tag "Being built" beside it. Links: Discover, Jobs, Businesses,
Services, Opportunities, Messages, Profile. On this page each scrolls to its section (Discover to
the top, Jobs to 4, Businesses to 5, Services to the sample request inside 5, Opportunities to 6,
Messages to 8, Profile to 7). A light and dark switch at the right. Below 1024px the links
collapse into a menu that closes on Escape. A "Skip to the content" link comes first for the
keyboard.

## 2. Hero

- **Eyebrow:** Work · Trade · Connect
- **Headline:** Where People and Opportunity Connect.
- **Support:** Discover work, find businesses, connect with customers, and create opportunities.
  Kalux brings people and commerce together in one connected marketplace.
- **Three doors**, as large buttons of equal weight:

| Button | Line under it | Goes to |
|---|---|---|
| I'm looking for work | See jobs from local businesses and apply in private. | Section 4 |
| I run a business | Post jobs, answer customer requests, and be found. | Section 6 |
| I need work done | Find a business, or post what you need. | Section 5 |

- **Visual:** the river shapes from the logo, large and cropped, with the salmon and its cyan
  stripe. No photograph.

## 3. Status line

A thin band under the hero:

> Kalux is being built and is not live yet. The listings on this page are samples.

## 4. For people looking for work

- **Eyebrow:** Looking for work
- **Heading:** Find meaningful work.
- **Text:** Browse jobs from businesses near you: full-time, part-time, seasonal, contract,
  temporary and apprenticeships. Build your resume once. When you apply, it goes to that business
  and no one else.
- **Three points:**
  - Nobody can see where you applied, not even how many people applied.
  - Applying is free.
  - Interviews, offers and messages stay between you and the business.
- **Shown:** two or three sample job cards, marked "Sample".

## 5. For customers

- **Eyebrow:** Need work done
- **Heading:** Discover local businesses.
- **Text:** Look up businesses by the kind of work they do and where they do it. Or post what you
  need, and let the right businesses come to you.
- **Three points:**
  - Your request is read only by businesses in the field you pick.
  - A business learns who you are when you answer it, not before.
  - Reviews come only from real customers.
- **Shown:** a sample business listing and a sample request, marked "Sample".

## 6. For businesses

- **Eyebrow:** Running a business
- **Heading:** Connect with new customers.
- **Text:** List what you do and whether you are taking clients. See requests from customers in
  your field and answer the ones that fit. Post a job when you need hands.
- **Three points:**
  - One account for hiring and for finding customers.
  - Applicants and customer conversations are yours alone. No one sells them back to you.
  - Business-to-business postings sit alongside, under Opportunities.
- **Shown:** a sample of the request list as a business sees it, marked "Sample". Each row says
  "Customer not shown until they reply".

## 7. Relationships and the card

- **Eyebrow:** Over time
- **Heading:** Build lasting commercial relationships.
- **Text:** Every account carries a Kalux card. It belongs to you and cannot be sold or handed
  on, and it shows how long you have been here and that you are active. The people you work with
  can check it, and you decide what else they see.
- **Shown:** a sample card, marked "Sample". It carries no date and no count: the name reads
  "Your name", and "On Kalux since" reads "The day you join".

## 8. Private by default

- **Eyebrow:** How it is built
- **Heading:** Private by default. Public on purpose.
- **Text:** People have to be able to find each other, so some things are public: a job posting,
  a business listing. Everything else starts private, and you choose who sees it.
- **A three-column table:**

| Public, so you can be found | Yours to show | Private, always |
|---|---|---|
| Job postings | Your resume | Your messages |
| Business listings | Your work history and credentials | Who applied to what |
| That your account exists, and since when | A request for work | Offers and agreements |

- **Under it, "Two locks on every message":** A message is sealed to the other person's account on
  Aleo. Inside that, it is sealed again with a key only the two of you hold. We are adding a third
  layer, built to hold against quantum computers.
- **The known limits, stated with it** (`ARCHITECTURE.md` requires them on any page that describes
  the locks): Two limits to know about: the key the two of you hold does not change over time yet,
  and nothing sent to Aleo is ever deleted.
- **Drawn beside it:** the message inside two boxes, one for each lock, with the third layer as a
  dashed box around them marked "Planned".
- **And, "No server":** Kalux has no company database. Your account lives in your wallet and on
  your own device.
- **Small print:** This is how Kalux is being built. It is not live yet.

## 9. What it costs

- **Heading:** What it costs
- **Text:** Applying to jobs is free. Businesses pay a small fee to post a job, and customers pay a
  small fee to post a request. A fee of about one cent on each transaction goes to the Kalux
  Foundation, which pays for running the network side of Kalux. Prices are not set yet.
- **Under it, the same as a short list:** Applying to a job: Free. Posting a job: A small fee, not
  set yet. Posting a request: A small fee, not set yet. Each transaction: About one cent, to the
  Kalux Foundation.

## 10. Hewn (the evergreen band)

- **Heading:** Hewn helps businesses operate. Kalux helps businesses connect.
- **Text:** Kalux is a sibling of Hewn, open-source accounting and payroll on Aleo, from the same
  builder. The two share an approach to privacy and a little cyan, and nothing else: Kalux has its
  own programs, its own accounts and its own address.
- **Link:** Visit Hewn (hewnaccounting.com)
- The band's top edge is the page's one river curve.

## 11. Questions

| Question | Answer |
|---|---|
| Is Kalux live? | Not yet. It is being built, and this page shows what it will do. |
| Do I need a wallet? | To look around, no. To create an account, yes: you will need the Shield wallet. Your messages and applications are private records on the Aleo network, and the wallet is what signs them and reads them back for you. |
| What can other people see about me? | What you publish: a job posting or a business listing. Your resume, your messages and where you applied stay private unless you show them. |
| Where is my data kept? | In your wallet and on your own device, encrypted. Kalux has no company server holding it. |
| What does it cost? | Applying is free. Posting a job or a request has a small fee, and about one cent per transaction goes to the Kalux Foundation. Prices are not set yet. |
| What is Aleo? | A blockchain built for privacy. It lets an app prove something is true without showing the details behind it. |
| How is Kalux related to Hewn? | The same builder and the same approach to privacy, and nothing else in common: Kalux has its own programs, its own accounts and its own address. Hewn is for running a business; Kalux is for finding work, customers and businesses. |

## 12. Closing

- **Heading:** Which one are you?
- The three doors again, smaller.
- **Under them:** Accounts are not open yet. Each door shows what is planned for you.

## 13. Footer (evergreen)

Logo, the tagline "Work · Trade · Connect", the navigation links, a link to Hewn ("Visit Hewn"),
the line "Built in the Pacific Northwest." and the status line from section 3 again.

The name is inspired by the Sahaptin word for sockeye salmon. Whether the page says so, and how,
waits on review with language and cultural representatives, as the brand brief requires. Until
then the page says nothing about where the name comes from, and a test keeps it so.

## The samples

None is a real posting, business or person. Businesses are described, not named, so no sample can
be mistaken for a real business. No sample shows a pay figure, a date or a count.

| Where | Sample |
|---|---|
| 4 | Harvest crew, cherries. A family orchard. Wenatchee, WA, on site. Seasonal. |
| 4 | Apprentice electrician. An electrical contractor. Yakima, WA, on site. Apprenticeship. |
| 4 | Bookkeeper. A hardware store. Hood River, OR, hybrid. Part-time. |
| 5 | Business listing: A two-bay auto shop. Auto repair. Brakes, tires, oil changes and inspections. Ellensburg, WA and nearby. Taking clients. |
| 5 | Request: "Our fence came down in the wind, about 40 feet of cedar. Looking for someone who can rebuild it this month." Fencing. Near Ellensburg, WA. Shown to: businesses in Fencing. |
| 6 | Requests in your field (Fencing): the fence request above; "A new gate for a gravel driveway, 12 feet wide." near Cle Elum, WA; "Repair a sagging chain-link run behind a shop." near Yakima, WA. |
| 7 | Kalux card: Your name. Kind of account: Worker. On Kalux since: The day you join. Activity: Active. Cannot be sold or handed on. |

## Checks before it ships

Phone (375px), tablet (768px), desktop (1440px); light and dark; keyboard only, with visible
focus; text contrast; no claim on the page that is not true on the day.

`app/src/components/landing/landing.test.tsx` holds the part of this that needs no browser: every
link lands on an anchor that exists, one h1 and headings in order, "Being built" in each section
that describes a feature, "Sample" on every example, the known limits beside the two locks, and a
list of claims the words may never make.
