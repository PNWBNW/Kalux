"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useShield } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import { PLACE_PATHS, type Place, placeRedirect } from "../../account/setup";
import { LogoRow } from "../brand/Logo";
import { type Rewrite, addressOf } from "../address/fragment";
import { useMoveToFragment } from "../address/useAddress";
import { SkipLink } from "../layout/SkipLink";
import { JOBS } from "../jobs/copy";
import { JOBS_PATHS, safeBack } from "../jobs/paths";
import { MESSAGES, MESSAGES_PATHS } from "../messages/copy";
import { REQUESTS, REQUESTS_PATHS } from "../requests/copy";
import { DIRECTORY_PATHS } from "../directory/paths";
import { PLACES } from "../nav/copy";
import { type Place as NavPlace, PlacesNav } from "../nav/PlacesNav";
import { ThemeSwitch } from "../theme/ThemeSwitch";
import { StateTag } from "../ui/Tag";
import { Opening } from "./AppRoot";
import { APP } from "./copy";
import { useAccount } from "./session";

// The frame of every signed-in page: the top bar (logo, the app's places, the theme switch, log
// out), the main landmark and a short footer. It also keeps people where they belong
// (setup.ts, placeRedirect).

export type { Place };

export const PATHS = PLACE_PATHS;

const MAIN_ID = "main";

// The log-in page's `back`, after "#": the posting to come back to. A link written before that rule
// carried it in the query; it is moved to the fragment, rebuilt by safeBack, or dropped.
const BACK_KEYS = ["back"] as const;
const backRewrite: Rewrite = (_key, value) => safeBack(value);
const NO_KEYS = [] as const;

function useKeepInPlace(place: Place): boolean {
  const account = useAccount();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const to = placeRedirect(place, account.status, account.step, path);
  useEffect(() => {
    if (!to) return;
    // Logging in from a posting's Apply panel comes back to that posting, once setup is done.
    // Only a posting's page on this site is taken (safeBack); anything else goes on as usual.
    const back = place === "out" && account.status === "in" && account.step === "done" ? safeBack(addressOf(window.location.href, BACK_KEYS, backRewrite).get("back")) : null;
    router.replace(back ?? to);
  }, [to, router, place, account.status, account.step]);
  useMoveToFragment(place === "out" ? BACK_KEYS : NO_KEYS, backRewrite);
  return account.status === "loading" || to !== null;
}

export function AppShell({ place, children }: { place: Place; children: ReactNode }) {
  const account = useAccount();
  const moving = useKeepInPlace(place);
  const shield = useShield();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const [leaving, setLeaving] = useState(false);
  const signedIn = account.status === "in";
  const showPlaces = signedIn && account.step === "done";

  async function logOut() {
    setLeaving(true);
    try {
      if (shield.state.status === "connected" || shield.state.status === "wrong_network") await shield.disconnect();
      await account.logOut();
    } finally {
      setLeaving(false);
      router.replace(PATHS.login);
    }
  }

  // Messages and Profile last: on a phone they stay in the row and the others fold (nav/PlacesNav.tsx).
  const links: NavPlace[] = [
    { href: PATHS.side, label: APP.links.side },
    { href: JOBS_PATHS.board, label: JOBS.nav },
    { href: DIRECTORY_PATHS.all, label: PLACES.directory, also: [DIRECTORY_PATHS.card, DIRECTORY_PATHS.profile] },
    { href: REQUESTS_PATHS.home, label: REQUESTS.nav },
    { href: MESSAGES_PATHS.list, label: MESSAGES.link },
    { href: PATHS.account, label: APP.links.account },
  ];

  return (
    <>
      <SkipLink to={MAIN_ID} label={APP.skip} />
      <header className="site-header sticky top-0 z-40 border-b border-line bg-bg">
        <div className="page flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={showPlaces ? PATHS.side : "/"} aria-label={showPlaces ? APP.home : APP.front} className="flex min-h-11 shrink-0 items-center rounded-md">
              <LogoRow className="h-7 w-auto sm:h-9" />
            </Link>
            <span className="hidden sm:block">
              <StateTag label={APP.beingBuilt} />
            </span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeSwitch toDarkLabel={APP.toDark} toLightLabel={APP.toLight} />
            {signedIn ? (
              <button
                type="button"
                onClick={logOut}
                disabled={leaving}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line-strong px-3 font-semibold text-text transition-colors hover:border-primary disabled:opacity-45"
              >
                <LogOut aria-hidden="true" size={18} strokeWidth={1.75} />
                <span>{leaving ? APP.loggingOut : APP.logOut}</span>
              </button>
            ) : null}
          </div>
        </div>
        {showPlaces ? <PlacesNav label={APP.nav} places={links} pathname={pathname} keep={2} /> : null}
      </header>
      <main id={MAIN_ID} tabIndex={-1} className="min-h-[60vh] outline-none">
        {moving ? <Opening /> : children}
      </main>
      <footer className="mt-16 border-t border-line">
        <p className="page py-6 text-step--1 text-muted">{APP.footer}</p>
      </footer>
    </>
  );
}
