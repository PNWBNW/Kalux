// Every word on the landing page and the page for a wrong address. The source is
// docs/LANDING_PAGE.md: change the words there and here together (landing.test.tsx
// checks that the two agree).
//
// Nothing is live yet, so nothing here may say or suggest that it is (rule K-04). A
// sentence that describes a feature says so itself, in the future tense or with "being
// built", "planned" or "yet": the reader should never need a tag from a screen earlier.
// The salmon and the river are the visitor's strength, so no word here comes from
// fishing. landing.test.tsx holds both rules.
//
// The product's name, tagline and address come from @kalux/core, written once there.

import { PRODUCT_NAME, PRODUCT_TAGLINE, PRODUCT_URL } from "@kalux/core";

export const SITE = {
  name: PRODUCT_NAME,
  title: `${PRODUCT_NAME}: work, trade, connect`,
  description:
    `Find work, find a business, or find customers. ${PRODUCT_NAME} is a private-by-default marketplace being built on Aleo.`,
  url: PRODUCT_URL,
  tagline: PRODUCT_TAGLINE,
  imageAlt: `The ${PRODUCT_NAME} logo on evergreen`,
} as const;

// The sibling product. A link out and nothing else: the two apps share no programs,
// accounts, storage or code.
export const SIBLING = {
  name: "Hewn",
  url: "https://hewnaccounting.com",
} as const;

export const LABELS = {
  sample: "Sample",
  beingBuilt: "Being built",
  skip: "Skip to the content",
  nav: "Main",
  menu: "Menu",
  toDark: "Switch to the dark theme",
  toLight: "Switch to the light theme",
  home: `${PRODUCT_NAME}, top of the page`,
  notFound: "Wrong address",
} as const;

// The four features built in the app over programs that are not deployed yet (reviews,
// credentials, the business mark, opportunities) each end on this line, so the visitor
// reads, beside the feature, that it is built and when it opens.
const OPENS_LATER = `will open when ${PRODUCT_NAME}'s programs are live on the Aleo network`;

export const STATUS =
  `${PRODUCT_NAME} is being built and is not live yet. The listings on this page are samples.`;

export const HERO = {
  eyebrow: SITE.tagline,
  headline: "Where People and Opportunity Connect.",
  support:
    `${PRODUCT_NAME} is being built as a marketplace for work and trade between real people and businesses, private by default. Your applications and messages will be sealed, nobody will sell your data, and no company server will hold it.`,
  doorsLabel: "Which one are you?",
} as const;

// The three doors. Equal weight, always in this order.
export const DOORS = {
  work: {
    title: "I'm looking for work",
    line: "You will see jobs from local businesses and apply in private.",
  },
  business: {
    title: "I run a business",
    line: "You will post jobs, answer requests, and be found.",
  },
  customers: {
    title: "I need work done",
    line: "You will find a business, or post what you need.",
  },
} as const;

// The names of the page's own links, by the section each one scrolls to.
export const NAV = {
  work: "For workers",
  customers: "For customers",
  business: "For businesses",
  card: "The card",
  privacy: "Privacy",
  cost: "Cost",
  questions: "Questions",
} as const;

export type Audience = {
  eyebrow: string;
  heading: string;
  text: string;
  points: readonly string[];
};

export const WORK: Audience = {
  eyebrow: "Looking for work",
  heading: "Find meaningful work.",
  text: `You will be able to browse jobs from businesses near you: full-time, part-time, seasonal, contract, temporary and apprenticeships. You will build your resume once and choose which facts from it each business sees. When you apply, it will go to that business and no one else. A business you worked for will be able to vouch for you with a credential, which you will keep and show to whom you choose. Credentials are built and ${OPENS_LATER}.`,
  points: [
    "Nothing public will show where you applied, or how many people applied. Shield's proving service, which builds each proof for your wallet, will see which posting you applied to, though not what you wrote.",
    `Applying will carry no fee from ${PRODUCT_NAME}, only the Aleo network's own fee.`,
    "Interviews, offers and messages will be sealed between you and the business.",
  ],
};

export const CUSTOMERS: Audience = {
  eyebrow: "Need work done",
  heading: "Discover local businesses.",
  text: "You will be able to look up businesses by the kind of work they do and where they do it. Or you will post what you need on the board, or send it only to the businesses you pick.",
  points: [
    "On the board, your request will be public words that do not name you, though Shield's proving service will see which account posted it. Businesses will answer under the field they list themselves in, and which business answered will be public. One will learn who you are only when you write back.",
    "You will also be able to send a request only to the businesses you pick. It will go sealed to each one, and each will hold proof that it came from your account.",
    `You will be able to review a business once for each job offer from it that you accepted. The review will be public and will not name you, though the business, and Shield's proving service while it builds the proof, will be able to tell it was you. Reviews are built and ${OPENS_LATER}.`,
  ],
};

export const BUSINESS: Audience = {
  eyebrow: "Running a business",
  heading: "Connect with new customers.",
  text: "You will be able to list what you do and whether you are taking clients, see requests from customers in your field and answer the ones that fit, and post a job when you need hands.",
  points: [
    "One account will cover hiring and finding customers.",
    "Applicants and customer conversations will be yours alone. No one will sell them back to you. When you answer a request on the board, that you answered it will be public.",
    `Under Opportunities, businesses will post work for other businesses, and each response will start with a message signed in the responding business's wallet. Opportunities are built and ${OPENS_LATER}.`,
    `A marker the ${PRODUCT_NAME} admin adds will be able to check that your website or DNS names your account. Once you accept the mark, the words "Domain checked:" and your domain will show beside your business name. Marks are built and ${OPENS_LATER}. No marker has been added yet, and there is no address to ask one.`,
  ],
};

export const CARD = {
  eyebrow: "Over time",
  heading: "Build lasting commercial relationships.",
  text: `Every account will carry a ${PRODUCT_NAME} card. It will be yours alone, never sold or handed on, and it will show how long you have been here. The people you work with will be able to check it. You will be able to hide it, which asks apps not to draw it; anyone reading Aleo will still be able to see that it was issued, to which account, and when.`,
} as const;

export const PRIVACY = {
  eyebrow: "Privacy",
  heading: "Private by default. Public on purpose.",
  text: "People have to be able to find each other, so some things will be public: a job posting, a business listing. Everything else will start private, and you will choose who sees it.",
  levels: [
    {
      key: "public",
      title: "Public, so you can be found",
      items: [
        "Job postings",
        "Business listings",
        "That your account exists, and since when",
        "A request on the board, without your name",
        "Opportunities one business posts for others",
        "Reviews of a business, without the writer's name",
        "A business's mark, its domain and who checked it",
        "That a business vouched for someone, and when, not for whom",
      ],
    },
    {
      key: "yours",
      title: "Yours to show",
      items: ["Your resume", "Your work history and credentials", "A request you send to businesses you pick"],
    },
    {
      key: "private",
      title: "Private, always",
      items: ["Your messages", "Who applied to what (nothing public shows it)", "Offers and agreements"],
    },
  ],
  locks: {
    title: "Two locks on your messages",
    text: "A message will be sealed to the other person's account on Aleo. Inside that, it will be sealed again with a key only the two of you hold. That key will come from two key exchanges together, P-256 and ML-KEM-768, so reading the message will take breaking both, and ML-KEM-768 is built to hold against quantum computers. The outer lock will be Aleo's own, which is not built to hold against them.",
    limits:
      "Limits to know about: the key the two of you hold does not change over time yet, and nothing sent to Aleo is ever deleted. The first message each of you sends, which makes that key, will have only the outer lock, so it and who writes to whom are not built to hold against quantum computers. Shield's proving service will see each first message as it is sent, and for every message, which account sent it and who it goes to. Those first messages, and any application you send, will be signed in your wallet, so whoever gets them will hold proof that your account sent them.",
    diagram: {
      caption: "A message inside two locks. The inner lock is built to hold against quantum computers; the outer lock, on Aleo, is not.",
      outer: "Lock one: sealed to the other person's account on Aleo",
      outerNote: "Aleo's own lock. Not built to hold against quantum computers.",
      inner: "Lock two: sealed again with a key only the two of you hold",
      innerNote: "Made from P-256 and ML-KEM-768 together. Built to hold against quantum computers.",
      message: "Your message",
    },
  },
  noServer: {
    title: "No server",
    text: `${PRODUCT_NAME} will have no company server and no company database. Your account will live on your own device, encrypted, and what you send will travel as sealed records on the Aleo network.`,
  },
  smallPrint: `This is how ${PRODUCT_NAME} is being built. It is not live yet.`,
} as const;

export const COST = {
  heading: "What it will cost",
  text: "Prices are not set yet. This is what is planned.",
  rows: [
    { who: "Applying to a job", what: `No fee from ${PRODUCT_NAME}` },
    { who: "Posting a job", what: "A small fee" },
    { who: "Posting a request for work", what: "A small fee" },
    { who: "Anything sent on Aleo", what: "The network's own fee, shown in Shield before you approve" },
  ],
} as const;

export const QUESTIONS = {
  heading: "Questions",
  items: [
    {
      q: `Is ${PRODUCT_NAME} live?`,
      a: "Not yet. Much of it is written and tested, but none of it runs on the Aleo network yet, so no account can be used for real. This page shows what it will do.",
    },
    {
      q: "Will I need a wallet?",
      a: "You will not need one to look around. To create an account you will need the Shield wallet. Your messages and applications will be private records on the Aleo network, and the wallet will sign them and read them back for you.",
    },
    {
      q: "What will other people see about me?",
      a: "They will see what you publish, such as a job posting or a business listing, and that your account exists and since when. A request you post on the board will be public words without your name, and one you send privately will go only to the businesses you pick. Your resume and your messages will stay private unless you show them, and nothing public will show where you applied.",
    },
    {
      q: "Where will my data be kept?",
      a: `It will be kept on your own device, encrypted, and as sealed records on the Aleo network that only you and the people you send them to will be able to open. Nothing sent to Aleo is ever deleted. ${PRODUCT_NAME} will have no company server holding it.`,
    },
    {
      q: "What will it cost?",
      a: `Applying to a job will carry no fee from ${PRODUCT_NAME}. Posting a job or a request for work will carry a small fee. Anything sent on Aleo will also carry the network's own fee, which Shield will show before you approve. Prices are not set yet.`,
    },
    {
      q: "What is Aleo?",
      a: "A blockchain built for privacy. It lets an app prove something is true without showing the details behind it.",
    },
    {
      q: `How is ${PRODUCT_NAME} related to Hewn?`,
      a: `They come from the same builder and share an approach to privacy, and nothing else: ${PRODUCT_NAME} will have its own programs and its own accounts. Hewn is for running a business, and ${PRODUCT_NAME} is being built for finding work, customers and businesses.`,
    },
  ],
} as const;

export const SIBLING_NOTE = {
  heading: `${PRODUCT_NAME} and Hewn`,
  text: `${PRODUCT_NAME} is a sibling of Hewn, open-source accounting and payroll on Aleo, from the same builder. The two share an approach to privacy and nothing else: ${PRODUCT_NAME} will have its own programs and its own accounts.`,
  link: "Visit Hewn",
} as const;

export const CLOSING = {
  heading: "Accounts are not open yet.",
  text: `${PRODUCT_NAME} is still being built, and there is nothing to join today. Until it opens, each door shows what is planned for you.`,
  doorsLabel: "What is planned, by who you are",
} as const;

export const FOOTER = {
  navLabel: "On this page",
  elsewhereLabel: "Elsewhere",
  builtIn: "Built in the Pacific Northwest.",
} as const;

// The page a wrong address gets.
export const NOT_FOUND = {
  title: `${PRODUCT_NAME}: page not found`,
  heading: "That page is not here",
  text: `The address may be mistyped. ${PRODUCT_NAME} is still being built, so a page may also have moved, or not be here yet.`,
  link: "Find your way back to the front page",
} as const;

// The examples drawn on the page. None is a real posting, business or person, and each
// is shown with the word "Sample" on it.
export const SAMPLES = {
  jobsLabel: "Sample job postings",
  jobs: [
    {
      title: "Harvest crew, cherries",
      business: "A family orchard",
      place: "Wenatchee, WA",
      mode: "On site",
      kind: "Seasonal",
    },
    {
      title: "Apprentice electrician",
      business: "An electrical contractor",
      place: "Yakima, WA",
      mode: "On site",
      kind: "Apprenticeship",
    },
    {
      title: "Bookkeeper",
      business: "A hardware store",
      place: "Hood River, OR",
      mode: "Hybrid",
      kind: "Part-time",
    },
  ],
  listingLabel: "Sample business listing",
  listing: {
    name: "A two-bay auto shop",
    field: "Auto repair",
    area: "Ellensburg, WA and nearby",
    status: "Taking clients",
    about: "Brakes, tires, oil changes and inspections.",
  },
  requestLabel: "Sample request",
  request: {
    title: "A request for work",
    words:
      "Our fence came down in the wind, about 40 feet of cedar. Looking for someone who can rebuild it this month.",
    field: "Fencing",
    area: "Near Ellensburg, WA",
    visibility: "On the board for anyone to read. Open to answers from businesses listed in Fencing.",
  },
  inboxLabel: "Sample request list, as a business will see it",
  inbox: {
    title: "Requests in your field",
    field: "Fencing",
    hidden: "Customer not shown until they reply",
    note: "A business will be able to answer a request or pass on it.",
    rows: [
      {
        words:
          "Our fence came down in the wind, about 40 feet of cedar. Looking for someone who can rebuild it this month.",
        area: "Near Ellensburg, WA",
      },
      {
        words: "A new gate for a gravel driveway, 12 feet wide.",
        area: "Near Cle Elum, WA",
      },
      {
        words: "Repair a sagging chain-link run behind a shop.",
        area: "Near Yakima, WA",
      },
    ],
  },
  cardLabel: `Sample ${PRODUCT_NAME} card`,
  card: {
    label: `${PRODUCT_NAME} card`,
    name: "Your name",
    rows: [
      { term: "Kind of account", value: "Worker" },
      { term: `On ${PRODUCT_NAME} since`, value: "The day you join" },
    ],
    bound: "Cannot be sold or handed on",
  },
} as const;
