import { notFound } from "next/navigation";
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
import { getProjectHeaderByPublicId } from "@/server/queries/projects";
import { CredentialsDirectoryClient } from "@/components/credentials/CredentialsDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function ProjectCredentialsPage({
  params,
  searchParams,
}: {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const { publicId } = await params;
  const sp = await searchParams;

  const project = await getProjectHeaderByPublicId(publicId);
  if (!project) {
    notFound();
  }

  const parsed = credentialListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    platform: firstParam(sp.platform),
    category: firstParam(sp.category),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
    projectPublicId: project.publicId,
  });

  const filters = parsed.success
    ? { ...parsed.data, projectPublicId: project.publicId }
    : credentialListFilterSchema.parse({ projectPublicId: project.publicId });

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
        clientPublicId: "",
        projectPublicId: project.publicId,
        platform: filters.platform,
        category: filters.category,
      }}
      basePath={`/projects/${project.publicId}/credentials`}
      embeddedProjectContext={{
        clientPublicId: project.client.publicId,
        projectPublicId: project.publicId,
        projectCode: project.projectCode,
        projectName: project.name,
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
