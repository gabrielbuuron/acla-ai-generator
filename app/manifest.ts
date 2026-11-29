import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ACLA AI Generator",
    short_name: "ACLA AI",
    description: "Seu espaço de criação e gestão para TikTok Shop.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#100e16",
    theme_color: "#100e16",
    lang: "pt-BR",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
