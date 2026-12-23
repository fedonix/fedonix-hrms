import "@/db/load-env";
import readline from "node:readline";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { closeDbPool, getPool } from "@/db";
import { users } from "@/db/schema/simplified";
import { normalizeUsername, strongPasswordSchema } from "@/lib/validators/auth";
import { hashPassword } from "@/server/auth/password";
import { revokeAllUserSessions } from "@/server/auth/session";

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    process.stdout.write(question);
    let value = "";
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (stdin.isTTY) stdin.setRawMode(true);
    const onData = (char: Buffer) => {
      const s = char.toString("utf8");
      if (s === "\r" || s === "\n") {
        if (stdin.isTTY) stdin.setRawMode(Boolean(wasRaw));
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        rl.close();
        resolve(value);
      } else if (s === "\u0003") {
        process.exit(1);
      } else if (s === "\u007f" || s === "\b") {
        value = value.slice(0, -1);
      } else {
        value += s;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const rawUsername = process.argv[2];
  if (!rawUsername) {
    throw new Error(
      "Usage: tsx src/db/set-dev-password.ts <username> (reads DEV_INITIAL_PASSWORD or prompts securely)",
    );
  }
  const username = normalizeUsername(rawUsername);

  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
  const currentDb = String(rows[0]?.db ?? "");
  if (currentDb !== "fedonix_hrms_dev") {
    throw new Error(
      `SAFETY ABORT: Expected 'fedonix_hrms_dev', got '${currentDb}'.`,
    );
  }

  const password =
    process.env.DEV_INITIAL_PASSWORD ??
    (await promptHidden(`Enter initial dev password for '${username}': `));

  const parsed = strongPasswordSchema.safeParse(password);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Weak password.");
  }

  const db = drizzle(pool);
  const existing = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  const target = existing[0];
  if (!target) {
    throw new Error(`User '${username}' not found in fedonix_hrms_dev.`);
  }

  const passwordHash = await hashPassword(parsed.data);
  await db
    .update(users)
    .set({ passwordHash })
    .where(eq(users.id, target.id));
  await revokeAllUserSessions(target.id);

  console.log(
    `[dev:set-password] Updated password hash and revoked sessions for '${target.username}' in '${currentDb}'.`,
  );
}

main()
  .catch((err) => {
    console.error("[dev:set-password] Failed:", err?.message ?? err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
