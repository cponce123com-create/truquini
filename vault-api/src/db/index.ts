import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { sql } from "drizzle-orm";
import * as schema from "./schema.js";

/**
 * DB_TYPE=neon  (producción) usa Neon por HTTP.
 * DB_TYPE=local (desarrollo y pruebas) usa PGlite: el mismo Postgres, embebido.
 */
const DB_TYPE = process.env.DB_TYPE || "neon";

type Db = ReturnType<typeof drizzleNeon<typeof schema>>;

async function connect(): Promise<Db> {
  if (DB_TYPE === "local") {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const dir = process.env.LOCAL_DB_DIR; // sin valor = solo en memoria
    // Ambos controladores comparten la API que usamos (select/insert/delete/execute).
    return drizzle(new PGlite(dir), { schema }) as unknown as Db;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta la variable de entorno DATABASE_URL");
  return drizzleNeon(neon(url), { schema });
}

export const db = await connect();
export const { users, vaultBlobs, vaultVersions } = schema;

/**
 * Prepara la base al arrancar. Solo AGREGA lo que falte: nunca borra ni cambia
 * columnas existentes, así que es seguro repetirlo en cada arranque.
 */
const PREPARACION = [
  sql`CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  sql`CREATE TABLE IF NOT EXISTS vault_blobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    salt text NOT NULL,
    iv text NOT NULL,
    data text NOT NULL,
    version integer NOT NULL DEFAULT 1,
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  sql`ALTER TABLE vault_blobs ADD COLUMN IF NOT EXISTS kdf text`,
  sql`ALTER TABLE vault_blobs ADD COLUMN IF NOT EXISTS save_id text`,
  sql`CREATE UNIQUE INDEX IF NOT EXISTS vault_blobs_user_id_unique ON vault_blobs (user_id)`,
  sql`CREATE TABLE IF NOT EXISTS vault_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    salt text NOT NULL,
    iv text NOT NULL,
    data text NOT NULL,
    kdf text,
    version integer NOT NULL,
    saved_at timestamp NOT NULL
  )`,
  sql`CREATE UNIQUE INDEX IF NOT EXISTS vault_versions_user_version_unique ON vault_versions (user_id, version)`,
];

export async function prepareDatabase(): Promise<void> {
  for (const paso of PREPARACION) await db.execute(paso);
}
