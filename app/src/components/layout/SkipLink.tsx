// The first thing the Tab key reaches: a link past the top bar to the page's content.
// It stays off screen until it has focus.
export function SkipLink({ to, label }: { to: string; label: string }) {
  return (
    <a
      href={`#${to}`}
      className="skip-link"
    >
      {label}
    </a>
  );
}
