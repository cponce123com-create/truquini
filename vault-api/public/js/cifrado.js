// Cifrado de la bóveda: PBKDF2-HMAC-SHA256 + AES-256-GCM, siempre en el navegador.
// La contraseña maestra y la clave nunca se envían ni se guardan.

export const MIN_MAESTRA = 12;
export const MAX_MAESTRA = 256;

const KDF_LEGADO = Object.freeze({ version: 1, name: "PBKDF2", hash: "SHA-256", iterations: 310000 });
export const KDF_ACTUAL = Object.freeze({ version: 2, name: "PBKDF2", hash: "SHA-256", iterations: 600000 });

export function leerKdf(crudo) {
  if (crudo === undefined || crudo === null || crudo === "") return { ...KDF_LEGADO };
  let o = crudo;
  if (typeof crudo === "string") {
    try { o = JSON.parse(crudo); } catch { throw new Error("Parámetros de cifrado no válidos"); }
  }
  const { version, iterations, name = "PBKDF2", hash = "SHA-256" } = o ?? {};
  // Los límites evitan que un archivo manipulado bloquee el navegador.
  if (name !== "PBKDF2" || hash !== "SHA-256" || !Number.isInteger(version) || version < 1 ||
      !Number.isInteger(iterations) || iterations < 100000 || iterations > 2000000) {
    throw new Error("Parámetros de cifrado no válidos");
  }
  return { version, name, hash, iterations };
}

export function aB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function deB64(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function derivar(maestra, sal, kdf = KDF_ACTUAL) {
  const p = leerKdf(kdf);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(maestra), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: sal, iterations: p.iterations, hash: p.hash },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Clave nueva con sal nueva. El mínimo se exige siempre, salvo al modernizar el
 *  cifrado de una bóveda que ya existía con una contraseña más corta. */
export async function crearClave(maestra, { yaExistia = false } = {}) {
  if (typeof maestra !== "string" || !maestra || (!yaExistia && maestra.length < MIN_MAESTRA)) {
    throw new Error(`La contraseña maestra necesita al menos ${MIN_MAESTRA} caracteres.`);
  }
  if (maestra.length > MAX_MAESTRA) throw new Error(`La contraseña maestra no puede pasar de ${MAX_MAESTRA} caracteres.`);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { clave: await derivar(maestra, sal), sal: aB64(sal), kdf: { ...KDF_ACTUAL } };
}

async function porTuberia(bytes, transformador) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transformador)).arrayBuffer());
}
const esGzip = (b) => b[0] === 0x1f && b[1] === 0x8b;

/** llave = { clave, sal, kdf }. Devuelve el objeto cifrado que se guarda o exporta. */
export async function cifrar(boveda, llave) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let claro = new TextEncoder().encode(JSON.stringify(boveda));
  if (boveda.settings?.compress && typeof CompressionStream === "function") {
    claro = await porTuberia(claro, new CompressionStream("gzip"));
  }
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, llave.clave, claro);
  const kdf = leerKdf(llave.kdf);
  return { v: kdf.version, salt: llave.sal, iv: aB64(iv), data: aB64(data), kdf: JSON.stringify(kdf) };
}

export async function descifrarCon(clave, obj) {
  let claro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(obj.iv) }, clave, deB64(obj.data)));
  if (esGzip(claro)) claro = await porTuberia(claro, new DecompressionStream("gzip"));
  return JSON.parse(new TextDecoder().decode(claro));
}

/** Abre un objeto cifrado con la contraseña maestra. */
export async function descifrar(obj, maestra) {
  const kdf = leerKdf(obj.kdf);
  const clave = await derivar(maestra, deB64(obj.salt), kdf);
  let boveda;
  try { boveda = await descifrarCon(clave, obj); }
  catch { throw new Error("Contraseña incorrecta o archivo dañado."); }
  return { boveda, llave: { clave, sal: obj.salt, kdf } };
}

// ---- Lectura de archivos: .vault, o la tabla vault_blobs exportada de Neon ----
function filasDeCsv(t) {
  const filas = []; let fila = [], campo = "", dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else dentro = false; } else campo += c;
    } else if (c === '"') dentro = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
    else if (c !== "\r") campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  const cab = filas.shift() ?? [];
  return filas.filter((f) => f.length === cab.length).map((f) => Object.fromEntries(cab.map((k, i) => [k.trim(), f[i]])));
}
export function leerArchivo(texto) {
  const t = texto.replace(/^\uFEFF/, "").trim();
  let datos;
  try { datos = /^[[{]/.test(t) ? JSON.parse(t) : filasDeCsv(t); } catch { datos = []; }
  if (datos && Array.isArray(datos.rows)) datos = datos.rows;
  if (!Array.isArray(datos)) datos = [datos];
  const [f] = datos.filter((x) => x && x.salt && x.iv && x.data)
    .sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")));
  if (!f) throw new Error("Este archivo no parece una bóveda de Truquini.");
  const kdf = f.kdf && !/^null$/i.test(f.kdf) ? f.kdf : null;
  return { salt: f.salt, iv: f.iv, data: f.data, kdf };
}
