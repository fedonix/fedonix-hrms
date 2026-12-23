import { handleCredentialSecretPost } from "@/server/http/credential-secret-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string; fieldPublicId: string }> },
) {
  const params = await context.params;
  return handleCredentialSecretPost(request, params, "REVEAL");
}
