import { describe, it, expect } from "vitest";
import * as M from "../../public/js/modelo.js";
import * as C from "../../public/js/cifrado.js";

/** Bóveda con el formato anterior a los proyectos. */
const antigua = () => ({
  emails: [{ id: "e1", address: "uno@gmail.com", password: "a" }, { id: "e2", address: "dos@gmail.com", password: "b" }],
  accounts: [
    { id: "r1", name: "Render", username: "uno@gmail.com", password: "c", category: "hosting", notes: "Truquini" },
    { id: "n1", name: "Neon Truquini", username: "", password: "d", category: "base de datos" },
    { id: "f1", name: "Facebook", username: "dos@gmail.com", password: "e", category: "social" },
    { id: "x1", name: "Dudosa", username: "", password: "f", category: "otro" },
  ],
  links: [
    { id: "l1", from: "e1", to: "r1", type: "owner", label: "" },
    { id: "l2", from: "n1", to: "e2", type: "cross", label: "vinculado" },
    { id: "l3", from: "x1", to: "e1", type: "cross", label: "" }, { id: "l4", from: "e2", to: "x1", type: "cross", label: "" },
  ],
});

describe("Migración", () => {
  it("conserva todo y convierte en dueño al único correo conectado", () => {
    const v = antigua(), copia = structuredClone(v);
    expect(M.normalizar(v)).toBe(true);
    expect(v.emails).toEqual(copia.emails);
    expect(v.accounts).toEqual(copia.accounts);
    expect(M.duenio(v, "r1").id).toBe("e1");
    expect(M.duenio(v, "n1").id).toBe("e2");
    expect(M.duenio(v, "x1")).toBeNull(); // dos correos: no se adivina
    expect(M.normalizar(v)).toBe(false); // repetirla no cambia nada
  });
  it("lo dudoso queda por revisar, con los candidatos", () => {
    const v = antigua(); M.normalizar(v);
    const r = M.revisar(v).filter((x) => x.tipo === "sin-correo");
    expect(r.find((x) => x.id === "x1").candidatos.map((e) => e.id).sort()).toEqual(["e1", "e2"]);
    expect(r.find((x) => x.id === "f1").candidatos[0].id).toBe("e2"); // su usuario es ese correo
  });
  it("tolera una bóveda dañada o vacía", () => {
    for (const v of [{}, { emails: null, accounts: "x" }]) { M.normalizar(v); expect(M.arbol(v)).toEqual([]); }
  });
});

describe("Proyectos", () => {
  it("responde qué correo controla cada servicio de un proyecto", () => {
    const v = antigua(); M.normalizar(v);
    const [p] = M.cargaRapida(v, "- Truquini\n\n* truquini\n");
    expect(v.projects.length).toBe(1);
    const correos = Object.fromEntries(p.uses.map((u) => [u.service, M.duenio(v, u.accountId)?.address ?? null]));
    expect(correos).toEqual({ GitHub: null, Render: "uno@gmail.com", Neon: "dos@gmail.com", Cloudinary: null });
    expect(M.proyectosDeCorreo(v, "e2").map((x) => x.name)).toEqual(["Truquini"]);
    expect(M.buscar(v, "truquini").proyectos[0].id).toBe(p.id);
    expect(M.buscar(v, "facebook dos@").cuentas.map((a) => a.id)).toEqual(["f1"]);
  });
  it("respeta nombres con números o puntos", () => {
    const v = M.nueva();
    expect(M.cargaRapida(v, "1. Baja.pe\n2) EPM\n3000\nPisanucas 3000").map((p) => p.name)).toEqual(["Baja.pe", "EPM", "3000", "Pisanucas 3000"]);
  });
  it("borrar una cuenta deja el espacio del proyecto por completar", () => {
    const v = antigua(); M.normalizar(v); const [p] = M.cargaRapida(v, "Truquini");
    M.borrar(v, "r1");
    expect(p.uses.find((u) => u.service === "Render").accountId).toBeNull();
    expect(v.links.some((l) => l.to === "r1")).toBe(false);
  });
  it("tener Render en 15 correos no es un problema", () => {
    const v = M.nueva();
    for (let i = 0; i < 15; i++) { const e = M.agregar(v, "emails", { address: `c${i}@gmail.com`, password: `p${i}` }); const a = M.agregar(v, "accounts", { name: "Render", username: e.address, password: `r${i}` }); M.asignarDuenio(v, a.id, e.id); }
    expect(M.revisar(v)).toEqual([]);
    expect(M.arbol(v, "servicio")[0].hijos.length).toBe(15);
  });
});

describe("Combinar dispositivos", () => {
  const base = () => { const v = antigua(); M.normalizar(v); return v; };
  it("une cambios de ambos lados y respeta lo borrado", () => {
    const servidor = base(), local = structuredClone(servidor);
    M.agregar(local, "accounts", { id: "nuevaLocal", name: "TikTok" });
    M.agregar(servidor, "accounts", { id: "nuevaServidor", name: "Instagram" });
    M.tocar(Object.assign(local.accounts.find((a) => a.id === "r1"), { password: "cambiada" }));
    M.borrar(servidor, "f1");
    const v = M.combinar(local, servidor), ids = v.accounts.map((a) => a.id);
    expect(ids).toContain("nuevaLocal"); expect(ids).toContain("nuevaServidor"); expect(ids).not.toContain("f1");
    expect(v.accounts.find((a) => a.id === "r1").password).toBe("cambiada");
  });
  it("nunca deja dos dueños", () => {
    const servidor = base(), local = structuredClone(servidor);
    M.asignarDuenio(servidor, "x1", "e1"); M.asignarDuenio(local, "x1", "e2"); local.links.at(-1).m += 10;
    const v = M.combinar(local, servidor);
    expect(v.links.filter((l) => l.type === "owner" && l.to === "x1").length).toBe(1);
    expect(M.duenio(v, "x1").id).toBe("e2");
  });
});

describe("Cifrado", () => {
  const maestra = "una frase larga de prueba";
  it("exige 12 caracteres al crear, también si viene vacía", async () => {
    for (const m of ["", "1", "once letras"]) await expect(C.crearClave(m)).rejects.toThrow(/12/);
    await expect(C.crearClave("", { yaExistia: true })).rejects.toThrow();
  });
  it("abre lo que cifra, con y sin compresión", async () => {
    const llave = await C.crearClave(maestra), v = antigua();
    for (const compress of [false, true]) {
      v.settings = { compress };
      const o = await C.cifrar(v, llave);
      expect((await C.descifrar(o, maestra)).boveda).toEqual(v);
      await expect(C.descifrar(o, "otra contraseña")).rejects.toThrow(/incorrecta/);
    }
  });
  it("lee la tabla exportada de Neon en JSON y CSV, también sin columna kdf", async () => {
    const o = await C.cifrar(antigua(), await C.crearClave(maestra));
    const fila = { id: "1", ...o, updated_at: "2026-01-01" }, q = (x) => `"${String(x).replace(/"/g, '""')}"`;
    const csv = `${Object.keys(fila).join(",")}\n${Object.values(fila).map(q).join(",")}\n`;
    for (const t of [JSON.stringify([fila]), JSON.stringify({ rows: [fila] }), csv]) expect((await C.descifrar(C.leerArchivo(t), maestra)).boveda).toEqual(antigua());
    expect(C.leerArchivo("salt,iv,data\na,b,c").kdf).toBeNull();
    expect(() => C.leerArchivo("hola")).toThrow(/no parece/);
  });
});
