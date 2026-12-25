import "dotenv/config";
import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import authRoutes from "./routes/auth.js";
import vaultRoutes from "./routes/vault.js";
import { prepareDatabase } from "./db/index.js";

// Variables imprescindibles: mejor fallar al arrancar que a medio guardado.
const DB_TYPE = process.env.DB_TYPE || "neon";
const requeridas = ["JWT_SECRET", "PORT", ...(DB_TYPE === "neon" ? ["DATABASE_URL"] : [])];
for (const nombre of requeridas) {
  if (!process.env[nombre]) {
    console.error(`FATAL: falta la variable de entorno ${nombre}`);
    process.exit(1);
  }
}

const app = express();

// Compress HTML/JS/CSS and other static assets to reduce outbound bandwidth.
// Ciphertext in API bodies is effectively random and does not compress well,
// so skip it to avoid spending CPU for negligible savings.
app.use(
  compression({
    filter(req, res) {
      if (req.path.startsWith("/api/")) return false;
      return compression.filter(req, res);
    },
  })
);

// Render (y la mayoría de PaaS) sitúan un proxy delante de la app. Sin esto,
// express-rate-limit usa la IP del proxy y todos los clientes comparten límite.
const trustProxy = process.env.TRUST_PROXY ?? "1";
app.set(
  "trust proxy",
  trustProxy === "false"
    ? false
    : /^\d+$/.test(trustProxy)
      ? Number(trustProxy)
      : trustProxy
);

// Las respuestas de la API contienen material cifrado y metadatos de sesión:
// no deben quedar en cachés intermedias.
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// Security headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
      },
    },
  })
);

// La página y la API comparten origen, así que CORS solo hace falta si se
// define FRONTEND_ORIGIN para usar otro dominio.
if (process.env.FRONTEND_ORIGIN) {
  app.use(cors({ origin: process.env.FRONTEND_ORIGIN, credentials: true }));
}

// Parse cookies (for JWT)
app.use(cookieParser());

// El service worker lleva la huella de los archivos publicados: cuando algo
// cambia, el navegador baja la versión nueva una sola vez; si no, no baja nada.
const PUBLIC_DIR = path.resolve("public");
const huella = crypto.createHash("sha256");
for (const archivo of fs.readdirSync(PUBLIC_DIR, { recursive: true }).map(String).sort()) {
  const ruta = path.join(PUBLIC_DIR, archivo);
  if (fs.statSync(ruta).isFile()) huella.update(archivo).update(fs.readFileSync(ruta));
}
const VERSION = huella.digest("hex").slice(0, 12);
const serviceWorker = fs
  .readFileSync(path.join(PUBLIC_DIR, "sw.js"), "utf8")
  .replaceAll("__VERSION__", VERSION);

app.get("/sw.js", (_req, res) => {
  res.type("application/javascript").setHeader("Cache-Control", "no-cache");
  res.send(serviceWorker);
});

app.use(
  express.static(PUBLIC_DIR, {
    // "no-cache" = guardar, pero preguntar si cambió (respuesta 304 sin cuerpo).
    setHeaders: (res) => res.setHeader("Cache-Control", "no-cache"),
  })
);

// Mount API routes
app.use("/api/auth", authRoutes);
app.use("/api/vault", vaultRoutes);

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

if (!process.env.VITEST) {
  const PORT = parseInt(process.env.PORT!, 10);
  // Si la base no responde al arrancar, el servidor sigue en pie: la página y
  // la copia del dispositivo funcionan igual.
  prepareDatabase()
    .catch((err) => console.error("No se pudo preparar la base:", err?.cause?.message ?? err?.message))
    .finally(() => {
      app.listen(PORT, () => console.log(`Truquini ${VERSION} en el puerto ${PORT} (${DB_TYPE})`));
    });
}

export default app;
