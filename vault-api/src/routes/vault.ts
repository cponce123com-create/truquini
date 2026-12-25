import express, { Router, type Request, type Response } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, vaultBlobs, vaultVersions } from "../db/index.js";
import { authMiddleware } from "../middleware/auth.js";
import { vaultReadLimiter, vaultWriteLimiter } from "../middleware/rateLimit.js";

const router = Router();

const MAX_DATA = 5 * 1024 * 1024;
const MAX_CORTO = 256;
const VERSIONES_RECIENTES = 10;
const DIAS_DE_HISTORIAL = 30;
const ID_GUARDADO = /^[A-Za-z0-9-]{8,64}$/;

/** No registrar el error completo: podría incluir el blob cifrado. */
function falla(res: Response, donde: string, err: unknown): void {
  const code = (err as { cause?: { code?: string }; code?: string })?.cause?.code
    ?? (err as { code?: string })?.code;
  console.error(`Bóveda (${donde}): error${code ? " " + code : ""}`);
  res.status(500).json({ error: "Error interno del servidor" });
}

const texto = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

const iso = (columna: ReturnType<typeof sql>) =>
  sql`to_char(${columna}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// GET /api/vault?since=N — devuelve el blob, o solo { unchanged } si el
// dispositivo ya tiene la versión N (así no se vuelve a transferir).
router.get("/", vaultReadLimiter, authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId;
    const since = Number(req.query.since);

    if (Number.isInteger(since) && since > 0) {
      const [igual] = await db
        .select({ version: vaultBlobs.version })
        .from(vaultBlobs)
        .where(and(eq(vaultBlobs.userId, userId), eq(vaultBlobs.version, since)))
        .limit(1);
      if (igual) {
        res.json({ unchanged: true, version: igual.version });
        return;
      }
    }

    const [blob] = await db
      .select({
        salt: vaultBlobs.salt,
        iv: vaultBlobs.iv,
        data: vaultBlobs.data,
        kdf: vaultBlobs.kdf,
        saveId: vaultBlobs.saveId,
        version: vaultBlobs.version,
        updatedAt: vaultBlobs.updatedAt,
      })
      .from(vaultBlobs)
      .where(eq(vaultBlobs.userId, userId))
      .limit(1);

    if (!blob) {
      res.status(404).json({ error: "No hay bóveda guardada aún" });
      return;
    }
    res.json(blob);
  } catch (err) {
    falla(res, "leer", err);
  }
});

// PUT /api/vault — crea o actualiza el blob cifrado y archiva la versión previa.
router.put(
  "/",
  vaultWriteLimiter,
  authMiddleware,
  express.json({ limit: "6mb" }),
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.userId;
      const { salt, iv, data, kdf, baseVersion, saveId, supersedes } = req.body ?? {};

      if (!texto(salt) || !texto(iv) || !texto(data)) {
        res.status(400).json({ error: "salt, iv y data son requeridos y deben ser strings" });
        return;
      }
      if (salt.length > MAX_CORTO || iv.length > MAX_CORTO) {
        res.status(400).json({ error: "salt o iv exceden el tamaño máximo (256 caracteres)" });
        return;
      }
      if (data.length > MAX_DATA) {
        res.status(400).json({ error: "data excede el tamaño máximo (5MB)" });
        return;
      }
      if (!Number.isInteger(baseVersion) || baseVersion < 0) {
        res.status(400).json({
          error: "baseVersion es requerido y debe ser un entero mayor o igual a 0",
        });
        return;
      }
      if (kdf !== undefined && kdf !== null && (!texto(kdf) || kdf.length > 512)) {
        res.status(400).json({ error: "kdf debe ser un string JSON de hasta 512 caracteres" });
        return;
      }
      if (saveId !== undefined && !(typeof saveId === "string" && ID_GUARDADO.test(saveId))) {
        res.status(400).json({ error: "saveId no es válido" });
        return;
      }
      const propios: unknown[] = supersedes ?? [];
      if (
        !Array.isArray(propios) ||
        propios.length > 50 ||
        !propios.every((x) => typeof x === "string" && ID_GUARDADO.test(x))
      ) {
        res.status(400).json({ error: "supersedes no es válido" });
        return;
      }

      // La escritura solo ocurre si el cliente partió de la versión vigente, o
      // si la vigente es un guardado suyo cuya respuesta se perdió. Todo va en
      // una sola sentencia: o se archiva y se guarda, o no cambia nada.
      const esPropio = propios.length
        ? sql`vault_blobs.save_id IN (${sql.join(propios.map((x) => sql`${x}`), sql`, `)})`
        : sql`false`;

      const { rows } = await db.execute<{ version: number; updatedAt: string }>(sql`
        WITH previa AS (
          SELECT user_id, salt, iv, data, kdf, version, updated_at
          FROM vault_blobs WHERE user_id = ${userId}::uuid
        ), nueva AS (
          INSERT INTO vault_blobs (user_id, salt, iv, data, kdf, save_id, version, updated_at)
          VALUES (${userId}::uuid, ${salt}, ${iv}, ${data}, ${kdf ?? null}, ${saveId ?? null},
                  1, now() AT TIME ZONE 'utc')
          ON CONFLICT (user_id) DO UPDATE SET
            salt = excluded.salt, iv = excluded.iv, data = excluded.data,
            kdf = excluded.kdf, save_id = excluded.save_id,
            version = vault_blobs.version + 1, updated_at = excluded.updated_at
          WHERE vault_blobs.version = ${baseVersion}::int OR ${esPropio}
          RETURNING version, updated_at
        ), archivo AS (
          INSERT INTO vault_versions (user_id, salt, iv, data, kdf, version, saved_at)
          SELECT user_id, salt, iv, data, kdf, version, updated_at
          FROM previa WHERE EXISTS (SELECT 1 FROM nueva)
          ON CONFLICT (user_id, version) DO NOTHING
        )
        SELECT version, ${iso(sql`updated_at`)} AS "updatedAt" FROM nueva
      `);

      if (!rows[0]) {
        const [actual] = await db
          .select({ version: vaultBlobs.version, updatedAt: vaultBlobs.updatedAt })
          .from(vaultBlobs)
          .where(eq(vaultBlobs.userId, userId))
          .limit(1);
        res.status(409).json({
          error: "La bóveda fue modificada en otra pestaña o dispositivo.",
          version: actual?.version ?? 0,
          updatedAt: actual?.updatedAt ?? null,
        });
        return;
      }

      // Conserva las 10 más recientes y la última de cada día (hora de Perú)
      // durante 30 días. Si falla, el guardado ya es válido.
      await db
        .execute(sql`
          DELETE FROM vault_versions WHERE user_id = ${userId}::uuid AND id NOT IN (
            SELECT id FROM (
              SELECT id, saved_at,
                row_number() OVER (ORDER BY version DESC) AS reciente,
                row_number() OVER (
                  PARTITION BY (saved_at - interval '5 hours')::date ORDER BY version DESC
                ) AS del_dia
              FROM vault_versions WHERE user_id = ${userId}::uuid
            ) v
            WHERE reciente <= ${VERSIONES_RECIENTES}::int
               OR (del_dia = 1 AND saved_at > (now() AT TIME ZONE 'utc')
                     - make_interval(days => ${DIAS_DE_HISTORIAL}::int))
          )`)
        .catch(() => console.error("Bóveda (historial): no se pudo depurar"));

      res.json(rows[0]);
    } catch (err) {
      falla(res, "guardar", err);
    }
  }
);

// GET /api/vault/versions — lista del historial, sin el contenido.
router.get("/versions", vaultReadLimiter, authMiddleware, async (req: Request, res: Response) => {
  try {
    const versiones = await db
      .select({
        version: vaultVersions.version,
        savedAt: vaultVersions.savedAt,
        size: sql<number>`length(${vaultVersions.data})`,
      })
      .from(vaultVersions)
      .where(eq(vaultVersions.userId, req.user!.userId))
      .orderBy(desc(vaultVersions.version));
    res.json({ versions: versiones });
  } catch (err) {
    falla(res, "historial", err);
  }
});

router.get(
  "/versions/:version",
  vaultReadLimiter,
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const version = Number(req.params.version);
      if (!Number.isInteger(version) || version < 1) {
        res.status(400).json({ error: "Versión no válida" });
        return;
      }
      const [v] = await db
        .select({
          salt: vaultVersions.salt,
          iv: vaultVersions.iv,
          data: vaultVersions.data,
          kdf: vaultVersions.kdf,
          version: vaultVersions.version,
          savedAt: vaultVersions.savedAt,
        })
        .from(vaultVersions)
        .where(
          and(eq(vaultVersions.userId, req.user!.userId), eq(vaultVersions.version, version))
        )
        .limit(1);
      if (!v) {
        res.status(404).json({ error: "Esa versión ya no existe" });
        return;
      }
      res.json(v);
    } catch (err) {
      falla(res, "leer versión", err);
    }
  }
);

router.delete(
  "/versions",
  vaultWriteLimiter,
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      await db.delete(vaultVersions).where(eq(vaultVersions.userId, req.user!.userId));
      res.json({ ok: true });
    } catch (err) {
      falla(res, "borrar historial", err);
    }
  }
);

export default router;
