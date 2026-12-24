export interface ParsedCredentialField {
  id: string;
  fieldName: string;
  fieldValue: string;
  isSensitive: boolean;
}

export interface ParsedCredentialGroup {
  id: string;
  name: string;
  loginUrl: string;
  fields: ParsedCredentialField[];
  warnings: string[];
}

export interface CredentialParseResult {
  groups: ParsedCredentialGroup[];
  warnings: string[];
}

interface LabelSpec {
  normalized: string;
  isSensitive: boolean;
  kind: "field" | "loginUrl" | "platform";
}

const KNOWN_LABELS: Record<string, LabelSpec> = {
  // Platform / Credential Name
  platform: { normalized: "Platform", isSensitive: false, kind: "platform" },
  service: { normalized: "Platform", isSensitive: false, kind: "platform" },
  provider: { normalized: "Platform", isSensitive: false, kind: "platform" },
  "platform name": {
    normalized: "Platform",
    isSensitive: false,
    kind: "platform",
  },
  "service name": {
    normalized: "Platform",
    isSensitive: false,
    kind: "platform",
  },
  account: { normalized: "Platform", isSensitive: false, kind: "platform" },
  "account name": {
    normalized: "Platform",
    isSensitive: false,
    kind: "platform",
  },
  app: { normalized: "Platform", isSensitive: false, kind: "platform" },
  application: {
    normalized: "Platform",
    isSensitive: false,
    kind: "platform",
  },

  // Login URL
  "login url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "login link": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "sign in url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "signin url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "admin url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "dashboard url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "portal url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "panel url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  "console url": {
    normalized: "Login URL",
    isSensitive: false,
    kind: "loginUrl",
  },
  url: { normalized: "Login URL", isSensitive: false, kind: "loginUrl" },
  link: { normalized: "Login URL", isSensitive: false, kind: "loginUrl" },

  // Email
  email: { normalized: "Email", isSensitive: false, kind: "field" },
  "e-mail": { normalized: "Email", isSensitive: false, kind: "field" },
  mail: { normalized: "Email", isSensitive: false, kind: "field" },
  "email address": { normalized: "Email", isSensitive: false, kind: "field" },
  "e-mail address": { normalized: "Email", isSensitive: false, kind: "field" },
  "user email": { normalized: "Email", isSensitive: false, kind: "field" },
  "account email": { normalized: "Email", isSensitive: false, kind: "field" },
  "login email": { normalized: "Email", isSensitive: false, kind: "field" },

  // Username
  username: { normalized: "Username", isSensitive: false, kind: "field" },
  "user name": { normalized: "Username", isSensitive: false, kind: "field" },
  user: { normalized: "Username", isSensitive: false, kind: "field" },
  "user id": { normalized: "Username", isSensitive: false, kind: "field" },
  userid: { normalized: "Username", isSensitive: false, kind: "field" },
  uname: { normalized: "Username", isSensitive: false, kind: "field" },
  handle: { normalized: "Username", isSensitive: false, kind: "field" },
  "login id": { normalized: "Username", isSensitive: false, kind: "field" },
  "login name": { normalized: "Username", isSensitive: false, kind: "field" },

  // Password
  password: { normalized: "Password", isSensitive: true, kind: "field" },
  pass: { normalized: "Password", isSensitive: true, kind: "field" },
  pwd: { normalized: "Password", isSensitive: true, kind: "field" },
  passwd: { normalized: "Password", isSensitive: true, kind: "field" },
  "login password": {
    normalized: "Password",
    isSensitive: true,
    kind: "field",
  },
  passcode: { normalized: "Passcode", isSensitive: true, kind: "field" },
  pin: { normalized: "PIN", isSensitive: true, kind: "field" },
  passphrase: { normalized: "Passphrase", isSensitive: true, kind: "field" },

  // API & Tokens
  "api key": { normalized: "API Key", isSensitive: true, kind: "field" },
  apikey: { normalized: "API Key", isSensitive: true, kind: "field" },
  api_key: { normalized: "API Key", isSensitive: true, kind: "field" },
  "api secret": {
    normalized: "API Secret",
    isSensitive: true,
    kind: "field",
  },
  apisecret: { normalized: "API Secret", isSensitive: true, kind: "field" },
  api_secret: {
    normalized: "API Secret",
    isSensitive: true,
    kind: "field",
  },
  "secret key": {
    normalized: "Secret Key",
    isSensitive: true,
    kind: "field",
  },
  secret: { normalized: "Secret", isSensitive: true, kind: "field" },
  "access token": {
    normalized: "Access Token",
    isSensitive: true,
    kind: "field",
  },
  accesstoken: {
    normalized: "Access Token",
    isSensitive: true,
    kind: "field",
  },
  access_token: {
    normalized: "Access Token",
    isSensitive: true,
    kind: "field",
  },
  "refresh token": {
    normalized: "Refresh Token",
    isSensitive: true,
    kind: "field",
  },
  refresh_token: {
    normalized: "Refresh Token",
    isSensitive: true,
    kind: "field",
  },
  token: { normalized: "Access Token", isSensitive: true, kind: "field" },
  "auth token": {
    normalized: "Auth Token",
    isSensitive: true,
    kind: "field",
  },
  "bearer token": {
    normalized: "Bearer Token",
    isSensitive: true,
    kind: "field",
  },
  "personal access token": {
    normalized: "Personal Access Token",
    isSensitive: true,
    kind: "field",
  },
  "client id": { normalized: "Client ID", isSensitive: false, kind: "field" },
  clientid: { normalized: "Client ID", isSensitive: false, kind: "field" },
  client_id: { normalized: "Client ID", isSensitive: false, kind: "field" },
  "client secret": {
    normalized: "Client Secret",
    isSensitive: true,
    kind: "field",
  },
  clientsecret: {
    normalized: "Client Secret",
    isSensitive: true,
    kind: "field",
  },
  client_secret: {
    normalized: "Client Secret",
    isSensitive: true,
    kind: "field",
  },
  "app id": { normalized: "App ID", isSensitive: false, kind: "field" },
  "app secret": {
    normalized: "App Secret",
    isSensitive: true,
    kind: "field",
  },

  // IDs, Infra, Misc
  "account id": {
    normalized: "Account ID",
    isSensitive: false,
    kind: "field",
  },
  accountid: { normalized: "Account ID", isSensitive: false, kind: "field" },
  account_id: {
    normalized: "Account ID",
    isSensitive: false,
    kind: "field",
  },
  "project id": {
    normalized: "Project ID",
    isSensitive: false,
    kind: "field",
  },
  projectid: { normalized: "Project ID", isSensitive: false, kind: "field" },
  project_id: {
    normalized: "Project ID",
    isSensitive: false,
    kind: "field",
  },
  host: { normalized: "Host", isSensitive: false, kind: "field" },
  hostname: { normalized: "Host", isSensitive: false, kind: "field" },
  server: { normalized: "Host", isSensitive: false, kind: "field" },
  "db host": { normalized: "Host", isSensitive: false, kind: "field" },
  database: { normalized: "Database", isSensitive: false, kind: "field" },
  db: { normalized: "Database", isSensitive: false, kind: "field" },
  "db name": { normalized: "Database", isSensitive: false, kind: "field" },
  "database name": {
    normalized: "Database",
    isSensitive: false,
    kind: "field",
  },
  port: { normalized: "Port", isSensitive: false, kind: "field" },
  "db port": { normalized: "Port", isSensitive: false, kind: "field" },
  website: { normalized: "Website", isSensitive: false, kind: "field" },
  site: { normalized: "Website", isSensitive: false, kind: "field" },
  domain: { normalized: "Website", isSensitive: false, kind: "field" },
  "recovery email": {
    normalized: "Recovery Email",
    isSensitive: false,
    kind: "field",
  },
  "backup email": {
    normalized: "Recovery Email",
    isSensitive: false,
    kind: "field",
  },
  notes: { normalized: "Notes", isSensitive: false, kind: "field" },
  note: { normalized: "Notes", isSensitive: false, kind: "field" },
  comment: { normalized: "Notes", isSensitive: false, kind: "field" },
  comments: { normalized: "Notes", isSensitive: false, kind: "field" },
};

const URL_SCHEMES = new Set([
  "http",
  "https",
  "ftp",
  "sftp",
  "ws",
  "wss",
  "mailto",
  "mysql",
  "postgres",
  "postgresql",
  "mongodb",
  "redis",
  "jdbc",
]);

const SENSITIVE_KEYWORD_REGEX =
  /\b(password|passwd|pwd|pass|secret|token|pin|passcode|passphrase|private|key)\b/i;

const SEPARATOR_LINE_REGEX = /^[-=*_]{3,}$/;
const HTTP_URL_REGEX = /^https?:\/\/[^\s]+$/i;
const EMAIL_ONLY_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let idSequence = 0;
function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${idSequence}`;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeLabelKey(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, (m) => (m === "-" ? "-" : " "))
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function resolveLabelSpec(rawLabel: string, value?: string): LabelSpec {
  const trimmed = rawLabel.trim();
  const key = normalizeLabelKey(trimmed);

  // Context-aware handling for "Login":
  // - If value is a URL, treat as Login URL.
  // - Otherwise treat as Username.
  if (key === "login") {
    if (value && isHttpUrl(value)) {
      return { normalized: "Login URL", isSensitive: false, kind: "loginUrl" };
    }
    return { normalized: "Username", isSensitive: false, kind: "field" };
  }

  const exact = KNOWN_LABELS[key] ?? KNOWN_LABELS[trimmed.toLowerCase()];
  if (exact) {
    return exact;
  }

  return {
    normalized: trimmed,
    isSensitive:
      SENSITIVE_KEYWORD_REGEX.test(trimmed) && !/\bpublic\b/i.test(trimmed),
    kind: "field",
  };
}

function isKnownStandaloneLabel(line: string): boolean {
  const cleaned = line.replace(/:$/, "").trim();
  const key = normalizeLabelKey(cleaned);
  return (
    key === "login" ||
    key in KNOWN_LABELS ||
    cleaned.toLowerCase() in KNOWN_LABELS
  );
}

interface ParsedLineMatch {
  rawLabel: string;
  value: string;
}

function matchLabelValueLine(line: string): ParsedLineMatch | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Never split standalone URLs at "https:" or "http:"
  if (HTTP_URL_REGEX.test(trimmed)) {
    return null;
  }

  // Pattern: "Label: value" or "Label:"
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0) {
    const left = trimmed.slice(0, colonIdx).trim();
    const right = trimmed.slice(colonIdx + 1).trim();

    if (!URL_SCHEMES.has(left.toLowerCase())) {
      const isKnown = isKnownStandaloneLabel(left);
      const looksLikeLabel =
        /^[A-Za-z][A-Za-z0-9 _\-/.]{0,48}$/.test(left) &&
        left.split(/\s+/).length <= 5;

      if (isKnown || (looksLikeLabel && right.length > 0)) {
        return { rawLabel: left, value: right };
      }
    }
  }

  // Pattern: ENV-style "API_KEY=value" or known label "Password=value"
  const eqIdx = trimmed.indexOf("=");
  if (eqIdx > 0) {
    const left = trimmed.slice(0, eqIdx).trim();
    const right = trimmed.slice(eqIdx + 1).trim();
    if (
      right.length > 0 &&
      (/^[A-Z][A-Z0-9_]{1,48}$/.test(left) || isKnownStandaloneLabel(left))
    ) {
      return { rawLabel: left, value: right };
    }
  }

  return null;
}

function cleanHeadingText(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*•]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/:$/, "")
    .trim();
}

function looksLikeHeadingCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (SEPARATOR_LINE_REGEX.test(trimmed)) return false;
  if (HTTP_URL_REGEX.test(trimmed)) return false;
  if (EMAIL_ONLY_REGEX.test(trimmed)) return false;
  if (matchLabelValueLine(trimmed) !== null) return false;
  if (isKnownStandaloneLabel(trimmed)) return false;
  return true;
}

function inferNameFromUrl(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "");
    if (!host) return null;
    const firstPart = host.split(".")[0];
    if (!firstPart) return host;
    return firstPart.charAt(0).toUpperCase() + firstPart.slice(1);
  } catch {
    return null;
  }
}

interface RawGroup {
  heading: string | null;
  lines: string[];
}

function splitIntoRawGroups(normalizedText: string): RawGroup[] {
  const allLines = normalizedText.split("\n");

  // First split by blank lines or divider lines into blocks
  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  for (const rawLine of allLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || SEPARATOR_LINE_REGEX.test(trimmed)) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
    } else {
      currentBlock.push(rawLine);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  // Merge standalone heading-only blocks with the immediately following block
  // when the following block does not already start with a heading.
  const mergedBlocks: string[][] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    const nextBlock = blocks[i + 1];
    if (
      block.length === 1 &&
      looksLikeHeadingCandidate(block[0]!) &&
      nextBlock &&
      nextBlock.length > 0 &&
      !looksLikeHeadingCandidate(nextBlock[0]!)
    ) {
      mergedBlocks.push([block[0]!, ...nextBlock]);
      i += 1;
    } else {
      mergedBlocks.push(block);
    }
  }

  // Within each block, detect multiple platforms if a heading candidate
  // appears after existing credential lines and is followed by credential lines.
  const rawGroups: RawGroup[] = [];

  for (const block of mergedBlocks) {
    let group: RawGroup = { heading: null, lines: [] };

    for (let i = 0; i < block.length; i += 1) {
      const line = block[i]!;
      const nextLine = block[i + 1];
      const nextIsCredentialLine =
        nextLine !== undefined &&
        (matchLabelValueLine(nextLine) !== null ||
          isKnownStandaloneLabel(nextLine));

      if (looksLikeHeadingCandidate(line)) {
        if (group.heading === null && group.lines.length === 0) {
          // Only treat a standalone line as a heading if there is at least one
          // following line in this block; otherwise preserve it as unparsed text.
          if (i + 1 < block.length) {
            group.heading = cleanHeadingText(line);
            continue;
          }
        }
        if (group.lines.length > 0 && nextIsCredentialLine) {
          rawGroups.push(group);
          group = { heading: cleanHeadingText(line), lines: [] };
          continue;
        }
      }

      group.lines.push(line);
    }

    if (group.heading !== null || group.lines.length > 0) {
      rawGroups.push(group);
    }
  }

  return rawGroups;
}

function parseRawGroup(raw: RawGroup, index: number): ParsedCredentialGroup {
  const warnings: string[] = [];
  let name = raw.heading ?? "";
  let loginUrl = "";
  const fields: ParsedCredentialField[] = [];
  const unparsedLines: string[] = [];

  const lines = raw.lines;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed) continue;

    // 1. Standalone HTTP/HTTPS URL
    if (HTTP_URL_REGEX.test(trimmed)) {
      if (!loginUrl) {
        loginUrl = trimmed;
      } else {
        fields.push({
          id: nextId("field"),
          fieldName: "Website",
          fieldValue: trimmed,
          isSensitive: false,
        });
      }
      continue;
    }

    // 2. Label: Value (or Label:)
    const match = matchLabelValueLine(trimmed);
    if (match) {
      let value = match.value;

      // Handle "Label:" with value on the next line
      if (!value && i + 1 < lines.length) {
        const nextTrimmed = lines[i + 1]!.trim();
        if (
          nextTrimmed &&
          matchLabelValueLine(nextTrimmed) === null &&
          !isKnownStandaloneLabel(nextTrimmed)
        ) {
          value = nextTrimmed;
          i += 1;
        }
      }

      if (!value) {
        warnings.push(
          `Label "${match.rawLabel}" had no value; review before saving.`,
        );
        continue;
      }

      const spec = resolveLabelSpec(match.rawLabel, value);
      if (spec.kind === "platform") {
        if (!name) {
          name = value;
        } else {
          fields.push({
            id: nextId("field"),
            fieldName: match.rawLabel,
            fieldValue: value,
            isSensitive: false,
          });
        }
      } else if (spec.kind === "loginUrl") {
        if (!loginUrl && isHttpUrl(value)) {
          loginUrl = value;
        } else {
          fields.push({
            id: nextId("field"),
            fieldName: spec.normalized,
            fieldValue: value,
            isSensitive: false,
          });
        }
      } else {
        fields.push({
          id: nextId("field"),
          fieldName: spec.normalized,
          fieldValue: value,
          isSensitive: spec.isSensitive,
        });
      }
      continue;
    }

    // 3. Pattern B: Standalone known label followed by value on next line
    if (isKnownStandaloneLabel(trimmed)) {
      const nextLine = i + 1 < lines.length ? lines[i + 1]!.trim() : "";
      if (
        nextLine &&
        matchLabelValueLine(nextLine) === null &&
        !isKnownStandaloneLabel(nextLine)
      ) {
        const spec = resolveLabelSpec(trimmed, nextLine);
        if (spec.kind === "platform") {
          if (!name) {
            name = nextLine;
          } else {
            fields.push({
              id: nextId("field"),
              fieldName: trimmed,
              fieldValue: nextLine,
              isSensitive: false,
            });
          }
        } else if (spec.kind === "loginUrl") {
          if (!loginUrl && isHttpUrl(nextLine)) {
            loginUrl = nextLine;
          } else {
            fields.push({
              id: nextId("field"),
              fieldName: spec.normalized,
              fieldValue: nextLine,
              isSensitive: false,
            });
          }
        } else {
          fields.push({
            id: nextId("field"),
            fieldName: spec.normalized,
            fieldValue: nextLine,
            isSensitive: spec.isSensitive,
          });
        }
        i += 1;
      } else {
        warnings.push(
          `Label "${trimmed}" was missing a value on the following line.`,
        );
      }
      continue;
    }

    // 4. Standalone email address without label
    if (EMAIL_ONLY_REGEX.test(trimmed)) {
      fields.push({
        id: nextId("field"),
        fieldName: "Email",
        fieldValue: trimmed,
        isSensitive: false,
      });
      continue;
    }

    // 5. Ambiguous / unlabelled text — preserve rather than discard
    unparsedLines.push(trimmed);
  }

  if (unparsedLines.length > 0) {
    fields.push({
      id: nextId("field"),
      fieldName: "Notes",
      fieldValue: unparsedLines.join("\n"),
      isSensitive: false,
    });
    warnings.push(
      "Some unlabelled text was preserved in Notes. Please review.",
    );
  }

  // Ensure at least one field exists if only a loginUrl or heading was parsed
  if (fields.length === 0 && loginUrl) {
    fields.push({
      id: nextId("field"),
      fieldName: "Login URL",
      fieldValue: loginUrl,
      isSensitive: false,
    });
  }

  if (!name) {
    const inferred = loginUrl ? inferNameFromUrl(loginUrl) : null;
    if (inferred) {
      name = inferred;
      warnings.push(
        `Platform name was inferred as "${inferred}" from the login URL.`,
      );
    } else {
      name = `Credential ${index + 1}`;
      warnings.push(
        "No platform name detected; please enter a credential name.",
      );
    }
  }

  if (fields.length === 0) {
    fields.push({
      id: nextId("field"),
      fieldName: "Notes",
      fieldValue: "",
      isSensitive: false,
    });
    warnings.push("No credential fields were detected for this platform.");
  }

  return {
    id: nextId("group"),
    name,
    loginUrl,
    fields,
    warnings,
  };
}

/**
 * Deterministic, synchronous, local-only parser for pasted credential blocks.
 * Never logs or transmits input.
 */
export function parseCredentialPasteText(
  rawInput: string,
): CredentialParseResult {
  const normalized = rawInput.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return {
      groups: [],
      warnings: ["Paste credential text before parsing."],
    };
  }

  const rawGroups = splitIntoRawGroups(normalized);
  const groups = rawGroups.map((raw, idx) => parseRawGroup(raw, idx));
  const globalWarnings: string[] = [];

  if (groups.length === 0) {
    globalWarnings.push("No credential groups could be detected.");
  }

  return {
    groups,
    warnings: globalWarnings,
  };
}
