// The words for resume facts attached to an application: picking them on the Apply panel, the room
// one signed record has for them, what the business will see and what stays hidden, the root and
// what it links, and the facts a business reads on an application it received. Plain and direct, no
// dashes for pauses, nothing from fishing. A disclosure proves that a fact belongs to the resume
// behind a root, never that it is true (rule K-04), and every page says so.

const n = (x: number) => x.toLocaleString("en-US");
const facts = (count: number) => (count === 1 ? "1 fact" : `${n(count)} facts`);

export const APPLY_FACTS = {
  // ---- The applicant ----
  legend: "Resume facts to attach",
  hint: "Pick the facts the business may see. Only those go, inside the sealed application, with what proves each one belongs to your resume. The rest stay in your account.",
  noResume: "No resume is kept in this account yet, so your application carries your name and your note. Add facts on Your resume to attach them.",
  addFacts: "Go to your resume",
  damaged: "Your resume did not read, so no facts can be attached. Nothing was changed.",
  preparing: "Making your resume's root, kept in this account before anything is shown",
  prepareFailed: "Your resume's root could not be made, so no facts can be attached.",
  tryAgain: "Try again",

  room: {
    heading: "Room in one signed record",
    // `left` bytes of `limit` free; `more` more facts fit, the shortest first.
    fits: (left: number, limit: number) => `${n(left)} of ${n(limit)} bytes free.`,
    more: (count: number) => (count === 0 ? "No more facts fit beside these." : `Room for ${facts(count)} more, the shortest first.`),
    none: (count: number) => (count === 0 ? "No fact fits beside this note. Shorten the note to attach facts." : `Up to ${facts(count)} fit beside this note, the shortest first.`),
    over: (over: number, most: number, chosen: number) =>
      `Too long by ${n(over)} bytes, so nothing can be sent. With this note at most ${facts(most)} fit, the shortest first, and you picked ${n(chosen)}. Untick some, or shorten the note.`,
    tooBig: "No room for this one beside the facts picked",
    why: "Each fact takes about 360 bytes for its salt and the six hashes that prove it, plus its words, which take about a third more room once coded. The note and your name take room too.",
  },

  preview: {
    facts: "Resume facts",
    none: "None attached",
    count: (count: number) => `${facts(count)}, shown below as the business will see them`,
    readerHeading: "What the business will see of your resume",
    readerText: "This is the business's own check, run on the very facts that will go.",
    hiddenHeading: "What stays hidden",
    hidden: (count: number) =>
      count === 0
        ? "Every fact of your resume is picked. The business still cannot tell how many places of the 64 hold a fact."
        : `${facts(count)} of your resume stay in your account. The business sees only that places it was not shown exist, not what they hold or how many hold a fact.`,
  },

  root: {
    heading: "Your resume's root",
    none: "Your resume gets a root when you first pick a fact to show.",
    linked:
      "Every business you send facts to sees this same root, until you change your resume or make a new root. Two businesses who compare roots can tell they were shown parts of the same resume, and so can one business given two applications.",
    newRoot: "Make a new root",
    newRootHint: "Facts you send after this carry a new root, which cannot be matched to the old one. Facts already sent keep the old one. A fact shown under both roots still reads the same, so its words can link them.",
    renewed: "A new root is made. Facts you attach from now on carry it.",
    renewFailed: "A new root could not be made. Nothing was changed.",
    changedElsewhere: "Your resume changed in another tab, so no new root was made. This page read it again.",
    picksCleared: "Your resume changed in another tab. This page read it again and your picks were cleared. Pick the facts again.",
  },

  refusal: {
    resume_changed: "Your resume changed since this page read it (another tab, perhaps). Pick the facts again. Nothing was sent.",
    resume_damaged: "Your resume did not read, so the facts could not be attached. Nothing was sent.",
    resume_unrooted: "Your resume's root could not be made, so the facts could not be attached. Nothing was sent.",
  } as Record<string, string>,

  // ---- The business ----
  received: {
    heading: "Resume facts from",
    none: "None attached",
    sameName: "The same root as the other application under this name on this posting: parts of one resume.",
    otherNames: (names: readonly string[]) =>
      `${names.join(", ")} sent facts under this same root. Facts carry no name, so one of these applications may carry facts from another person's resume, or one person holds both names.`,
    notTrue: (limits: string) => `Not proof that any fact is true, or that this resume is the applicant's. See "${limits}", below.`,
    failed: "The rest of this application, its name and note, read as usual. Only the attached facts failed the check.",
    limitsHeading: "What attached facts do not prove",
    limits: [
      "That the facts are the applicant's own. The application is signed by the account that holds the name, but the facts carry no name: someone using another app could attach facts shown from another person's resume.",
    ],
  },
} as const;
