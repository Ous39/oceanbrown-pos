import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { seedDatabase } from "./seed";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.path.startsWith("/api")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});

type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();

function limitSensitiveRoutes(req: Request, res: Response, next: NextFunction) {
  const isSensitive =
    req.path.startsWith("/api/auth") ||
    req.path.includes("/receipt/share-link") ||
    req.path.includes("/share/whatsapp") ||
    req.path.includes("/share/email") ||
    req.path.includes("/share/sms");

  if (!isSensitive) return next();

  const windowMs = Number(process.env.SENSITIVE_ROUTE_RATE_WINDOW_MS || 60_000);
  const maxHits = Number(process.env.SENSITIVE_ROUTE_RATE_MAX || 60);
  const key = `${req.ip || "unknown"}:${req.method}:${req.path}`;
  const now = Date.now();
  const bucket = rateBuckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }

  bucket.count += 1;
  if (bucket.count > maxHits) {
    res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ message: "Too many requests. Please wait and try again." });
  }

  return next();
}

app.use(limitSensitiveRoutes);

app.use(
  express.json({
    limit: process.env.JSON_BODY_LIMIT || "2mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: process.env.FORM_BODY_LIMIT || "2mb" }));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

const SENSITIVE_LOG_KEYS = /password|token|secret|authorization|cookie|session|otp|backup|pin|api[_-]?key/i;

function redactForLog(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth-limit]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redactForLog(item, depth + 1));
  if (!value || typeof value !== "object") return value;

  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    output[key] = SENSITIVE_LOG_KEYS.test(key) ? "[redacted]" : redactForLog(item, depth + 1);
  }
  return output;
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(redactForLog(capturedJsonResponse))}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  if (process.env.ENABLE_SEED_DATA === "true") {
    await seedDatabase();
  }
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error(err);
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  const host =
    process.env.HOST ||
    (process.platform === "win32" ? "127.0.0.1" : "0.0.0.0");

  httpServer.listen(
    {
      port,
      host,
      ...(process.platform === "win32" ? {} : { reusePort: true }),
    },
    () => {
      log(`serving on http://${host}:${port}`);
    },
  );
})();
