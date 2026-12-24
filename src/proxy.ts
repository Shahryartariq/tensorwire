import { NextResponse, type NextRequest } from "next/server";

import { measurementId } from "@/lib/analytics";
import { readPage } from "@/lib/paging";
import { buildCsp } from "@/lib/csp";
import { sourceBySlug } from "@/lib/sources";
import { topicBySlug } from "@/lib/topics";

const SECTION = /^\/(topic|source)\/([^/]+)\/?$/;

function decodes(path: string): boolean {
  try {
    decodeURIComponent(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * True for addresses that can't be a page: a broken escape ("%ZZ"; decoding it would throw and answer
 * 500), a page number that isn't one ("?page=abc"), and topics and sources that don't exist.
 */
function namesNoPage({ pathname, searchParams }: NextRequest["nextUrl"]): boolean {
  if (!decodes(pathname) || readPage(searchParams.getAll("page")[0]) === null) return true;
  const section = SECTION.exec(pathname);
  if (!section) return false;
  const slug = decodeURIComponent(section[2]);
  return !(section[1] === "topic" ? topicBySlug(slug) : sourceBySlug(slug));
}

/**
 * A fresh nonce per request for a strict Content Security Policy: only scripts and styles
 * that Next.js itself rendered with the nonce may run.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const csp = buildCsp({ nonce, dev: isDev, analytics: measurementId() !== null });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  // Rewriting to a missing route gives a 404 status and page rendered on the server, before any HTML
  // is streamed; notFound() inside a page only draws it in the browser.
  const init = { request: { headers: requestHeaders } };
  const response = namesNoPage(request.nextUrl)
    ? NextResponse.rewrite(new URL("/_not-a-page", request.url), init)
    : NextResponse.next(init);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|(?:favicon\\.ico|icon\\.svg|apple-icon|feed\\.xml|sitemap\\.xml|robots\\.txt|manifest\\.webmanifest|opengraph-image)$).*)",
      // Only next/link's own prefetches, which are data and not a page. A browser that loads a page
      // ahead of the visit shows that same response later, so it needs the policy too.
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
