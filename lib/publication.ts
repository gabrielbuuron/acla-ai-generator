import type { CreativeFormat } from "./creative-scripts";

export function tiktokVideoUrl(input: string) {
  try {
    const url = new URL(input);
    if (
      url.protocol !== "https:" ||
      !["www.tiktok.com", "tiktok.com"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      !/^\/@[a-zA-Z0-9_.]+\/video\/\d+\/?$/.test(url.pathname)
    )
      return null;
    return "https://www.tiktok.com" + url.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
}

export type CreativeSnapshot = {
  format?: CreativeFormat;
  product_name: string;
  campaign_title: string | null;
  duration_seconds: number;
  opening: "A" | "B";
  hook: string;
  script: string;
};
