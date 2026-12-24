"use client";

import { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";

export function FieldInfoButton({
  info,
  label,
}: {
  info: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <span ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Information about ${label}`}
        aria-expanded={open}
        title={info}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-strong/70 bg-bg-elevated text-text-muted transition-colors hover:border-brand-primary hover:text-brand-accent focus:outline-none focus:ring-2 focus:ring-brand-primary/30 cursor-pointer"
      >
        <Info className="h-2.5 w-2.5" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="tooltip"
          className="absolute bottom-full left-0 z-40 mb-1.5 w-64 rounded-lg border border-border-strong bg-bg-elevated px-3 py-2 text-xs font-normal leading-relaxed text-text-primary shadow-xl"
        >
          {info}
        </div>
      )}
    </span>
  );
}
