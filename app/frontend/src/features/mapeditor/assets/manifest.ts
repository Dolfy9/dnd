/* Manifest assetů a textur — načítá se z /repo/11_Mapy/bojove/assets|textury.
   Obrázky mají přednost; vestavěné SVG stamps/textury jsou fallback. */
import { useQuery } from "@tanstack/react-query";
import bundledAssets from "../../../../../../11_Mapy/bojove/assets/assety.json";
import bundledTextures from "../../../../../../11_Mapy/bojove/textury/textury.json";
export { assetSrc, normalizeVariant, placementVariant, nextVariant } from "../../boj/model/assetVariants";

export interface AssetEntry {
  id: string; nazev: string; kategorie?: string; src: string;
  varianty?: string[];
  srcVyp?: string;
  prepinatelny?: boolean;
  w?: number; h?: number;
  z?: number;
  blend?: "screen" | "multiply" | "soft-light";
  vyska?: number;
  blocks?: boolean; cover?: 2 | 3; difficult?: boolean;
  light?: { bright: number; dim: number; color?: string; intenzita?: number; efekt?: "zadny"; stiny?: boolean };
  tags?: string[]; custom?: boolean;
  anim?: "voda" | "portal" | "vitr" | "ohen" | "zare" | "mlha" | "duse" | "prach";
}
export interface TextureEntry { id: string; nazev: string; src: string; cells: number }

async function fetchJson(url: string): Promise<any> {
  const r = await fetch(url, { credentials: "same-origin" });
  if (!r.ok) return {};
  return r.json().catch(() => ({}));
}

export async function fetchAssetManifest(): Promise<Record<string, AssetEntry>> {
  const a = await fetchJson("/repo/11_Mapy/bojove/assets/assety.json");
  const map: Record<string, AssetEntry> = {};
  for (const e of [...bundledAssets.assety, ...(a.assety || [])]) map[e.id] = e as AssetEntry;
  return map;
}

export function useAssetManifest() {
  return useQuery({
    queryKey: ["boj-assets-manifest"],
    queryFn: fetchAssetManifest,
    staleTime: 30_000,
  });
}

export function useTextureManifest() {
  return useQuery({
    queryKey: ["boj-textury-manifest"],
    queryFn: fetchTextureManifest,
    staleTime: 30_000,
  });
}

export async function fetchTextureManifest(): Promise<Record<string, TextureEntry>> {
  const t = await fetchJson("/repo/11_Mapy/bojove/textury/textury.json");
  const map: Record<string, TextureEntry> = {};
  for (const e of [...bundledTextures.textury, ...(t.textury || [])]) map[e.id] = e;
  return map;
}

export const assetUrl = (src: string) => `/repo/11_Mapy/${src}`;
