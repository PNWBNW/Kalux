// This app's programs, by name. With deployments.ts and program_table.ts, the only place a program
// is named (rule K-09). Planned programs are listed too; whether one is deployed is the table's
// business, not this list's.

export const PROGRAM_NAMES = [
  "kalux_names_v1",
  "kalux_letters_v1",
  "kalux_jobs_v1",
  "kalux_listings_v1",
  "kalux_requests_v1",
  "kalux_cards_v1",
  "kalux_reviews_v1",
  "kalux_credentials_v1",
  "kalux_marks_v1",
  "kalux_opportunities_v1",
] as const;

export type ProgramName = (typeof PROGRAM_NAMES)[number];

/** A deployed program's pins: both are required. */
export type Deployment = {
  /** The edition this version of the app was made for. */
  readonly edition: number;
  /** The SHA-256 of the program's text on chain, as 64 lowercase hex characters. */
  readonly sha256: string;
};

export const isProgramName = (name: unknown): name is ProgramName => (PROGRAM_NAMES as readonly unknown[]).includes(name);

/** The program each binding in `programs/` speaks to. Bindings name their program only through these. */
export const NAMES_PROGRAM = "kalux_names_v1" satisfies ProgramName;
export const LETTERS_PROGRAM = "kalux_letters_v1" satisfies ProgramName;
export const JOBS_PROGRAM = "kalux_jobs_v1" satisfies ProgramName;
export const LISTINGS_PROGRAM = "kalux_listings_v1" satisfies ProgramName;
export const REQUESTS_PROGRAM = "kalux_requests_v1" satisfies ProgramName;
export const CARDS_PROGRAM = "kalux_cards_v1" satisfies ProgramName;
export const REVIEWS_PROGRAM = "kalux_reviews_v1" satisfies ProgramName;
export const CREDENTIALS_PROGRAM = "kalux_credentials_v1" satisfies ProgramName;
export const MARKS_PROGRAM = "kalux_marks_v1" satisfies ProgramName;
export const OPPORTUNITIES_PROGRAM = "kalux_opportunities_v1" satisfies ProgramName;
