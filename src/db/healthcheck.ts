import "@/db/load-env";
import { checkDatabaseHealth, closeDbPool } from "@/db";

async function main() {
  const result = await checkDatabaseHealth();
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

main().finally(async () => {
  await closeDbPool();
});
