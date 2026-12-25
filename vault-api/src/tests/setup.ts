process.env.DB_TYPE = "local"; // PGlite en memoria
process.env.JWT_SECRET = "test-jwt-secret-for-testing-only";
process.env.ALLOW_REGISTRATION = "true";
process.env.PORT = "0";

const { prepareDatabase } = await import("../db/index.js");
await prepareDatabase();
await prepareDatabase(); // repetirla no debe fallar
