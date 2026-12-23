import type { BrandAssetPaths } from "@/lib/brand-assets";

interface BrandLogoProps {
  assets: BrandAssetPaths;
  variant?: "full" | "compact";
  className?: string;
}

/**
 * Renders the user-supplied FEDONIX brand asset (when present in public/brand/)
 * paired with FEDONIX – BUSINESS SOLUTIONS typography. Preserves original asset
 * proportions via w-auto + object-contain and never fabricates a logo mark.
 */
export function BrandLogo({
  assets,
  variant = "full",
  className = "",
}: BrandLogoProps) {
  const symbolSrc = assets.compactMarkUrl ?? assets.darkLogoUrl;

  if (variant === "compact") {
    return (
      <div
        className={`flex items-center gap-2.5 select-none ${className}`}
        aria-label="FEDONIX – Business Solutions"
      >
        {symbolSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={symbolSrc}
            alt="FEDONIX"
            width={977}
            height={755}
            className="h-7 w-auto shrink-0 object-contain"
          />
        ) : (
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand-primary/50 bg-brand-muted font-mono text-xs font-bold text-brand-accent">
            F
          </span>
        )}
        <span className="text-sm font-bold tracking-[0.18em] text-text-primary">
          FEDONIX
        </span>
      </div>
    );
  }

  if (assets.darkLogoUrl) {
    return (
      <div
        className={`flex items-center gap-3 select-none ${className}`}
        aria-label="FEDONIX – Business Solutions"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assets.darkLogoUrl}
          alt="FEDONIX logo"
          width={977}
          height={755}
          className="h-9 w-auto shrink-0 object-contain"
        />
        <div className="flex flex-col text-left">
          <span className="text-base font-extrabold tracking-[0.22em] text-text-primary leading-none">
            FEDONIX
          </span>
          <span className="mt-1 text-[9px] font-semibold tracking-[0.22em] text-brand-accent uppercase">
            BUSINESS SOLUTIONS
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col select-none ${className}`}
      aria-label="FEDONIX – Business Solutions"
    >
      <span className="text-lg font-extrabold tracking-[0.22em] text-text-primary leading-none">
        FEDONIX
      </span>
      <span className="mt-1 text-[10px] font-semibold tracking-[0.24em] text-brand-accent uppercase">
        BUSINESS SOLUTIONS
      </span>
    </div>
  );
}
