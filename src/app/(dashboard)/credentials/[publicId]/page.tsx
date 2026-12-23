import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import { getVaultEncryptionStatus } from "@/server/crypto/keyring";
import { listClientOptions } from "@/server/queries/clients";
import {
  getCredentialDetailByPublicId,
  listDistinctCredentialCategories,
  listDistinctCredentialPlatforms,
  listProjectOptionsForCredentials,
} from "@/server/queries/credentials";
import { CredentialDetailClient } from "@/components/credentials/CredentialDetailClient";

export const dynamic = "force-dynamic";

export default async function CredentialDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const vaultStatus = getVaultEncryptionStatus();

  const [credential, activeClients, projectOptions, platforms, categories] =
    await Promise.all([
      getCredentialDetailByPublicId(publicId),
      listClientOptions({ activeOnly: true }),
      listProjectOptionsForCredentials(),
      listDistinctCredentialPlatforms(),
      listDistinctCredentialCategories(),
    ]);

  if (!credential) {
    notFound();
  }

  return (
    <CredentialDetailClient
      credential={credential}
      vaultConfigured={vaultStatus.configured}
      activeClients={activeClients}
      projectOptions={projectOptions}
      platforms={platforms}
      categories={categories}
    />
  );
}
