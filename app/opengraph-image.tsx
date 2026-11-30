import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { siteWords } from "@/lib/site";

// True with or without the deal finder (a fixed line: it cannot ask what this deployment has connected).
export const alt = "RenoFlip: know the numbers on a house before you offer";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture a shared link shows, in the light landing's palette: the mark and name, the landing page's own
 *  headline and what RenoFlip tells you, a house. No numbers: a share card has no room to say which are a sample. */
export default async function OpenGraphImage() {
  const photo = await readFile(join(process.cwd(), "public/brand/house-porch.jpg"), "base64");
  const src = `data:image/jpeg;base64,${photo}`;
  // The deal finder needs real sold prices: the card says "one it finds" only where it can search.
  const finds = rentcastFromEnv() !== null;
  const [first, second] = siteWords(finds).lines;
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#f7f8fa", color: "#141820", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 680, padding: "60px 52px 60px 68px" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <svg width="56" height="56" viewBox="0 0 48 48">
              <rect width="48" height="48" rx="13" fill="#ff6a3d" />
              <path d="M9 23 24 10l15 13" fill="none" stroke="#101820" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M18 23h15v5H23v4h8v5h-8v6h-5z" fill="#101820" />
            </svg>
            <div style={{ display: "flex", marginLeft: 16, fontSize: 46, fontWeight: 800, letterSpacing: -3 }}>
              <span>Reno</span>
              <span style={{ color: "#ff6a3d" }}>Flip</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.06, letterSpacing: -3 }}>{first}</div>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.06, letterSpacing: -3, color: "#7a818d" }}>{second}</div>
            <div style={{ marginTop: 26, fontSize: 24, lineHeight: 1.45, color: "#596170" }}>
              {/* One string: the image renderer takes a single text child here. */}
              {`What to offer, what to renovate, how much you put in and what you would make, on a house you bring${finds ? " or one it finds" : ""}.`}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 18, color: "#626a77" }}>For house flippers, contractors and small investors · Free to start</div>
        </div>
        <div style={{ display: "flex", position: "relative", width: 520, height: 630 }}>
          <img src={src} alt="" width={520} height={630} style={{ width: 520, height: 630, objectFit: "cover" }} />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, #f7f8fa 0%, rgba(247,248,250,0) 35%)" }} />
        </div>
      </div>
    ),
    { ...size },
  );
}
