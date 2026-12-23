import { requirePageUser } from "@/server/auth/guards";
import {
  listPortfolioShares,
  listPublishedPortfolioForSharing,
} from "@/server/queries/portfolio-shares";
import { WhatsappShareGeneratorClient } from "@/components/portfolio/WhatsappShareGeneratorClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function PortfolioSharePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requirePageUser();
  const sp = await searchParams;

  const [publishedItems, shares] = await Promise.all([
    listPublishedPortfolioForSharing(),
    listPortfolioShares(),
  ]);

  return (
    <WhatsappShareGeneratorClient
      publishedItems={publishedItems}
      shares={shares}
      initialSelectedPublicId={firstParam(sp.selected)}
      senderDisplayName={user.displayName}
    />
  );
}
