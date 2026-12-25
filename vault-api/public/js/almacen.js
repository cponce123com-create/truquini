// Copia en el dispositivo (IndexedDB). Aquí solo entra texto YA cifrado.
const NOMBRE = "truquini", TABLA = "datos";
let conexion = null;

function abrir() {
  conexion ??= new Promise((ok, mal) => {
    const r = indexedDB.open(NOMBRE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { conexion = null; mal(r.error); };
  });
  return conexion;
}
async function pedir(modo, f) {
  const bd = await abrir();
  return new Promise((ok, mal) => {
    const tx = bd.transaction(TABLA, modo, { durability: "strict" });
    const r = f(tx.objectStore(TABLA));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}
export const leer = (k) => pedir("readonly", (t) => t.get(k));
export const guardar = (k, v) => pedir("readwrite", (t) => t.put(v, k));
export const quitar = (k) => pedir("readwrite", (t) => t.delete(k));
export const vaciar = () => pedir("readwrite", (t) => t.clear());

/** "mio": guarda la copia cifrada. "ajeno": no deja nada, salvo cambios sin subir. */
export const dispositivo = {
  get: () => { try { return localStorage.getItem("truquini.dispositivo"); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem("truquini.dispositivo", v) : localStorage.removeItem("truquini.dispositivo"); } catch { /* sin permiso */ } },
};
