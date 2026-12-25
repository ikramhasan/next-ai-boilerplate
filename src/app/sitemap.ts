import type { MetadataRoute } from "next";
import { publicDocuments } from "@/lib/site/documents";
import { siteUrl } from "@/lib/site/urls";

export default function sitemap(): MetadataRoute.Sitemap {
  return publicDocuments().map(({ path, updatedAt }) => ({
    url: siteUrl(path),
    ...(updatedAt ? { lastModified: updatedAt } : {}),
  }));
}
