"use client";

import Link from "next/link";

/** Something failed while building the page. Trying again fetches the page from the server. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="main" className="error-page">
      <h1>The news didn&apos;t load</h1>
      <p>Something went wrong while putting this page together. It&apos;s usually brief.</p>
      <p className="actions">
        <button type="button" className="button" onClick={() => retry()}>
          Try again
        </button>
        <Link href="/" className="button button-quiet">
          Go to the front page
        </Link>
      </p>
    </main>
  );
}
