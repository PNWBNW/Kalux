"use client";

import { Menu, X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

// The menu the top bar's links fold into below 1024px. A plain disclosure: the button
// keeps its name and says whether it is open through aria-expanded. It holds no focus
// trap, and it closes on Escape, on a choice, on a press outside it, or when focus
// leaves it.
//
// Three parts share one state: the bar itself (MenuBar), the button in it (MenuButton)
// and the panel that opens under it (MenuPanel). They are the only parts of the top bar
// that need script. Until script has run, globals.css hides the button and lays the
// panel's links out under the bar, so the links can always be reached. That is why the
// panel is shut with a data attribute and a style rule, not the hidden attribute: a
// style sheet cannot bring back an element that has hidden on it.

export type MenuLink = { label: string; href: string };

type MenuState = {
  open: boolean;
  panelId: string;
  button: RefObject<HTMLButtonElement | null>;
  panel: RefObject<HTMLElement | null>;
  toggle: () => void;
  close: () => void;
};

const MenuContext = createContext<MenuState | null>(null);

function useMenu(): MenuState {
  const menu = useContext(MenuContext);
  if (!menu) throw new Error("MenuButton and MenuPanel belong inside a MenuBar");
  return menu;
}

// The <header> element, holding the menu's state for the button and the panel inside it.
export function MenuBar({ children, className }: { children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  const menu = useMemo<MenuState>(
    () => ({
      open,
      panelId,
      button,
      panel,
      toggle: () => setOpen((was) => !was),
      close: () => setOpen(false),
    }),
    [open, panelId],
  );

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (button.current?.contains(target) || panel.current?.contains(target));
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    // Focus moved to something else on the page. A press that moves no focus is handled
    // by the pointer listener.
    const onFocus = (event: FocusEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  return (
    <MenuContext.Provider value={menu}>
      <header className={className}>{children}</header>
    </MenuContext.Provider>
  );
}

export function MenuButton({ label }: { label: string }) {
  const menu = useMenu();
  return (
    <button
      ref={menu.button}
      type="button"
      aria-expanded={menu.open}
      aria-controls={menu.panelId}
      onClick={menu.toggle}
      className="needs-script inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line-strong px-3 font-semibold text-text transition-colors hover:border-primary lg:hidden"
    >
      {menu.open ? (
        <X aria-hidden="true" size={20} strokeWidth={1.75} />
      ) : (
        <Menu aria-hidden="true" size={20} strokeWidth={1.75} />
      )}
      <span>{label}</span>
    </button>
  );
}

export function MenuPanel({ label, links }: { label: string; links: readonly MenuLink[] }) {
  const menu = useMenu();
  return (
    <nav
      ref={menu.panel}
      id={menu.panelId}
      aria-label={label}
      data-open={menu.open}
      className="nav-panel absolute inset-x-0 top-full border-b border-line bg-surface shadow-float lg:hidden"
    >
      <ul className="page py-2">
        {links.map((link) => (
          <li key={link.label} className="border-b border-line last:border-b-0">
            <a
              href={link.href}
              onClick={menu.close}
              className="flex min-h-12 items-center rounded-sm text-step-1 font-medium text-text hover:text-primary"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
