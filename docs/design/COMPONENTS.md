# Kalux components

Written 2026-12-03. The parts the app and the landing page are built from. Colours, type, spacing
and radius come from `docs/design/DESIGN.md` by token name. Every interactive part is at least 44px tall, has
a visible focus ring, and works with the keyboard alone.

## Controls

| Component | Variants | States | Notes |
|---|---|---|---|
| Button | Primary (evergreen), accent (salmon, one a screen), secondary (outline), quiet (text); medium and large | Rest, hover, focus, pressed, disabled, busy | The label says what happens: "Post this job", not "Submit" |
| Door | The three entry buttons | Rest, hover, focus, current | A title, one line under it, an arrow. Equal weight, side by side; stacked on a phone |
| Link | Inline, standalone | Rest, hover, focus, visited | Underlined inside body text |
| Text input, text area | With label, hint, error | Rest, focus, filled, error, disabled | Label above. The error sits below with an icon, never colour alone |
| Select, checkbox, radio, switch | | Same as input | Native elements, styled |
| Search bar | Words plus place | Empty, typing, results, none found | One field for what, one for where, one button |
| Filter bar | Chips that open a menu; a "clear all" | Off, on (with a count), open | Filters: kind of work, pay shown, place (on site, remote, hybrid), field of work, distance |
| Theme switch | Light, dark | | Follows the device until used |

## Navigation

| Component | Notes |
|---|---|
| Top bar | Logo; Discover, Jobs, Businesses, Services, Opportunities; Messages and Profile at the right, Messages with an unread count |
| Phone menu | The five links collapse behind a menu button; Messages and Profile stay visible |
| Category tiles | A field of work each (building, food, farm, auto, and so on): an icon, a name, a count when there is a real one |
| Breadcrumb, tabs, pagination | Tabs for the views inside an area (for a business under Jobs: Postings, Applicants) |
| Footer | Evergreen surface |

## Cards

All cards: the surface colour, a hairline border, 12px corners, no shadow. The whole card is one
link, with any second action a real button inside it.

| Card | Shows | Actions |
|---|---|---|
| Job | Title; business name with its verified mark if it has one; place and on site, remote or hybrid; kind of work; pay range if given; how long ago | Open; Apply; Save |
| Business profile | Name; field of work; area; "Taking clients" or not; rating once there are real reviews; card tenure ("On Kalux since…") | Open; Message; Request a quote |
| Service listing | What the business offers; from-price if given; area | Open; Ask about this |
| Request (a customer's need) | To the customer: their own words, the field, answers received. To a business in the field: the words and the area, never the customer's identity until they reply | Answer; Pass |
| Opportunity | A business-to-business posting: what is offered or sought | Open; Message |
| Listing (generic) | The base the others extend: eyebrow, title, two lines of meta, tags, one action | |

## People and trust

| Component | Notes |
|---|---|
| Worker profile | Name; headline; the resume, section by section, each with a "who can see this" control; credentials |
| Employer profile | Business name; what it does; open jobs; its card |
| Kalux card | The account's soulbound card: name, kind of account, since when, activity. Shown small on cards and full on the profile |
| Verified mark | Teal, with a check and the words: "Verified business", "Verified employer". Never a check alone; says who verified |
| Visibility tag | "Public", "Only you", "Shown to: …". Sits beside anything the owner can choose to show |
| Rating | Stars with the number and the count: "4.6 (38)". Hidden until there are real reviews |
| Review | Rating, text, the job it was for, the date, "Verified customer" |
| Connection request | Who is asking, their card, one line from them; Accept, Decline |
| Chain name | A name read from the chain, through `useShownName` or `<ChainName>` (`app/src/components/names/`). A name this app keeps back (`reservedMatch`, then the business impostor check) is never shown as a name: the account is shown in its place, under one plain line, "Name not shown: it reads like a name this app keeps back, so the account is shown in its place." Left out of the board, the directory and the private-request picker, counted in one line. A name the admin kept with `reserve_for`, held by that account, shows as a name |

## Messages and notices

| Component | Notes |
|---|---|
| Conversation list | The other party, what it is about (a posting, a request), the last line, unread mark |
| Message bubble | Mine and theirs; time; "Sending", "Sent", "Could not send, try again" |
| Structured message | An application, an interview time and place, an offer, an agreement, a status change: a small card inside the thread with its own actions |
| Application status | Applied, Seen, Interviewing, Offer sent, Hired, Not selected, Posting closed |
| Wallet prompt | Before anything is signed: what will be sent, to whom, what it costs, then "Approve in Shield" |
| Notification | A row: what happened, when, a link. Kinds: message, application, answer to a request, offer |
| Banner | Info, success, warning, error, each with an icon and text |
| Toast | For "Saved" and "Sent"; never the only place an error appears |
| Empty state | What this place is for and the one thing to do next |
| Skeleton | While the chain is being read; listings appear as they arrive |

## Calls to action

A heading, one line, and at most two buttons. On the landing page the closing one repeats the
three doors.
