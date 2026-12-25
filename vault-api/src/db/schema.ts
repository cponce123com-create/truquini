import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** Versión vigente de la bóveda: una fila cifrada por usuario. */
export const vaultBlobs = pgTable(
  "vault_blobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    salt: text("salt").notNull(),
    iv: text("iv").notNull(),
    data: text("data").notNull(),
    // Parámetros del KDF (JSON público). Null = PBKDF2 legado.
    kdf: text("kdf"),
    // Identificador del último guardado aceptado. Permite al cliente reconocer
    // un guardado propio cuya respuesta nunca le llegó.
    saveId: text("save_id"),
    version: integer("version").default(1).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({ userUnique: uniqueIndex("vault_blobs_user_id_unique").on(t.userId) })
);

/** Historial cifrado, para poder volver atrás. */
export const vaultVersions = pgTable(
  "vault_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    salt: text("salt").notNull(),
    iv: text("iv").notNull(),
    data: text("data").notNull(),
    kdf: text("kdf"),
    version: integer("version").notNull(),
    savedAt: timestamp("saved_at").notNull(),
  },
  (t) => ({
    userVersion: uniqueIndex("vault_versions_user_version_unique").on(t.userId, t.version),
  })
);
