import "@/db/load-env";
import fs from "node:fs";
import path from "node:path";
import { closeDbPool } from "@/db";
import { getServerEnv } from "@/lib/env";
import { executeInitialBootstrap } from "@/server/bootstrap";

function loadBootstrapPayload(): unknown {
  const env = getServerEnv();

  if (env.BOOTSTRAP_USERS_FILE.trim().length > 0) {
    const resolvedPath = path.resolve(process.cwd(), env.BOOTSTRAP_USERS_FILE);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(
        `BOOTSTRAP_USERS_FILE not found at ${resolvedPath}. Create the temporary JSON file or set BOOTSTRAP_USERS_JSON.`,
      );
    }
    const raw = fs.readFileSync(resolvedPath, "utf8");
    return JSON.parse(raw);
  }

  if (env.BOOTSTRAP_USERS_JSON.trim().length > 0) {
    return JSON.parse(env.BOOTSTRAP_USERS_JSON);
  }

  throw new Error(
    "No bootstrap accounts supplied. Set BOOTSTRAP_USERS_FILE=./bootstrap-users.json or BOOTSTRAP_USERS_JSON before running pnpm db:bootstrap. See README.md for the required 6-account format.",
  );
}

async function main() {
  const payload = loadBootstrapPayload();
  const result = await executeInitialBootstrap(payload);

  if (!result.ok) {
    console.error(`[db:bootstrap] Failed (${result.code}): ${result.message}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `[db:bootstrap] Success: initialized ${result.createdCount} accounts.`,
  );
  console.log(`  SUPER_ADMIN: ${result.superAdminUsername}`);
  console.log(`  MEMBERS:     ${result.memberUsernames.join(", ")}`);
  console.log("");
  console.log(
    "SECURITY REMINDER: Immediately delete any temporary bootstrap-users.json file and remove BOOTSTRAP_USERS_FILE / BOOTSTRAP_USERS_JSON from your environment.",
  );
}

main()
  .catch((error) => {
    const err = error as { message?: string };
    console.error(`[db:bootstrap] Error: ${err.message ?? "Bootstrap failed."}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
