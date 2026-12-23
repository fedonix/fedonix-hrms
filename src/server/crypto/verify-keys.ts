import "@/db/load-env";
import { closeDbPool } from "@/db";
import { loadVaultKeyring, zeroizeKeyring } from "@/server/crypto/keyring";
import { verifyVaultKeyIntegrity } from "@/server/crypto/rotation";

async function main() {
  const keyring = loadVaultKeyring();
  try {
    const summary = await verifyVaultKeyIntegrity({ keyring });
    console.log(
      JSON.stringify(
        {
          activeKeyVersion: keyring.activeVersion,
          loadedKeyVersions: keyring.availableVersions,
          ...summary,
        },
        null,
        2,
      ),
    );
    if (summary.olderVersionsStillInUse.length > 0) {
      console.warn(
        `[vault:verify-keys] WARNING: Do NOT remove key versions ${summary.olderVersionsStillInUse.map((v) => `V${v}`).join(", ")} until all credentials are rotated to V${keyring.activeVersion}.`,
      );
    }
    if (summary.failures.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    zeroizeKeyring(keyring);
    await closeDbPool();
  }
}

main().catch((error) => {
  console.error(
    `[vault:verify-keys] Failed: ${error instanceof Error ? error.message : "Unexpected error"}`,
  );
  process.exitCode = 1;
});
