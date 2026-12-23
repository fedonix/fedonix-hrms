import { credentialListFilterSchema } from "@/lib/validators/credentials";
import { requirePageUser } from "@/server/auth/guards";
import { getVaultEncryptionStatus } from "@/server/crypto/keyring";
import { listClientOptions } from "@/server/queries/clients";
import {
  listCredentials,
  listDistinctCredentialCategories,
  listDistinctCredentialPlatforms,
  listProjectOptionsForCredentials,
} from "@/server/queries/credentials";
import { CredentialsDirectoryClient } from "@/components/credentials/CredentialsDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function CredentialsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = credentialListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    clientPublicId: firstParam(sp.clientPublicId),
    projectPublicId: firstParam(sp.projectPublicId),
    platform: firstParam(sp.platform),
    category: firstParam(sp.category),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : credentialListFilterSchema.parse({});

  const vaultStatus = getVaultEncryptionStatus();

  const [
    data,
    activeClients,
    allClients,
    projectOptions,
    platforms,
    categories,
  ] = await Promise.all([
    listCredentials(filters),
    listClientOptions({ activeOnly: true }),
    listClientOptions({ activeOnly: false }),
    listProjectOptionsForCredentials(),
    listDistinctCredentialPlatforms(),
    listDistinctCredentialCategories(),
  ]);

  return (
    <CredentialsDirectoryClient
      data={data}
      filters={{
        q: filters.q,
        status: filters.status,
        clientPublicId: filters.clientPublicId,
        projectPublicId: filters.projectPublicId,
        platform: filters.platform,
        category: filters.category,
      }}
      vaultConfigured={vaultStatus.configured}
      activeClients={activeClients}
      allClients={allClients}
      projectOptions={projectOptions}
      platforms={platforms}
      categories={categories}
    />
  );
}
