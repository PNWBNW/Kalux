import { ButtonLink } from "../ui/Button";
import { LABELS, NOT_FOUND } from "./copy";
import { Shell } from "./Shell";

// What a wrong address gets: the same top bar and footer, one heading, one line and the
// way back.
export function NotFoundPage() {
  return (
    <Shell from="/">
      <div className="page py-16 lg:py-24">
        <p className="eyebrow">{LABELS.notFound}</p>
        <h1 className="mt-4 text-step-4 font-extrabold">{NOT_FOUND.heading}</h1>
        <p className="mt-5 max-w-lead text-step-1 text-muted">{NOT_FOUND.text}</p>
        <ButtonLink href="/" size="large" className="mt-8">
          {NOT_FOUND.link}
        </ButtonLink>
      </div>
    </Shell>
  );
}
