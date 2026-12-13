# Kalux design system

Kalux is a marketplace for work and trade, on Aleo, from the Pacific Northwest. It should read as a
dependable place for real people and businesses: a farmer hiring for harvest, a contractor looking
for clients, a customer looking for a mechanic. Modern regional craft, never crypto.

The direction comes from the brand brief, the logo and Hewn (the sibling app). It was not checked
against real marketplace sites: the reference library was not reachable when this was written.

## Colour

Every colour has one job. Contrast figures are against the surface named.

### Light (default)

| Token | Value | Role | Contrast |
|---|---|---|---|
| `--bg` | `#F5EFE0` warm cream | Page background | |
| `--surface` | `#FFFFFF` | Cards, inputs, menus | |
| `--surface-sunk` | `#E9DFC8` river stone | Bands, chips, table stripes | |
| `--text` | `#101B25` deep navy | Body text | 15.2 on bg |
| `--text-muted` | `#4A5A52` | Secondary text, captions | 6.4 on bg |
| `--primary` | `#173F35` evergreen | Primary buttons, links, headings that carry the brand | 10.2 on bg |
| `--on-primary` | `#F5EFE0` | Text on evergreen | 10.2 |
| `--accent` | `#B94C38` salmon red | One accent a screen: the second call to action, a count, a highlight. Fills only | white on it 5.1 |
| `--accent-text` | `#A94A30` | Salmon as text (eyebrows, the tagline) | 4.9 on bg |
| `--tie` | `#18DCCB` Hewn cyan | Decoration only: the stripe, a thin rule, a dot. Never text or a control on light | 1.5 on bg |
| `--teal` | `#2F6F66` | Informational: verified marks, links inside dark-on-light tags | 5.1 on bg |
| `--sage` | `#879C82` | Decoration and illustration only | |
| `--border` | `#D8CDB4` | Hairlines on cream | |
| `--border-strong` | `#7C8A80` | Input outlines | 3.2 on bg |
| `--success` `#1F7A4D` · `--warning` `#8A5A00` · `--danger` `#A32D1F` | | Status text and icons | all above 4.5 |

### Dark

| Token | Value | Role | Contrast |
|---|---|---|---|
| `--bg` | `#101B25` deep navy | Page background | |
| `--surface` | `#17252F` | Cards, inputs | |
| `--surface-sunk` | `#0B141C` | Bands | |
| `--text` | `#F5EFE0` | Body text | 15.2 |
| `--text-muted` | `#A9B5AE` | Secondary text | 8.2 |
| `--primary` | `#7FB5AC` river teal, lightened | Primary buttons and links | 7.6 |
| `--on-primary` | `#101B25` | Text on the primary | 7.6 |
| `--accent` | `#B94C38` | Fills, with white text | 5.1 |
| `--accent-text` | `#E08A6C` | Salmon as text | 6.7 |
| `--tie` | `#18DCCB` | The focus ring, the stripe, small highlights | 10.1 |
| `--border` | `#263642` · `--border-strong` `#5E7180` | | |

Evergreen with cream is the third surface (`.on-evergreen`): the footer, one feature band, the app
icon. On it, text is cream, the accent text `#E9A88E`, and cyan may be used for small highlights
(6.8).

| Token | Value | Role |
|---|---|---|
| `--evergreen` | `#173F35` | The evergreen surface's own colour, the same in light and dark: its background, and any edge drawn into it from outside (the river curve above the footer) |

Rules: evergreen leads, salmon is rare, cyan is a trace. No gradients on text, no neon, no glass.

## Typography

- **Display:** Montserrat 700 and 800, the logo's face. Headings and the wordmark only.
- **Text:** Inter 400, 500 and 600. Everything else.
- Both are bundled with the app (no font host is called).

| Token | Size / line | Use |
|---|---|---|
| `--step-5` | clamp(2.5rem, 6vw, 4.25rem) / 1.05 | Page headline |
| `--step-4` | clamp(2rem, 4vw, 3rem) / 1.1 | Section headings |
| `--step-3` | 1.75rem / 1.2 | Sub-headings |
| `--step-2` | 1.375rem / 1.3 | Card titles, lead paragraphs |
| `--step-1` | 1.125rem / 1.55 | Large body |
| `--step-0` | 1rem / 1.6 | Body |
| `--step--1` | 0.875rem / 1.5 | Captions, meta |
| `--step--2` | 0.75rem / 1.4, tracked 0.12em, uppercase | Eyebrows and labels |

Headlines are tracked -0.02em. Body lines stay under 70 characters.

## Spacing and layout

A 4px base: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128. Sections are 96px apart on desktop and 64px on
a phone. Content is 1200px wide at most, text columns about 30rem (lines stay under 70 characters), with 24px gutters (16px on a phone).

## Shape and depth

- Radius: 6px (inputs, chips), 12px (cards, buttons), 24px (large panels), full (pills, avatars).
- Borders do most of the work. One shadow, for things that float (menus, dialogs):
  `0 8px 24px rgb(16 27 37 / 0.12)`.
- The river: sections may end in a slow curved edge taken from the logo's wave. One a page.

## Components

- **Button:** primary (evergreen fill), accent (salmon fill, one a screen), secondary (outline),
  quiet (text). 44px tall at least. Hover darkens 8%; focus shows a 2px ring (evergreen on light,
  cyan on dark) with a 2px gap; disabled drops to 45% and loses the pointer.
- **Link:** primary colour, underlined on hover and always inside body text.
- **Input, select, search:** white surface, strong border, 12px radius, label above, error text
  below in the danger colour with an icon.
- **Card:** surface, hairline border, 12px radius, no shadow. Kinds: listing, job, business
  profile, service.
- **Chip and tag:** sunk surface, 6px radius. A **verified** tag uses teal with a check.
- **Navigation:** logo left; Discover, Jobs, Businesses, Services, Opportunities; Messages and
  Profile right. On a phone the five collapse into a menu; Messages and Profile stay.
- **Also:** category tiles, filter bar, rating, review, notification, connection request, message
  bubble, footer (evergreen).

## Imagery and icons

- Icons: Lucide, 1.75px stroke, the text colour. Never emoji.
- Illustration: the river shapes from the logo, large and cropped, in evergreen, sage and stone,
  with a single salmon and its cyan stripe. No fish clip art, no patterns borrowed from Indigenous
  art, no stock landscapes.
- Photos, when there are real ones: people at work, natural light.

## Patterns

- **The three doors.** The app's entry is three buttons of equal weight: "I'm looking for work",
  "I run a business", "I need work done". They are never ranked by colour; the one the visitor is
  in is marked as current.
- **Visibility is always stated.** Anything a person can choose to show carries a tag saying who
  sees it now: "Public", "Only you", "Shown to: …".
- **Samples are labelled.** Until there are real listings, every example carries the word
  "Sample".

The parts themselves are listed in `docs/design/COMPONENTS.md`; the landing page's sections and words in
`docs/design/LANDING_PAGE.md`.

## Voice

The salmon and the river stand for the visitor's own strength: finding the way, going upstream,
arriving. The visitor is never the prey. So no page, title or description uses a word from
fishing: no catch, hook, bait, lure, net, reel, cast, tackle or angle, no "land a job", "school
of" or "plenty of fish". The landing page's test holds the list.

## In code

Built for the landing page (2026-12-03): Next.js, React and Tailwind, exported as a static site
from `app/`. `app/src/styles/tokens.css` holds these values as CSS variables, with Tailwind's
theme reading them in `app/src/app/globals.css`. Pages use the names, never raw values. The parts
are in `app/src/components/`; the logo and icons are in `brand/`.

- Dark is chosen by the switch or the device. A page whose script has not run still follows the
  device, and shows no control that needs script.
- Text columns are 30rem, and 33rem for the larger lead text, which keeps body lines under 70
  characters.
- Each section pads half the section spacing above and below (32px on a phone, 48px on a wide
  screen), so two sections sit 64px and 96px apart.
