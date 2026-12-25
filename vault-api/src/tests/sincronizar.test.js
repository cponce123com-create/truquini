import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Dispositivo de mentira: un mapa en lugar de IndexedDB.
const disco = new Map();
let propio = "mio";
vi.mock("../../public/js/almacen.js", () => ({
  leer: async (k) => disco.get(k), guardar: async (k, v) => void disco.set(k, structuredClone(v)), quitar: async (k) => void disco.delete(k), vaciar: async () => disco.clear(),
  dispositivo: { get: () => propio, set: (v) => { propio = v; } },
}));
const { Sincronizador, enDispositivo } = await import("../../public/js/sincronizar.js");
const C = await import("../../public/js/cifrado.js");
const M = await import("../../public/js/modelo.js");

const maestra = "una frase larga de prueba";
const respuesta = (status, datos) => new Response(JSON.stringify(datos), { status });
/** Servidor de mentira con las mismas reglas que la API. */
function servidor() {
  const s = { fila: null, caido: false, perderRespuesta: false };
  vi.stubGlobal("fetch", async (ruta, { method, body }) => {
    if (s.caido) throw new TypeError("sin red");
    if (method === "GET") return s.fila ? respuesta(200, s.fila) : respuesta(404, {});
    const p = JSON.parse(body);
    if (s.fila && s.fila.version !== p.baseVersion && !p.supersedes.includes(s.fila.saveId)) return respuesta(409, { version: s.fila.version });
    s.fila = { ...p, version: (s.fila?.version ?? 0) + 1 };
    if (s.perderRespuesta) { s.perderRespuesta = false; throw new TypeError("respuesta perdida"); }
    return respuesta(200, { version: s.fila.version });
  });
  return s;
}
async function abierta() {
  const s = new Sincronizador(), boveda = M.nueva();
  await s.iniciar({ boveda, llave: await C.crearClave(maestra), usuario: "carlos", sesion: "si" });
  return s;
}
const guardar = async (s, nombre) => { M.agregar(s.boveda, "accounts", { name: nombre }); s.cambio(); await s.asegurar(); await s.enviar(); };
const nombres = async (o) => (await C.descifrar(o, maestra)).boveda.accounts.map((a) => a.name);

beforeEach(() => { disco.clear(); propio = "mio"; });
afterEach(() => vi.unstubAllGlobals());

describe("Guardado", () => {
  for (const tipo of ["mio", "ajeno"]) {
    it(`bloquear sin servidor conserva lo pendiente, cifrado (dispositivo ${tipo})`, async () => {
      propio = tipo; const srv = servidor(), s = await abierta();
      await guardar(s, "Render"); srv.caido = true; await guardar(s, "Agregada sin red");
      const { bien } = await s.cerrar();
      expect(bien).toBe(true); expect(s.boveda).toBeNull(); expect(s.llave).toBeNull();
      const { pendiente } = await enDispositivo();
      expect(JSON.stringify(pendiente)).not.toContain("Agregada");
      expect(await nombres(pendiente)).toEqual(["Render", "Agregada sin red"]);
    });
  }
  it("una respuesta perdida no provoca conflicto ni pérdida", async () => {
    const srv = servidor(), s = await abierta();
    await guardar(s, "uno"); srv.perderRespuesta = true; await guardar(s, "dos");
    expect(s.sinSubir).toBe(true);
    await guardar(s, "tres");
    expect(s.sinSubir).toBe(false);
    expect(await nombres(srv.fila)).toEqual(["uno", "dos", "tres"]);
    expect(disco.has("pendiente")).toBe(false);
    await s.cerrar();
  });
  it("si otro dispositivo guardó antes, combina en vez de bloquearse", async () => {
    const srv = servidor(), a = await abierta(); await guardar(a, "base");
    const b = new Sincronizador(), ab = await C.descifrar(srv.fila, maestra);
    await b.iniciar({ ...ab, usuario: "carlos", base: srv.fila.version, sesion: "si" });
    await guardar(b, "desde B"); await guardar(a, "desde A");
    expect((await nombres(srv.fila)).sort()).toEqual(["base", "desde A", "desde B"]);
    await a.cerrar(); await b.cerrar();
  });
});
