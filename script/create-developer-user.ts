import "dotenv/config";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";
import { db, pool } from "../server/db";
import { users } from "../shared/schema";

async function main() {
  const email = process.env.DEVELOPER_EMAIL || "developer@jallowsfruits.gm";
  const password = process.env.DEVELOPER_PASSWORD;
  const firstName = process.env.DEVELOPER_FIRST_NAME || "Developer";
  const lastName = process.env.DEVELOPER_LAST_NAME || "Studio";

  if (!password || password.length < 10) {
    throw new Error("Set DEVELOPER_PASSWORD to a strong password with at least 10 characters before running this script.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);

  if (existing[0]) {
    await db.update(users)
      .set({
        password: passwordHash,
        firstName,
        lastName,
        role: "developer" as any,
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(users.email, email));
    console.log(`Updated developer account: ${email}`);
  } else {
    await db.insert(users).values({
      email,
      password: passwordHash,
      firstName,
      lastName,
      role: "developer" as any,
      isActive: true,
    } as any);
    console.log(`Created developer account: ${email}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
