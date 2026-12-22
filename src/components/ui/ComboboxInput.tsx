"use client";

import { useId, useMemo } from "react";
import { Input } from "@/components/ui/Input";

/**
 * Free-text input with preset + previously-used suggestions via native datalist
 * plus clickable quick-select chips. Supports arbitrary custom values cleanly.
 */
export function ComboboxInput({
  id,
  value,
  onChange,
  suggestions,
  placeholder,
  disabled,
  maxLength = 100,
  showQuickChips = false,
}: {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  suggestions: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  showQuickChips?: boolean;
}) {
  const autoId = useId();
  const listId = `${id ?? autoId}-suggestions`;

  const uniqueSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of suggestions) {
      const trimmed = item.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    }
    return result;
  }, [suggestions]);

  return (
    <div className="space-y-2">
      <Input
        id={id}
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        autoComplete="off"
      />
      <datalist id={listId}>
        {uniqueSuggestions.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      {showQuickChips && uniqueSuggestions.length > 0 && !disabled && (
        <div className="flex flex-wrap gap-1.5">
          {uniqueSuggestions.slice(0, 6).map((option) => {
            const selected = value.trim().toLowerCase() === option.toLowerCase();
            return (
              <button
                key={option}
                type="button"
                onClick={() => onChange(option)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  selected
                    ? "border-brand-primary/60 bg-brand-muted text-brand-accent"
                    : "border-border-subtle bg-bg-elevated/70 text-text-muted hover:border-border-strong hover:text-text-primary"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
