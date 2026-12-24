import { unstable_doesMiddlewareMatch as runsFor } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { config, proxy } from "./proxy";

const request = (path: string, headers: Record<string, string> = {}) => new NextRequest(`https://tensorwire.vercel.app${path}`, { headers });
const runs = (path: string, headers: Record<string, string> = {}) => runsFor({ config, url: path, headers });

describe("proxy", () => {
  it.each(["/", "/topic/models", "/topic/nope", "/source/%ZZ", "/?page=abc"])("sends %s with a nonce the page itself gets too", (path) => {
    const response = proxy(request(path));
    const csp = response.headers.get("content-security-policy");
    const nonce = /'nonce-([^']+)'/.exec(csp ?? "")?.[1];
    expect(nonce).toBeTruthy();
    // Next.js reads the nonce for its own scripts from the request headers the proxy passes on.
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("answers unknown topics, unknown sources and broken page numbers with the 404 page", () => {
    const rewritten = (path: string) => proxy(request(path)).headers.get("x-middleware-rewrite");
    for (const path of ["/topic/nope", "/source/nope", "/topic/%ZZ", "/labs?page=0", "/labs?page=x"]) expect(rewritten(path), path).toMatch(/\/_not-a-page/);
    for (const path of ["/", "/topic/models", "/source/openai", "/labs?page=2"]) expect(rewritten(path), path).toBeNull();
  });

  it("covers every page, also when the browser loads it ahead of a click", () => {
    for (const path of ["/", "/labs", "/topic/models", "/search?q=x", "/apixyz", "/api", "/feed.xml.html", "/sitemap.xmlx"]) expect(runs(path), path).toBe(true);
    // Chrome sends this for pages it renders before the visit; the visit then uses that response.
    expect(runs("/", { purpose: "prefetch", "sec-purpose": "prefetch;prerender" })).toBe(true);
  });

  it("stays out of the way of files and of next/link's own prefetching", () => {
    for (const path of ["/_next/static/a.js", "/icon.svg", "/feed.xml", "/sitemap.xml", "/robots.txt", "/manifest.webmanifest", "/opengraph-image", "/apple-icon"])
      expect(runs(path), path).toBe(false);
    expect(runs("/labs", { "next-router-prefetch": "1" })).toBe(false);
  });
});
