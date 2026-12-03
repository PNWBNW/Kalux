import type { Metadata } from "next";
import { SITE } from "@/components/landing/copy";
import { LandingPage } from "@/components/landing/LandingPage";

// The front page's own address and how it is shown when shared. These sit here and not
// in the layout, so that no other page claims to be the front page.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.description,
    url: "/",
    locale: "en_US",
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: SITE.imageAlt }],
  },
  twitter: {
    card: "summary",
    title: SITE.title,
    description: SITE.description,
    images: ["/icon-512.png"],
  },
};

// The home route is the landing page until the app behind it is built.
export default function Home() {
  return <LandingPage />;
}
