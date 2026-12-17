import type { MetadataRoute } from "next";
import { PWA_ICONS } from "@/lib/pwa-icons";

/** Install CafeOS on a counter tablet: it opens on the dashboard. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CafeOS",
    short_name: "CafeOS",
    description: "QR ordering, kitchen display and billing for cafés.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#fbf5ea",
    theme_color: "#9b1b30",
    icons: PWA_ICONS,
  };
}
