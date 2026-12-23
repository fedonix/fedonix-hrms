import "@/db/load-env";
import { closeDbPool } from "@/db";
import { loadVaultKeyring, zeroizeKeyring } from "@/server/crypto/keyring";
import {
  rotateVaultCredentials,
  type KeyRotationMode,
} from "@/server/crypto/rotation";

async function main() {
  const modeArg = process.argv.find((a) => a.startsWith("--mode="));
  const mode: KeyRotationMode =
    modeArg?.split("=")[1]?.toLowerCase() === "dek"
      ? "DEK_ROTATE"
      : "KEK_REWRAP";

  const keyring = loadVaultKeyring();
  try {
    console.log(
      `[vault:rotate-kek] Starting ${mode} targeting KEK V${keyring.activeVersion} (loaded versions: ${keyring.availableVersions.map((v) => `V${v}`).join(", ")})...`,
    );
    const summary = await rotateVaultCredentials({ keyring, mode });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    zeroizeKeyring(keyring);
    await closeDbPool();
  }
}

main().catch((error) => {
  console.error(
    `[vault:rotate-kek] Failed: ${error instanceof Error ? error.message : "Unexpected error"}`,
  );
  process.exitCode = 1;
});
