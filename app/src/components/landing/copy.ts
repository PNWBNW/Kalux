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
  planned: "Planned",
  skip: "Skip to the content",
  nav: "Main",
  menu: "Menu",
  toDark: "Switch to the dark theme",
  toLight: "Switch to the light theme",
  home: `${PRODUCT_NAME}, top of the page`,
  notFound: "Wrong address",
} as const;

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
  text: "You will be able to browse jobs from businesses near you: full-time, part-time, seasonal, contract, temporary and apprenticeships. You will build your resume once. When you apply, it will go to that business and no one else.",
  points: [
    "Nobody will be able to see where you applied, or even how many people applied.",
    "Applying will be free.",
    "Interviews, offers and messages will stay between you and the business.",
  ],
};

export const CUSTOMERS: Audience = {
  eyebrow: "Need work done",
  heading: "Discover local businesses.",
  text: "You will be able to look up businesses by the kind of work they do and where they do it. Or you will post what you need, so the right businesses can answer.",
  points: [
    "Your request will be read only by businesses in the field you pick.",
    "A business will learn who you are when you answer it, not before.",
    "Reviews are planned for later, and only from real customers.",
  ],
};

export const BUSINESS: Audience = {
  eyebrow: "Running a business",
  heading: "Connect with new customers.",
  text: "You will be able to list what you do and whether you are taking clients, see requests from customers in your field and answer the ones that fit, and post a job when you need hands.",
  points: [
    "One account will cover hiring and finding customers.",
    "Applicants and customer conversations will be yours alone. No one will sell them back to you.",
    "Business-to-business postings, under Opportunities, are planned for later.",
  ],
};

export const CARD = {
  eyebrow: "Over time",
  heading: "Build lasting commercial relationships.",
  text: `Every account will carry a ${PRODUCT_NAME} card. It will be yours alone, never sold or handed on, and it will show how long you have been here. The people you work with will be able to check it, and you will decide what else they see.`,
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
        "That a request exists, and when",
      ],
    },
    {
      key: "yours",
      title: "Yours to show",
      items: ["Your resume", "Your work history and credentials", "What a request says"],
    },
    {
      key: "private",
      title: "Private, always",
      items: ["Your messages", "Who applied to what", "Offers and agreements"],
    },
  ],
  locks: {
    title: "Two locks on every message",
    text: "A message will be sealed to the other person's account on Aleo. Inside that, it will be sealed again with a key only the two of you hold. A third layer, built to hold against quantum computers, is planned.",
    limits:
      "Two limits to know about: the key the two of you hold does not change over time yet, and nothing sent to Aleo is ever deleted.",
    diagram: {
      caption: "A message inside two locks, with a third layer planned around them.",
      third: "A third layer, built to hold against quantum computers",
      outer: "Lock one: sealed to the other person's account on Aleo",
      inner: "Lock two: sealed again with a key only the two of you hold",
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
    { who: "Applying to a job", what: "Free" },
    { who: "Posting a job", what: "A small fee" },
    { who: "Posting a request for work", what: "A small fee" },
  ],
} as const;

export const QUESTIONS = {
  heading: "Questions",
  items: [
    {
      q: `Is ${PRODUCT_NAME} live?`,
      a: "Not yet. It is being built, and this page shows what it will do.",
    },
    {
      q: "Will I need a wallet?",
      a: "You will not need one to look around. To create an account you will need the Shield wallet. Your messages and applications will be private records on the Aleo network, and the wallet will sign them and read them back for you.",
    },
    {
      q: "What will other people see about me?",
      a: "They will see what you publish, such as a job posting or a business listing, and that your account exists and since when. If you post a request, the fact that it exists will be public and what it says will not. Your resume, your messages and where you applied will stay private unless you show them.",
    },
    {
      q: "Where will my data be kept?",
      a: `It will be kept on your own device, encrypted, and as sealed records on the Aleo network that only you and the people you send them to will be able to open. Nothing sent to Aleo is ever deleted. ${PRODUCT_NAME} will have no company server holding it.`,
    },
    {
      q: "What will it cost?",
      a: "Applying to a job will be free. Posting a job or a request for work will carry a small fee. Prices are not set yet.",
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
  text: `The address may be mistyped. ${PRODUCT_NAME} is still being built, and so far it is one page.`,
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
    visibility: "Shown to: businesses in Fencing",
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
