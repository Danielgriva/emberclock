/**
 * EMBERCLOCK: Chronicles of the Sundering
 * Visual Asset Manifest & Graceful Preloader
 */

export type PortraitKey = 'kaelen' | 'lyra' | 'vulkan' | 'maren' | 'vex' | 'solis';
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
