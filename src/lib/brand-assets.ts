import fs from "node:fs";
import path from "node:path";

export interface BrandAssetPaths {
  darkLogoUrl: string | null;
  compactMarkUrl: string | null;
  lightPrintLogoPath: string | null;
}

const EXTENSIONS = [".svg", ".png", ".webp"] as const;

function findPublicBrandAsset(baseName: string): string | null {
  const dir = path.join(process.cwd(), "public", "brand");
  for (const ext of EXTENSIONS) {
    const candidate = path.join(dir, `${baseName}${ext}`);
    if (fs.existsSync(candidate)) {
      return `/brand/${baseName}${ext}`;
    }
  }
  return null;
}

function findServerBrandAsset(baseName: string): string | null {
  const dir = path.join(process.cwd(), "src", "assets", "brand");
  for (const ext of EXTENSIONS) {
    const candidate = path.join(dir, `${baseName}${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Discovers user-supplied FEDONIX brand assets without fabricating any logo.
 */
export function resolveBrandAssets(): BrandAssetPaths {
  return {
    darkLogoUrl: findPublicBrandAsset("fedonix-logo-dark"),
    compactMarkUrl: findPublicBrandAsset("fedonix-mark"),
    lightPrintLogoPath: findServerBrandAsset("fedonix-logo-light"),
  };
}
