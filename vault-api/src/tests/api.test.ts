import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";

// Import the app — by this point env vars and DB are ready from setup.ts
const { default: app } = await import("../index.js");
const { db, vaultBlobs, vaultVersions } = await import("../db/index.js");

const TEST_USER = "testuser_truquini";
const TEST_PASS = "StrongPass123!";

let cookie = "";

const TEST_KDF = JSON.stringify({
  version: 2,
  name: "PBKDF2",
  hash: "SHA-256",
  iterations: 600000,
});

describe("Auth API", () => {
  it("POST /api/auth/register — creates a user", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: TEST_USER, password: TEST_PASS })
      .expect("Content-Type", /json/)
      .expect(201);

    expect(res.body).toHaveProperty("message", "Usuario creado exitosamente");
  });

  it("POST /api/auth/register — rejects duplicate", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: TEST_USER, password: TEST_PASS })
      .expect(409);

    expect(res.body).toHaveProperty("error", "El usuario ya existe");
  });

  it("POST /api/auth/register — rejects short password", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "newuser_test", password: "123" })
      .expect(400);

    expect(res.body).toHaveProperty(
      "error",
      "La contraseña debe tener al menos 8 caracteres"
    );
  });

  it("POST /api/auth/login — succeeds with valid credentials", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: TEST_USER, password: TEST_PASS })
      .expect(200);

    expect(res.body).toHaveProperty("username", TEST_USER);
    // Capture Set-Cookie for subsequent tests
    const setCookie = res.headers["set-cookie"];
    cookie = Array.isArray(setCookie) ? setCookie[0] : String(setCookie);
    expect(cookie).toBeTruthy();
  });

  it("POST /api/auth/login — fails with wrong password", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: TEST_USER, password: "WrongPassword!" })
      .expect(401);

    expect(res.body).toHaveProperty(
      "error",
      "Usuario o contraseña incorrectos"
    );
  });

  it("POST /api/auth/login — fails with nonexistent user", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "noone_exists", password: "SomePass123!" })
      .expect(401);

    expect(res.body).toHaveProperty(
      "error",
      "Usuario o contraseña incorrectos"
    );
  });

  it("POST /api/auth/login — rejects short username for security", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "ab", password: "SomePass123!" })
      .expect(400);

    expect(res.body).toHaveProperty(
      "error",
      "Usuario o contraseña incorrectos"
    );
  });

  it("GET /api/auth/me — returns username with valid cookie", async () => {
    const res = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookie)
      .expect(200);

    expect(res.body).toHaveProperty("username", TEST_USER);
  });

  it("GET /api/auth/me — fails without cookie", async () => {
    const res = await request(app).get("/api/auth/me").expect(401);

    expect(res.body).toHaveProperty("error");
    expect(res.body.error).toContain("No autorizado");
  });
});

describe("Vault API", () => {
  it("GET /api/vault — returns 401 without auth", async () => {
    const res = await request(app).get("/api/vault").expect(401);

    expect(res.body).toHaveProperty("error");
    expect(res.body.error).toContain("No autorizado");
  });

  it("GET /api/vault — returns 404 when no vault exists", async () => {
    const res = await request(app)
      .get("/api/vault")
      .set("Cookie", cookie)
      .expect(404);

    expect(res.body).toHaveProperty("error", "No hay bóveda guardada aún");
  });

  it("PUT /api/vault — creates a new blob", async () => {
    const blobPayload = {
      salt: "a".repeat(32),
      iv: "b".repeat(24),
      data: "c".repeat(100),
      kdf: TEST_KDF,
      baseVersion: 0,
    };

    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send(blobPayload)
      .expect(200);

    expect(res.body).toHaveProperty("updatedAt");
    expect(res.body).toHaveProperty("version", 1);
  });

  it("PUT /api/vault — updates existing blob", async () => {
    const blobPayload = {
      salt: "d".repeat(32),
      iv: "e".repeat(24),
      data: "f".repeat(200),
      kdf: TEST_KDF,
      baseVersion: 1,
    };

    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send(blobPayload)
      .expect(200);

    expect(res.body).toHaveProperty("updatedAt");
    expect(res.body).toHaveProperty("version", 2);
  });

  it("GET /api/vault — returns blob after PUT", async () => {
    const res = await request(app)
      .get("/api/vault")
      .set("Cookie", cookie)
      .expect(200);

    expect(res.body).toHaveProperty("salt");
    expect(res.body).toHaveProperty("iv");
    expect(res.body).toHaveProperty("data");
    expect(res.body).toHaveProperty("kdf", TEST_KDF);
    expect(res.body).toHaveProperty("version");
    expect(res.body.version).toBe(2); // was version 1 after first PUT
  });

  it("PUT /api/vault — rejects a stale baseVersion with 409 and no overwrite", async () => {
    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send({
        salt: "g".repeat(32),
        iv: "h".repeat(24),
        data: "i".repeat(300),
        kdf: TEST_KDF,
        baseVersion: 1, // current server version is 2
      })
      .expect(409);

    expect(res.body).toHaveProperty("version", 2);
    expect(res.body.error).toContain("modificada en otra pestaña o dispositivo");

    // La versión y el contenido deben seguir intactos.
    const current = await request(app)
      .get("/api/vault")
      .set("Cookie", cookie)
      .expect(200);

    expect(current.body.version).toBe(2);
    expect(current.body.data).toBe("f".repeat(200));
  });

  it("PUT /api/vault — rejects missing baseVersion", async () => {
    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send({
        salt: "a".repeat(32),
        iv: "b".repeat(24),
        data: "c".repeat(100),
        kdf: TEST_KDF,
      })
      .expect(400);

    expect(res.body.error).toContain("baseVersion es requerido");
  });

  it("PUT /api/vault — rejects oversized payload (JSON body > 6MB limit)", async () => {
    const oversizedPayload = {
      salt: "x".repeat(32),
      iv: "y".repeat(24),
      data: "z".repeat(7 * 1024 * 1024), // 7MB > 6MB JSON limit
      kdf: TEST_KDF,
      baseVersion: 2,
    };

    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send(oversizedPayload)
      .expect(413);
  });

  it("PUT /api/vault — rejects oversized data field (5MB limit)", async () => {
    // ~5.2MB data field triggers the custom field validation
    const oversizedPayload = {
      salt: "x".repeat(32),
      iv: "y".repeat(24),
      data: "z".repeat(5.2 * 1024 * 1024),
      kdf: TEST_KDF,
      baseVersion: 2,
    };

    const res = await request(app)
      .put("/api/vault")
      .set("Cookie", cookie)
      .send(oversizedPayload)
      .expect(400);

    expect(res.body).toHaveProperty(
      "error",
      "data excede el tamaño máximo (5MB)"
    );
  });

  it("PUT /api/vault — rejects without auth", async () => {
    const res = await request(app)
      .put("/api/vault")
      .send({ salt: "x", iv: "y", data: "z" })
      .expect(401);
  });

  // ---- Guardados cuya respuesta se perdió ----
  const guardar = (extra: Record<string, unknown>) =>
    request(app).put("/api/vault").set("Cookie", cookie)
      .send({ salt: "s".repeat(24), iv: "i".repeat(16), kdf: TEST_KDF, ...extra });
  const vigente = async () =>
    (await request(app).get("/api/vault").set("Cookie", cookie).expect(200)).body;

  it("reconoce un guardado propio aunque el cliente no recibiera la respuesta", async () => {
    const { version } = await vigente();
    await guardar({ data: "uno", baseVersion: version, saveId: "envio-0001" }).expect(200);
    // El cliente sigue creyendo que la versión es la anterior, pero menciona su envío.
    const r = await guardar({ data: "dos", baseVersion: version, saveId: "envio-0002", supersedes: ["envio-0001", "envio-0002"] }).expect(200);
    expect(r.body.version).toBe(version + 2);
    expect((await vigente()).data).toBe("dos");
  });

  it("un envío ajeno sigue siendo conflicto y no pisa nada", async () => {
    const { version } = await vigente();
    await guardar({ data: "otro", baseVersion: version - 1, saveId: "envio-0009", supersedes: ["envio-0009"] }).expect(409);
    expect((await vigente()).data).toBe("dos");
  });

  it("rechaza identificadores no válidos", async () => {
    const { version } = await vigente();
    await guardar({ data: "x", baseVersion: version, saveId: "'; DROP TABLE users;--" }).expect(400);
    await guardar({ data: "x", baseVersion: version, supersedes: "no-es-lista" }).expect(400);
  });

  it("no vuelve a transferir la bóveda si el dispositivo está al día", async () => {
    const { version } = await vigente();
    const r = await request(app).get(`/api/vault?since=${version}`).set("Cookie", cookie).expect(200);
    expect(r.body).toEqual({ unchanged: true, version });
    const viejo = await request(app).get(`/api/vault?since=${version - 1}`).set("Cookie", cookie).expect(200);
    expect(viejo.body.data).toBe("dos");
  });

  // ---- Historial ----
  it("archiva cada versión anterior y permite leerla", async () => {
    const { version } = await vigente();
    const { body } = await request(app).get("/api/vault/versions").set("Cookie", cookie).expect(200);
    expect(body.versions[0].version).toBe(version - 1);
    expect(body.versions[0]).not.toHaveProperty("data");
    const v = await request(app).get(`/api/vault/versions/${version - 1}`).set("Cookie", cookie).expect(200);
    expect(v.body.data).toBe("uno");
    await request(app).get("/api/vault/versions/9999").set("Cookie", cookie).expect(404);
    await request(app).get("/api/vault/versions").expect(401);
  });

  it("conserva las 10 últimas y una por día durante 30 días", async () => {
    const [{ userId }] = await db.select({ userId: vaultBlobs.userId }).from(vaultBlobs);
    const dia = 24 * 3600 * 1000, hoy = Date.now();
    const antiguas = [];
    // 40 días hacia atrás, dos versiones por día (versiones negativas = más viejas).
    for (let d = 1; d <= 40; d++) for (const n of [1, 0]) {
      antiguas.push({ userId, salt: "s", iv: "i", data: `d${d}-${n}`, version: -(d * 2 + n), savedAt: new Date(hoy - d * dia) });
    }
    await db.insert(vaultVersions).values(antiguas);
    for (let i = 0; i < 12; i++) await guardar({ data: `n${i}`, baseVersion: (await vigente()).version, saveId: `envio-n${i}xxxx` }).expect(200);
    const filas = await db.select().from(vaultVersions);
    const viejas = filas.filter((f) => f.version < 0);
    expect(viejas.every((f) => f.data.endsWith("-0"))).toBe(true); // la última de cada día
    expect(viejas.length).toBeGreaterThanOrEqual(29);
    expect(viejas.length).toBeLessThanOrEqual(30);
    expect(filas.filter((f) => f.version > 0).length).toBe(10);
  });

  it("borra el historial sin tocar la bóveda vigente", async () => {
    const antes = await vigente();
    await request(app).delete("/api/vault/versions").set("Cookie", cookie).expect(200);
    const { body } = await request(app).get("/api/vault/versions").set("Cookie", cookie).expect(200);
    expect(body.versions).toEqual([]);
    expect(await vigente()).toEqual(antes);
  });
});

describe("Página", () => {
  it("sirve el service worker con la huella de los archivos", async () => {
    const r = await request(app).get("/sw.js").expect(200);
    expect(r.text).toMatch(/truquini-[0-9a-f]{12}/);
  });
  it("todo archivo que el service worker guarda existe", async () => {
    const { text } = await request(app).get("/sw.js");
    const rutas = [...text.split("];")[0].matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]);
    expect(rutas.length).toBeGreaterThan(10);
    for (const r of rutas) await request(app).get(r).expect(200);
  });
});
