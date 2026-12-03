import { LogoRow } from "../brand/Logo";
import { ThemeSwitch } from "../theme/ThemeSwitch";
import { StateTag } from "../ui/Tag";
import { MenuBar, MenuButton, MenuPanel } from "./PhoneMenu";

// The top bar: the logo, the links, the theme switch. From 1024px the links sit in the
// bar; below that they fold into a menu that opens under it (PhoneMenu.tsx).

export type HeaderLink = { label: string; href: string };

type Props = {
  links: readonly HeaderLink[];
  homeHref: string;
  labels: {
    home: string;
    nav: string;
    menu: string;
    toDark: string;
    toLight: string;
    // A short state shown beside the logo, such as "Being built". Leave out for none.
    state?: string;
  };
};

export function Header({ links, homeHref, labels }: Props) {
  return (
    <MenuBar className="site-header sticky top-0 z-40 border-b border-line bg-bg">
      <div className="page flex h-16 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <a href={homeHref} aria-label={labels.home} className="flex min-h-11 shrink-0 items-center rounded-md">
            <LogoRow className="h-8 w-auto sm:h-9" />
          </a>
          {labels.state ? (
            <span className="hidden sm:block">
              <StateTag label={labels.state} />
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <nav aria-label={labels.nav} className="hidden lg:block">
            <ul className="flex items-center">
              {links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    className="inline-flex min-h-11 items-center rounded-md px-3 text-step--1 font-medium text-text transition-colors hover:text-primary hover:underline hover:underline-offset-4"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <ThemeSwitch toDarkLabel={labels.toDark} toLightLabel={labels.toLight} />
          <MenuButton label={labels.menu} />
        </div>
      </div>
      <MenuPanel label={labels.nav} links={links} />
    </MenuBar>
  );
}
