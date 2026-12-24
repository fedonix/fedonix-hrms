"use client";

import { useMemo } from "react";
import type { ActiveMemberOptionDto } from "@/server/queries/simplified-company-finance";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

/**
 * Dual-mode recipient control: lets the user either pick from a grouped dropdown
 * (project BD executive, current members, other BD executives) or type any name directly.
 */
export function RecipientSelectInput({
  id,
  value,
  onChange,
  projectBdaName,
  activeMembers,
  bdaExecutives,
  placeholder = "Select above or type recipient name",
  disabled = false,
}: {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  projectBdaName: string | null;
  activeMembers: ActiveMemberOptionDto[];
  bdaExecutives: string[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const { memberNames, otherBdaNames, selectValue } = useMemo(() => {
    const seenMembers = new Set<string>();
    const members: string[] = [];
    for (const m of activeMembers) {
      const trimmed = m.displayName.trim();
      if (trimmed && !seenMembers.has(trimmed.toLowerCase())) {
        seenMembers.add(trimmed.toLowerCase());
        members.push(trimmed);
      }
    }

    const projectBdaLower = projectBdaName?.trim().toLowerCase() ?? "";
    const otherBdas: string[] = [];
    for (const bda of bdaExecutives) {
      const trimmed = bda.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && key !== projectBdaLower && !seenMembers.has(key)) {
        otherBdas.push(trimmed);
      }
    }

    const trimmedVal = value.trim();
    const valLower = trimmedVal.toLowerCase();
    let matchedSelect = "";
    if (trimmedVal) {
      if (projectBdaName && projectBdaName.trim().toLowerCase() === valLower) {
        matchedSelect = projectBdaName.trim();
      } else {
        const memberMatch = members.find((m) => m.toLowerCase() === valLower);
        const bdaMatch = otherBdas.find((b) => b.toLowerCase() === valLower);
        matchedSelect = memberMatch ?? bdaMatch ?? "__CUSTOM__";
      }
    }

    return {
      memberNames: members,
      otherBdaNames: otherBdas,
      selectValue: matchedSelect,
    };
  }, [activeMembers, bdaExecutives, projectBdaName, value]);

  return (
    <div className="space-y-2">
      <Select
        aria-label="Choose BD executive or member"
        value={selectValue}
        disabled={disabled}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === "__CUSTOM__") {
            if (selectValue !== "__CUSTOM__") {
              onChange("");
            }
            return;
          }
          onChange(picked);
        }}
      >
        <option value="">-- Select BD executive / member --</option>
        {projectBdaName && projectBdaName.trim().length > 0 && (
          <optgroup label="Project BD Executive">
            <option value={projectBdaName.trim()}>
              {projectBdaName.trim()} (Project BD)
            </option>
          </optgroup>
        )}
        {memberNames.length > 0 && (
          <optgroup label="Current Members">
            {memberNames.map((name) => (
              <option key={`member-${name}`} value={name}>
                {name}
              </option>
            ))}
          </optgroup>
        )}
        {otherBdaNames.length > 0 && (
          <optgroup label="Other BD Executives">
            {otherBdaNames.map((name) => (
              <option key={`bda-${name}`} value={name}>
                {name}
              </option>
            ))}
          </optgroup>
        )}
        <option value="__CUSTOM__">Custom (type name below)...</option>
      </Select>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={160}
      />
    </div>
  );
}
