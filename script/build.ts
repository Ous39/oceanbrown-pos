import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile, copyFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";

// Server deps to bundle to reduce openat(2) syscalls,
// which helps cold start times.
const allowlist = [
  "@google/generative-ai",
  "@neondatabase/serverless",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "stripe",
  "uuid",
  "ws",
  "zod",
  "zod-validation-error",
];

async function copyRuntimeAssets() {
  await mkdir("dist", { recursive: true });

  const sessionSqlSource = path.resolve("node_modules/connect-pg-simple/table.sql");
  const sessionSqlTarget = path.resolve("dist/table.sql");

  if (!existsSync(sessionSqlSource)) {
    console.warn("Warning: connect-pg-simple table.sql was not found. Login sessions may fail.");
    return;
  }

  await copyFile(sessionSqlSource, sessionSqlTarget);
  console.log("Copied connect-pg-simple table.sql to dist/table.sql");
}

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  console.log("building client...");
  await viteBuild();

  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));

  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];

  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/index.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });

  await copyRuntimeAssets();
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});