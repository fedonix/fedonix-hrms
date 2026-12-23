import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildWaMeUrl, buildWhatsappMessage, WHATSAPP_URL_BUDGET } from "@/lib/whatsapp";

describe("Phase 7 Stage 5 — WhatsApp message templates, encoding & UI safety", () => {
  it("generates distinct SHORT and DETAILED messages within URL budget", () => {
    const shareUrl = "https://fedonix.example/s/" + "A".repeat(43);
    const items = [
      {
        title: "Aura Wellness",
        tagline: "Online booking & client portal for a wellness brand.",
        services: ["UI/UX Design", "Next.js"],
        projectUrl: "https://aura.example.com",
      },
      {
        title: "Velo Commerce",
        tagline: "Fast headless storefront.",
        services: ["E-Commerce"],
        projectUrl: "https://velo.example.com",
      },
    ];

    const shortMsg = buildWhatsappMessage({
      items,
      shareUrl,
      template: "SHORT",
      senderName: "Aarav",
    });
    expect(shortMsg).toContain("Aura Wellness");
    expect(shortMsg).toContain("Velo Commerce");
    expect(shortMsg).toContain(shareUrl);
    expect(shortMsg).not.toContain("Online booking & client portal");
    expect(encodeURIComponent(shortMsg).length).toBeLessThanOrEqual(
      WHATSAPP_URL_BUDGET,
    );

    const detailedMsg = buildWhatsappMessage({
      items,
      shareUrl,
      template: "DETAILED",
      senderName: "Aarav",
    });
    expect(detailedMsg).toContain("Online booking & client portal");
    expect(detailedMsg).toContain("https://aura.example.com");
    expect(detailedMsg).toContain(shareUrl);
    expect(encodeURIComponent(detailedMsg).length).toBeLessThanOrEqual(
      WHATSAPP_URL_BUDGET,
    );

    const waUrl = buildWaMeUrl(shortMsg, "+91 98765 43210");
    expect(waUrl.startsWith("https://wa.me/919876543210?text=")).toBe(true);
  });

  it("never shows a misleading 'Message Sent' status in WhatsappShareGeneratorClient", () => {
    const uiSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/portfolio/WhatsappShareGeneratorClient.tsx",
      ),
      "utf8",
    );
    expect(uiSrc).not.toMatch(/Message Sent|Successfully sent/i);
    expect(uiSrc).toContain("you review and send it yourself");
  });
});
