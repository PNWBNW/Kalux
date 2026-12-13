"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LogoRow } from "../brand/Logo";
import { SkipLink } from "../layout/SkipLink";
import { ThemeSwitch } from "../theme/ThemeSwitch";
import { buttonClass } from "../ui/Button";
import { StateTag } from "../ui/Tag";
import { Opening } from "../app/AppRoot";
import { AppShell, PATHS } from "../app/AppShell";
import { APP } from "../app/copy";
import { useAccount } from "../app/session";
import { JOBS } from "./copy";
import { JOBS_PATHS } from "./paths";
import { DIRECTORY_PATHS } from "../directory/paths";
import { PLACES } from "../nav/copy";
import { PlacesNav } from "../nav/PlacesNav";

// The frame of a jobs page. Anyone can open the board and a posting (docs/product/PRODUCT.md): with an
// open account they sit inside the app's own shell; without one, in a plain frame with the same
// top bar, offering to log in or create an account. A business's own postings need its account,
// so that page always uses the shell, which sends a closed account to log in. A visitor's top bar
// links the two places open without an account: the board and the directory.

const MAIN_ID = "main";

const VISITOR_PLACES = [
  { href: JOBS_PATHS.board, label: JOBS.nav },
  { href: DIRECTORY_PATHS.all, label: PLACES.directory, also: [DIRECTORY_PATHS.profile] },
] as const;

function VisitorFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  return (
    <>
      <SkipLink to={MAIN_ID} label={APP.skip} />
      <header className="site-header sticky top-0 z-40 border-b border-line bg-bg">
        <div className="page flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" aria-label={APP.front} className="flex min-h-11 shrink-0 items-center rounded-md">
              <LogoRow className="h-7 w-auto sm:h-9" />
            </Link>
            <span className="hidden md:block">
              <StateTag label={APP.beingBuilt} />
            </span>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeSwitch toDarkLabel={APP.toDark} toLightLabel={APP.toLight} />
            <Link href={PATHS.login} className={buttonClass("quiet", "medium", "whitespace-nowrap px-2 sm:px-3")}>
              {JOBS.visitor.logIn}
            </Link>
            <span className="hidden sm:block">
              <Link href={PATHS.setup} className={buttonClass("secondary", "medium", "whitespace-nowrap px-3")}>
                {JOBS.visitor.create}
              </Link>
            </span>
          </div>
        </div>
        <PlacesNav label={PLACES.visitorNav} places={VISITOR_PLACES} pathname={pathname} keep={VISITOR_PLACES.length} />
      </header>
      <main id={MAIN_ID} tabIndex={-1} className="min-h-[60vh] outline-none">
        {children}
      </main>
      <footer className="mt-16 border-t border-line">
        <p className="page py-6 text-step--1 text-muted">{APP.footer}</p>
      </footer>
    </>
  );
}

export function JobsFrame({ children, needsAccount = false }: { children: ReactNode; needsAccount?: boolean }) {
  const account = useAccount();
  if (needsAccount || account.status === "in") return <AppShell place="inside">{children}</AppShell>;
  // Wait until it is known whether an account is open, so the page is made once, in its frame.
  if (account.status === "loading") return <Opening />;
  return <VisitorFrame>{children}</VisitorFrame>;
}
