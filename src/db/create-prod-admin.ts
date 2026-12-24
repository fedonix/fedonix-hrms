import readline from "node:readline";
import type { RowDataPacket } from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { ulid } from "ulid";
import { users } from "@/db/schema/simplified";
import { strongPasswordSchema } from "@/lib/validators/auth";
import { hashPassword } from "@/server/auth/password";
import {
  createProductionPool,
  sanitizeProdErrorMessage,
  verifyProductionDatabaseAndTls,
} from "@/db/prod-connection";

function promptHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error(
        "Interactive TTY required for hidden password prompt. Do not pipe passwords.",
      ),
    );
  }

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    process.stdout.write(question);
    let value = "";
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);

    const onData = (char: Buffer) => {
      const s = char.toString("utf8");
      if (s === "\r" || s === "\n") {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        rl.close();
        resolve(value);
      } else if (s === "\u0003") {
        stdin.setRawMode(Boolean(wasRaw));
        process.stdout.write("\n");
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
  const pool = createProductionPool();

  try {
    const connInfo = await verifyProductionDatabaseAndTls(pool);

    const [existingUsers] = await pool.query<RowDataPacket[]>(
      "SELECT username, role FROM users WHERE username = 'admin' OR role = 'SUPER_ADMIN'",
    );

    if (existingUsers.length > 0) {
      throw new Error(
        "SAFETY ABORT: An 'admin' or 'SUPER_ADMIN' account already exists in fedonix_hrms_prod.",
      );
    }

    const password = await promptHidden(
      "Enter password for production SUPER_ADMIN 'admin': ",
    );
    const confirmPassword = await promptHidden(
      "Confirm password for production SUPER_ADMIN 'admin': ",
    );

    if (password !== confirmPassword) {
      throw new Error("Passwords do not match.");
    }

    const parsed = strongPasswordSchema.safeParse(password);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Weak password.");
    }

    const passwordHash = await hashPassword(parsed.data);
    const publicId = ulid();

    const db = drizzle(pool);
    await db.insert(users).values({
      publicId,
      username: "admin",
      displayName: "Super Admin",
      passwordHash,
      role: "SUPER_ADMIN",
      isActive: true,
    });

    console.log(
      JSON.stringify(
        {
          ok: true,
          databaseName: connInfo.databaseName,
          publicId,
          username: "admin",
          role: "SUPER_ADMIN",
          isActive: true,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  const err = error as { code?: string };
  console.error(
    JSON.stringify(
      {
        ok: false,
        errorCode: err.code ?? "PROD_ADMIN_CREATE_FAILED",
        message: sanitizeProdErrorMessage(error),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
