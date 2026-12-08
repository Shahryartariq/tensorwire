import type { MetadataRoute } from "next";

import { absolute } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // Reader views, search results and older-story pages are noindex already. Crawling them only costs
    // server time: a reader view downloads the source's feed, and the rest are rebuilt on every visit.
    rules: [{ userAgent: "*", allow: "/", disallow: ["/read/", "/search", "/*?page="] }],
    sitemap: absolute("/sitemap.xml"),
  };
}
