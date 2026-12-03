// Every word on the landing page. The source is docs/LANDING_PAGE.md: change the words
// there and here together. Nothing is live yet, so nothing here may say or suggest that
// it is (rule K-04); landing.test.ts reads this file for claims that would.

export const SITE = {
  name: "Kalux",
  title: "Kalux: work, trade, connect",
  description:
    "Find work, find a business, or find customers. Kalux is a private-by-default marketplace being built on Aleo.",
  url: "https://kalux.hewnaccounting.com",
  tagline: "Work · Trade · Connect",
} as const;

// The sibling product. A link out and nothing else: the two apps share no programs,
// accounts, storage or code.
export const SIBLING = {
  name: "Hewn",
  url: "https://hewnaccounting.com",
  shownUrl: "hewnaccounting.com",
} as const;

export const LABELS = {
  sample: "Sample",
  beingBuilt: "Being built",
  planned: "Planned",
  skip: "Skip to the content",
  menu: "Menu",
  toDark: "Switch to the dark theme",
  toLight: "Switch to the light theme",
  home: "Kalux, top of the page",
} as const;

export const STATUS =
  "Kalux is being built and is not live yet. The listings on this page are samples.";

export const HERO = {
  eyebrow: SITE.tagline,
  headline: "Where People and Opportunity Connect.",
  support:
    "Discover work, find businesses, connect with customers, and create opportunities. Kalux brings people and commerce together in one connected marketplace.",
  doorsLabel: "Which one are you?",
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
  text: "Browse jobs from businesses near you: full-time, part-time, seasonal, contract, temporary and apprenticeships. Build your resume once. When you apply, it goes to that business and no one else.",
  points: [
    "Nobody can see where you applied, not even how many people applied.",
    "Applying is free.",
    "Interviews, offers and messages stay between you and the business.",
  ],
};

export const CUSTOMERS: Audience = {
  eyebrow: "Need work done",
  heading: "Discover local businesses.",
  text: "Look up businesses by the kind of work they do and where they do it. Or post what you need, and let the right businesses come to you.",
  points: [
    "Your request is read only by businesses in the field you pick.",
    "A business learns who you are when you answer it, not before.",
    "Reviews come only from real customers.",
  ],
};

export const BUSINESS: Audience = {
  eyebrow: "Running a business",
  heading: "Connect with new customers.",
  text: "List what you do and whether you are taking clients. See requests from customers in your field and answer the ones that fit. Post a job when you need hands.",
  points: [
    "One account for hiring and for finding customers.",
    "Applicants and customer conversations are yours alone. No one sells them back to you.",
    "Business-to-business postings sit alongside, under Opportunities.",
  ],
};

export const CARD = {
  eyebrow: "Over time",
  heading: "Build lasting commercial relationships.",
  text: "Every account carries a Kalux card. It belongs to you and cannot be sold or handed on, and it shows how long you have been here and that you are active. The people you work with can check it, and you decide what else they see.",
} as const;

export const PRIVACY = {
  eyebrow: "How it is built",
  heading: "Private by default. Public on purpose.",
  text: "People have to be able to find each other, so some things are public: a job posting, a business listing. Everything else starts private, and you choose who sees it.",
  levels: [
    {
      key: "public",
      title: "Public, so you can be found",
      items: [
        "Job postings",
        "Business listings",
        "That your account exists, and since when",
      ],
    },
    {
      key: "yours",
      title: "Yours to show",
      items: [
        "Your resume",
        "Your work history and credentials",
        "A request for work",
      ],
    },
    {
      key: "private",
      title: "Private, always",
      items: ["Your messages", "Who applied to what", "Offers and agreements"],
    },
  ],
  locks: {
    title: "Two locks on every message",
    text: "A message is sealed to the other person's account on Aleo. Inside that, it is sealed again with a key only the two of you hold. We are adding a third layer, built to hold against quantum computers.",
    limits:
      "Two limits to know about: the key the two of you hold does not change over time yet, and nothing sent to Aleo is ever deleted.",
    diagram: {
      caption:
        "A message inside two locks, with a third layer planned around them.",
      third: "A third layer, built to hold against quantum computers",
      outer: "Lock one: sealed to the other person's account on Aleo",
      inner: "Lock two: sealed again with a key only the two of you hold",
      message: "Your message",
    },
  },
  noServer: {
    title: "No server",
    text: "Kalux has no company database. Your account lives in your wallet and on your own device.",
  },
  smallPrint: "This is how Kalux is being built. It is not live yet.",
} as const;

export const COST = {
  heading: "What it costs",
  text: "Applying to jobs is free. Businesses pay a small fee to post a job, and customers pay a small fee to post a request. A fee of about one cent on each transaction goes to the Kalux Foundation, which pays for running the network side of Kalux. Prices are not set yet.",
  rows: [
    { who: "Applying to a job", what: "Free" },
    { who: "Posting a job", what: "A small fee, not set yet" },
    { who: "Posting a request", what: "A small fee, not set yet" },
    { who: "Each transaction", what: "About one cent, to the Kalux Foundation" },
  ],
} as const;

export const SIBLING_BAND = {
  heading: "Hewn helps businesses operate. Kalux helps businesses connect.",
  text: "Kalux is a sibling of Hewn, open-source accounting and payroll on Aleo, from the same builder. The two share an approach to privacy and a little cyan, and nothing else: Kalux has its own programs, its own accounts and its own address.",
  link: "Visit Hewn",
} as const;

export const QUESTIONS = {
  heading: "Questions",
  items: [
    {
      q: "Is Kalux live?",
      a: "Not yet. It is being built, and this page shows what it will do.",
    },
    {
      q: "Do I need a wallet?",
      a: "To look around, no. To create an account, yes: you will need the Shield wallet. Your messages and applications are private records on the Aleo network, and the wallet is what signs them and reads them back for you.",
    },
    {
      q: "What can other people see about me?",
      a: "What you publish: a job posting or a business listing. Your resume, your messages and where you applied stay private unless you show them.",
    },
    {
      q: "Where is my data kept?",
      a: "In your wallet and on your own device, encrypted. Kalux has no company server holding it.",
    },
    {
      q: "What does it cost?",
      a: "Applying is free. Posting a job or a request has a small fee, and about one cent per transaction goes to the Kalux Foundation. Prices are not set yet.",
    },
    {
      q: "What is Aleo?",
      a: "A blockchain built for privacy. It lets an app prove something is true without showing the details behind it.",
    },
    {
      q: "How is Kalux related to Hewn?",
      a: "The same builder and the same approach to privacy, and nothing else in common: Kalux has its own programs, its own accounts and its own address. Hewn is for running a business; Kalux is for finding work, customers and businesses.",
    },
  ],
} as const;

export const CLOSING = {
  heading: "Which one are you?",
  note: "Accounts are not open yet. Each door shows what is planned for you.",
} as const;

export const FOOTER = {
  navLabel: "On this page",
  elsewhereLabel: "Elsewhere",
  builtIn: "Built in the Pacific Northwest.",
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
  inboxLabel: "Sample request list, as a business sees it",
  inbox: {
    title: "Requests in your field",
    field: "Fencing",
    hidden: "Customer not shown until they reply",
    answer: "Answer",
    pass: "Pass",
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
  cardLabel: "Sample Kalux card",
  card: {
    label: "Kalux card",
    name: "Your name",
    rows: [
      { term: "Kind of account", value: "Worker" },
      { term: "On Kalux since", value: "The day you join" },
      { term: "Activity", value: "Active" },
    ],
    bound: "Cannot be sold or handed on",
  },
} as const;
