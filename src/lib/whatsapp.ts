import type { PortfolioShareTemplate } from "@/lib/constants/enums";

/** Public-safe fields only. Callers must pass PUBLIC DTO data. */
export interface WhatsappPortfolioItem {
  title: string;
  tagline?: string | null;
  services?: string[];
  projectUrl?: string | null;
}

export interface BuildWhatsappMessageInput {
  items: WhatsappPortfolioItem[];
  shareUrl: string;
  template: PortfolioShareTemplate;
  recipientName?: string | null;
  senderName?: string | null;
}

export const WHATSAPP_URL_BUDGET = 1800; // encoded chars kept under typical limits

const NUMBER_EMOJI = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣"];

function clean(text: string): string {
  // Neutralise WhatsApp formatting characters inside user content.
  return text.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
}

export function truncate(text: string, max: number): string {
  const t = clean(text);
  if (t.length <= max) return t;
  return `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function renderItems(
  items: WhatsappPortfolioItem[],
  template: PortfolioShareTemplate,
  level: number,
): string[] {
  const lines: string[] = [];
  items.forEach((item, i) => {
    const bullet = NUMBER_EMOJI[i] ?? `${i + 1}.`;
    lines.push(`${bullet} *${truncate(item.title, 80)}*`);
    if (template === "DETAILED") {
      if (level <= 2 && item.tagline) {
        lines.push(`   ${truncate(item.tagline, 140)}`);
      }
      if (level <= 1 && item.services?.length) {
        lines.push(
          `   Services: ${truncate(item.services.slice(0, 4).join(", "), 90)}`,
        );
      }
      if (level <= 0 && item.projectUrl) {
        lines.push(`   🔗 ${item.projectUrl}`);
      }
    }
    lines.push("");
  });
  return lines;
}

/**
 * Builds a concise WhatsApp-ready message. Progressively drops optional lines
 * (links → services → taglines) until the encoded URL fits the budget.
 */
export function buildWhatsappMessage(input: BuildWhatsappMessageInput): string {
  const greeting = input.recipientName?.trim()
    ? `Hello ${truncate(input.recipientName, 40)}! 👋`
    : "Hello! 👋";
  const intro = input.senderName?.trim()
    ? `This is ${truncate(input.senderName, 40)} from FEDONIX – Business Solutions.`
    : "This is the team at FEDONIX – Business Solutions.";

  const closing =
    input.template === "DETAILED"
      ? "Would you like to discuss a similar project for your business?"
      : "Feel free to view our selected work anytime.";

  for (let level = 0; level <= 3; level++) {
    const body = [
      greeting,
      intro,
      "",
      input.items.length === 1
        ? "Here is a recent project we delivered:"
        : "Here are a few recent projects we delivered:",
      "",
      ...renderItems(input.items, input.template, level),
      `See the full showcase 👉 ${input.shareUrl}`,
      "",
      closing,
    ].join("\n");
    if (encodeURIComponent(body).length <= WHATSAPP_URL_BUDGET || level === 3) {
      return body;
    }
  }
  /* c8 ignore next */
  return "";
}

/** Normalises a phone number to wa.me digits-only (country code required). */
export function normalizeWhatsappNumber(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "").replace(/^00/, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function buildWaMeUrl(message: string, recipientNumber?: string | null): string {
  const text = encodeURIComponent(message);
  const number = recipientNumber ? normalizeWhatsappNumber(recipientNumber) : null;
  return number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`;
}
