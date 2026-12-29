/**
 * EMBERCLOCK: Chronicles of the Sundering
 * Visual Asset Manifest & Graceful Preloader
 */

export type PortraitKey = 'kaelen' | 'lyra' | 'vulkan' | 'maren' | 'vex' | 'solis' | 'eclipse_engine';
export type BiomeKey = 'foundry' | 'aqueducts' | 'spire' | 'observatory' | 'sanctum';
export type ChapterNumber = 1 | 2 | 3 | 4 | 5;
export type AssetKey = 'keyArt' | 'crest' | PortraitKey | `biome_${BiomeKey}`;

export interface AssetUrlMap {
  readonly keyArt: string;
  readonly crest: string;
  readonly crestPng: string;
  readonly portraits: Readonly<Record<PortraitKey, string>>;
  readonly biomes: Readonly<Record<BiomeKey, string>>;
}

const ECLIPSE_ENGINE_PORTRAIT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 384" width="384" height="384">
  <defs>
    <radialGradient id="bg" cx="50%" cy="50%" r="65%">
      <stop offset="0%" stop-color="#2B1B14"/>
      <stop offset="65%" stop-color="#1A120E"/>
      <stop offset="100%" stop-color="#0D0A09"/>
    </radialGradient>
    <radialGradient id="solGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF5C8"/>
      <stop offset="38%" stop-color="#F2B830"/>
      <stop offset="72%" stop-color="#F26430"/>
      <stop offset="100%" stop-color="#F26430" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="umbraHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#0E0D14"/>
      <stop offset="55%" stop-color="#14121A"/>
      <stop offset="78%" stop-color="#2E9E8F"/>
      <stop offset="100%" stop-color="#2E9E8F" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tether" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F2B830"/>
      <stop offset="50%" stop-color="#FFF4D1"/>
      <stop offset="100%" stop-color="#48D1BE"/>
    </linearGradient>
    <linearGradient id="brassRing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#E7C278"/>
      <stop offset="50%" stop-color="#B08444"/>
      <stop offset="100%" stop-color="#765327"/>
    </linearGradient>
  </defs>
  <rect width="384" height="384" rx="20" fill="url(#bg)"/>
  <circle cx="192" cy="192" r="164" fill="none" stroke="url(#brassRing)" stroke-width="5" opacity="0.88"/>
  <circle cx="192" cy="192" r="144" fill="none" stroke="#C8A26A" stroke-width="2" stroke-dasharray="10 8" opacity="0.62"/>
  <circle cx="192" cy="192" r="108" fill="none" stroke="#D99B26" stroke-width="2.5" opacity="0.55"/>
  <g stroke="#E5C07B" stroke-width="3" stroke-linecap="round" opacity="0.82">
    <line x1="192" y1="22" x2="192" y2="42"/><line x1="192" y1="342" x2="192" y2="362"/>
    <line x1="22" y1="192" x2="42" y2="192"/><line x1="342" y1="192" x2="362" y2="192"/>
    <line x1="72" y1="72" x2="86" y2="86"/><line x1="298" y1="298" x2="312" y2="312"/>
    <line x1="312" y1="72" x2="298" y2="86"/><line x1="86" y1="298" x2="72" y2="312"/>
  </g>
  <path d="M126 138 L164 176 L176 164 L212 200 L200 212 L258 246" fill="none" stroke="url(#tether)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>
  <path d="M126 138 L164 176 L176 164 L212 200 L200 212 L258 246" fill="none" stroke="#FFF9E6" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="192" cy="192" r="46" fill="#17110E" stroke="url(#brassRing)" stroke-width="6"/>
  <circle cx="192" cy="192" r="30" fill="#120E14" stroke="#F2B830" stroke-width="3"/>
  <circle cx="192" cy="192" r="10" fill="#FFF2C2"/>
  <circle cx="122" cy="134" r="62" fill="url(#solGlow)"/>
  <circle cx="122" cy="134" r="30" fill="#F2B830" stroke="#FFF4C8" stroke-width="3"/>
  <circle cx="122" cy="134" r="14" fill="#FFF9E2"/>
  <circle cx="262" cy="250" r="64" fill="url(#umbraHalo)"/>
  <circle cx="262" cy="250" r="31" fill="#100F17" stroke="#48D1BE" stroke-width="3.5"/>
  <path d="M248 228 A26 26 0 1 0 284 268 A20 20 0 1 1 248 228 Z" fill="#5FE3D0" opacity="0.88"/>
  <rect x="10" y="10" width="364" height="364" rx="16" fill="none" stroke="#C8A26A" stroke-width="2" opacity="0.45"/>
</svg>`;

/** Procedural SVG portrait for The Eclipse Engine (single source of truth across HUD, Codex, and BossRenderer). */
export const ECLIPSE_ENGINE_PORTRAIT_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ECLIPSE_ENGINE_PORTRAIT_SVG)}`;

export const ASSET_URLS: AssetUrlMap = {
  keyArt: '/assets/key_art.webp',
  crest: '/assets/crest_emblem.webp',
  crestPng: '/assets/crest_emblem.png',
  portraits: {
    kaelen: '/assets/portrait_kaelen.webp',
    lyra: '/assets/portrait_lyra.webp',
    vulkan: '/assets/portrait_vulkan.webp',
    maren: '/assets/portrait_maren.webp',
    vex: '/assets/portrait_vex.webp',
    solis: '/assets/portrait_solis.webp',
    eclipse_engine: ECLIPSE_ENGINE_PORTRAIT_DATA_URI,
  },
  biomes: {
    foundry: '/assets/biome_foundry.webp',
    aqueducts: '/assets/biome_aqueducts.webp',
    spire: '/assets/biome_spire.webp',
    observatory: '/assets/biome_observatory.webp',
    sanctum: '/assets/biome_sanctum.webp',
  },
} as const;

export const BIOME_KEY_BY_CHAPTER: Readonly<Record<ChapterNumber, BiomeKey>> = {
  1: 'foundry',
  2: 'aqueducts',
  3: 'spire',
  4: 'observatory',
  5: 'sanctum',
} as const;

interface AssetEntry {
  readonly key: AssetKey;
  readonly url: string;
}

const ASSET_ENTRIES: readonly AssetEntry[] = [
  { key: 'keyArt', url: ASSET_URLS.keyArt },
  { key: 'crest', url: ASSET_URLS.crest },
  { key: 'kaelen', url: ASSET_URLS.portraits.kaelen },
  { key: 'lyra', url: ASSET_URLS.portraits.lyra },
  { key: 'vulkan', url: ASSET_URLS.portraits.vulkan },
  { key: 'maren', url: ASSET_URLS.portraits.maren },
  { key: 'vex', url: ASSET_URLS.portraits.vex },
  { key: 'solis', url: ASSET_URLS.portraits.solis },
  { key: 'eclipse_engine', url: ASSET_URLS.portraits.eclipse_engine },
  { key: 'biome_foundry', url: ASSET_URLS.biomes.foundry },
  { key: 'biome_aqueducts', url: ASSET_URLS.biomes.aqueducts },
  { key: 'biome_spire', url: ASSET_URLS.biomes.spire },
  { key: 'biome_observatory', url: ASSET_URLS.biomes.observatory },
  { key: 'biome_sanctum', url: ASSET_URLS.biomes.sanctum },
];

const KEY_ALIASES: Readonly<Record<string, AssetKey>> = {
  keyArt: 'keyArt',
  key_art: 'keyArt',
  crest: 'crest',
  crest_emblem: 'crest',
  kaelen: 'kaelen',
  portrait_kaelen: 'kaelen',
  'portraits.kaelen': 'kaelen',
  lyra: 'lyra',
  portrait_lyra: 'lyra',
  'portraits.lyra': 'lyra',
  vulkan: 'vulkan',
  portrait_vulkan: 'vulkan',
  'portraits.vulkan': 'vulkan',
  maren: 'maren',
  portrait_maren: 'maren',
  'portraits.maren': 'maren',
  vex: 'vex',
  portrait_vex: 'vex',
  'portraits.vex': 'vex',
  solis: 'solis',
  portrait_solis: 'solis',
  'portraits.solis': 'solis',
  eclipse_engine: 'eclipse_engine',
  eclipse: 'eclipse_engine',
  portrait_eclipse_engine: 'eclipse_engine',
  'portraits.eclipse_engine': 'eclipse_engine',
  foundry: 'biome_foundry',
  biome_foundry: 'biome_foundry',
  'biomes.foundry': 'biome_foundry',
  biome_1: 'biome_foundry',
  chapter_1: 'biome_foundry',
  aqueducts: 'biome_aqueducts',
  biome_aqueducts: 'biome_aqueducts',
  'biomes.aqueducts': 'biome_aqueducts',
  biome_2: 'biome_aqueducts',
  chapter_2: 'biome_aqueducts',
  spire: 'biome_spire',
  biome_spire: 'biome_spire',
  'biomes.spire': 'biome_spire',
  biome_3: 'biome_spire',
  chapter_3: 'biome_spire',
  observatory: 'biome_observatory',
  biome_observatory: 'biome_observatory',
  'biomes.observatory': 'biome_observatory',
  biome_4: 'biome_observatory',
  chapter_4: 'biome_observatory',
  sanctum: 'biome_sanctum',
  biome_sanctum: 'biome_sanctum',
  'biomes.sanctum': 'biome_sanctum',
  biome_5: 'biome_sanctum',
  chapter_5: 'biome_sanctum',
};

const loadedAssets = new Map<string, HTMLImageElement>();
let preloadPromise: Promise<Map<string, HTMLImageElement>> | null = null;
let hasCompletedPreload = false;

function normalizeKey(rawKey: string): string {
  const direct = KEY_ALIASES[rawKey];
  if (direct) return direct;

  const trimmed = rawKey.trim();
  const byTrimmed = KEY_ALIASES[trimmed];
  if (byTrimmed) return byTrimmed;

  const lower = trimmed.toLowerCase();
  const byLower = KEY_ALIASES[lower];
  if (byLower) return byLower;

  for (const entry of ASSET_ENTRIES) {
    if (entry.url === trimmed) {
      return entry.key;
    }
  }
  return trimmed;
}

function loadSingleImage(url: string, timeoutMs = 12000): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise<HTMLImageElement | null>((resolve) => {
    let settled = false;
    const img = new Image();
    img.decoding = 'async';

    const finish = (result: HTMLImageElement | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish(img.complete && img.naturalWidth > 0 ? img : null);
    }, timeoutMs);

    img.onload = () => {
      finish(img.naturalWidth > 0 ? img : null);
    };

    img.onerror = () => {
      finish(null);
    };

    try {
      img.src = url;
      if (img.complete && img.naturalWidth > 0) {
        finish(img);
      }
    } catch {
      finish(null);
    }
  });
}

/**
 * Preloads all visual game assets (key art, crest, 6 portraits, 5 biome banners) into memory
 * without ever rejecting on failure. Safe to call multiple times or in headless/SSR environments.
 */
export function preloadGameAssets(
  onProgress?: (loaded: number, total: number) => void,
): Promise<Map<string, HTMLImageElement>> {
  const total = ASSET_ENTRIES.length;

  if (hasCompletedPreload) {
    onProgress?.(total, total);
    return Promise.resolve(loadedAssets);
  }

  if (preloadPromise) {
    if (onProgress) {
      return preloadPromise.then((map) => {
        onProgress(total, total);
        return map;
      });
    }
    return preloadPromise;
  }

  let completed = 0;

  preloadPromise = Promise.all(
    ASSET_ENTRIES.map(async ({ key, url }) => {
      const img = await loadSingleImage(url);
      if (img) {
        loadedAssets.set(key, img);
      }
      completed += 1;
      onProgress?.(completed, total);
    }),
  )
    .catch(() => {
      // Defensive guarantee: preloadGameAssets must never reject.
    })
    .then(() => {
      hasCompletedPreload = true;
      return loadedAssets;
    });

  return preloadPromise;
}

/**
 * Retrieves a preloaded HTMLImageElement by canonical key ('keyArt', 'crest', 'kaelen', 'biome_foundry', ...)
 * or common alias ('key_art', 'portrait_kaelen', 'foundry', 'biome_1', 'chapter_1', or URL).
 */
export function getLoadedAsset(key: string): HTMLImageElement | null {
  const normalized = normalizeKey(key);
  const direct = loadedAssets.get(normalized) ?? loadedAssets.get(key) ?? null;
  if (!direct || !direct.complete || direct.naturalWidth === 0) {
    return null;
  }
  return direct;
}

/**
 * Returns the portrait URL for a speaker ID, or null if the speaker has no portrait (e.g. 'narrator').
 */
export function getPortraitUrl(speakerId: string): string | null {
  const normalized = normalizeKey(speakerId);
  if (normalized in ASSET_URLS.portraits) {
    return ASSET_URLS.portraits[normalized as PortraitKey];
  }
  return null;
}

/**
 * Returns the biome banner URL for chapterId 1..5, or null for out-of-range chapter IDs.
 */
export function getBiomeBannerUrl(chapterId: number): string | null {
  if (chapterId === 1 || chapterId === 2 || chapterId === 3 || chapterId === 4 || chapterId === 5) {
    const biomeKey = BIOME_KEY_BY_CHAPTER[chapterId];
    return ASSET_URLS.biomes[biomeKey];
  }
  return null;
}

/**
 * Returns true once preloadGameAssets() has finished its loading pass.
 */
export function isAssetsLoaded(): boolean {
  return hasCompletedPreload;
}
