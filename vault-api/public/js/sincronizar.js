// Guardado: primero en el dispositivo (cifrado), después en el servidor.
//
// Garantías:
//  - Un cambio nunca se borra por falta de servidor: queda cifrado como "pendiente".
//  - Cada envío lleva un identificador. Si la respuesta se pierde, el siguiente
//    envío lo menciona y el servidor reconoce que era nuestro (no hay conflicto falso).
//  - Si otro dispositivo guardó antes, los cambios se combinan dato por dato.
import { cifrar, descifrar, descifrarCon } from "./cifrado.js";
import { combinar, normalizar, uid } from "./modelo.js";
import * as almacen from "./almacen.js";
import { dispositivo } from "./almacen.js";

export const ESPERA_MS = 75000; // Render gratuito tarda cerca de un minuto en despertar
const REINTENTOS_S = [5, 15, 60, 300];
const PAUSA_MS = 700;

export async function api(metodo, ruta, cuerpo, espera = ESPERA_MS) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), espera);
  try {
    const r = await fetch(ruta, {
      method: metodo, credentials: "same-origin", signal: control.signal,
      headers: cuerpo ? { "Content-Type": "application/json" } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const datos = await r.json().catch(() => null);
    // Una página de "servicio suspendido" responde HTML: eso no es nuestra API.
    if (!datos) return { ok: false, estado: 0, datos: { error: "El servidor no está disponible ahora." } };
    return { ok: r.ok, estado: r.status, datos };
  } catch {
    return { ok: false, estado: 0, datos: { error: "No se pudo conectar con el servidor." } };
  } finally { clearTimeout(t); }
}

// Texto cifrado que no se pudo guardar en el dispositivo (p. ej. modo privado).
let rescate = null;

export class Sincronizador extends EventTarget {
  boveda = null; llave = null; usuario = null;
  base = 0;            // versión del servidor de la que parte nuestra copia
  enviados = [];       // envíos cuya respuesta no llegó
  pendiente = null;    // último cifrado que aún no confirma el servidor
  sesion = "?";        // "?" sin comprobar, "si", "no"
  modo = "servidor";   // "archivo": solo .vault, sin servidor
  estado = { tipo: "ok", texto: "" };
  #reloj = null; #reintento = null; #fallos = 0; #sucio = false; #cadena = Promise.resolve(); #enviando = null;

  #avisar(tipo, detalle) { this.dispatchEvent(new CustomEvent(tipo, { detail: detalle })); }
  #poner(tipo, texto) { this.estado = { tipo, texto }; this.#avisar("estado"); }
  get sinSubir() { return this.#sucio || !!this.pendiente; }

  /** Empieza a trabajar con una bóveda ya abierta. */
  async iniciar({ boveda, llave, usuario, base = 0, enviados = [], pendiente = null, modo = "servidor", sesion = "?" }) {
    Object.assign(this, { boveda, llave, usuario, base, enviados, pendiente, modo, sesion });
    this.#sucio = false; this.#fallos = 0;
    if (modo === "archivo") { this.#poner("local", "Archivo local"); return; }
    if (normalizar(boveda) || llave.kdf.version < 2) this.cambio();
    this.#refrescarEstado();
  }

  #refrescarEstado() {
    if (this.modo === "archivo") return this.#poner(this.#sucio ? "aviso" : "local", this.#sucio ? "Exporta para guardar" : "Archivo local");
    if (this.sesion === "no") return this.#poner("aviso", this.sinSubir ? "Guardado aquí · inicia sesión" : "Inicia sesión para sincronizar");
    if (this.sinSubir) return this.#poner("espera", "Guardando…");
    this.#poner("ok", this.sesion === "si" ? "Sincronizado" : "Copia local");
  }

  /** Llamar después de cada cambio en `boveda`. */
  cambio() {
    this.#sucio = true;
    this.#refrescarEstado();
    if (this.modo === "archivo") return;
    clearTimeout(this.#reloj);
    this.#reloj = setTimeout(() => this.asegurar().then(() => this.enviar()), PAUSA_MS);
  }

  /** Cifra lo último y lo deja en el dispositivo. */
  asegurar(forzar = false) {
    const tarea = async () => {
      clearTimeout(this.#reloj);
      if (!this.#sucio || !this.llave || this.modo === "archivo") return;
      this.#sucio = false;
      const obj = await cifrar(this.boveda, this.llave);
      this.pendiente = { ...obj, saveId: uid() };
      await this.#anotar(forzar);
    };
    return (this.#cadena = this.#cadena.then(tarea, tarea));
  }

  async #anotar(forzar) {
    if (!this.pendiente || !(forzar || dispositivo.get() === "mio")) return true;
    const reg = { ...this.pendiente, usuario: this.usuario, base: this.base, enviados: this.enviados };
    try { await almacen.guardar("pendiente", reg); rescate = null; return true; }
    catch { rescate = reg; return false; }
  }

  enviar() {
    if (this.#enviando) return this.#enviando;
    return (this.#enviando = this.#enviarTodo().finally(() => { this.#enviando = null; }));
  }

  async #enviarTodo() {
    clearTimeout(this.#reintento);
    while (this.pendiente && this.modo !== "archivo") {
      if (this.sesion === "no") return this.#refrescarEstado();
      const p = this.pendiente;
      if (!this.enviados.includes(p.saveId)) this.enviados = [...this.enviados, p.saveId].slice(-50);
      await this.#anotar(false);
      this.#poner("espera", "Guardando…");
      const { v: _v, ...obj } = p;
      const r = await api("PUT", "/api/vault", { ...obj, baseVersion: this.base, supersedes: this.enviados });

      if (r.ok) {
        this.sesion = "si"; this.#fallos = 0;
        this.base = r.datos.version; this.enviados = [];
        const mismo = this.pendiente === p;
        if (mismo) this.pendiente = null;
        if (dispositivo.get() === "mio") {
          await almacen.guardar("copia", { ...obj, usuario: this.usuario, version: this.base }).catch(() => {});
        }
        if (mismo) { rescate = null; await almacen.quitar("pendiente").catch(() => {}); }
        else await this.#anotar(false);
        continue;
      }
      if (r.estado === 409) {
        if (!(await this.traer())) return;
        continue;
      }
      if (r.estado === 401) { this.sesion = "no"; this.#refrescarEstado(); this.#avisar("sesion"); return; }
      if (r.estado === 400 || r.estado === 413) { this.#poner("error", r.datos.error || "El servidor rechazó el guardado"); return; }
      const s = REINTENTOS_S[Math.min(this.#fallos++, REINTENTOS_S.length - 1)];
      this.#reintento = setTimeout(() => this.enviar(), s * 1000);
      this.#poner("aviso", dispositivo.get() === "mio" ? "Guardado aquí · falta subir" : "Sin conexión · falta subir");
      return;
    }
    this.#refrescarEstado();
  }

  /** Trae lo que haya de nuevo en el servidor. Devuelve false si no se pudo. */
  async traer() {
    if (this.modo === "archivo" || !this.llave) return true;
    const r = await api("GET", `/api/vault${this.base ? `?since=${this.base}` : ""}`);
    if (!this.llave) return false; // se bloqueó mientras tanto
    if (r.estado === 401) { this.sesion = "no"; this.#refrescarEstado(); this.#avisar("sesion"); return false; }
    if (r.estado === 404) { this.sesion = "si"; this.base = 0; this.#sucio ||= !this.pendiente; await this.asegurar(); return true; }
    if (!r.ok) { this.#poner("aviso", this.sinSubir ? "Guardado aquí · falta subir" : "Sin conexión"); return false; }
    this.sesion = "si";
    if (r.datos.unchanged) { this.#refrescarEstado(); return true; }

    const remoto = r.datos;
    if (this.enviados.includes(remoto.saveId)) { // era nuestro
      this.base = remoto.version;
      this.#refrescarEstado();
      return true;
    }
    let datos;
    try {
      if (remoto.salt !== this.llave.sal) throw 0;
      datos = await descifrarCon(this.llave.clave, remoto);
    } catch {
      // La contraseña maestra se cambió en otro dispositivo.
      this.#poner("aviso", "Falta la contraseña maestra nueva");
      this.#avisar("clave-cambiada", remoto);
      return false;
    }
    await this.#adoptar(datos, remoto);
    return true;
  }

  async conClaveNueva(remoto, maestra) {
    const { boveda, llave } = await descifrar(remoto, maestra);
    this.llave = llave;
    await this.#adoptar(boveda, remoto);
    return this.enviar();
  }

  async #adoptar(datos, remoto) {
    if (!this.boveda) return; // se bloqueó mientras tanto
    normalizar(datos);
    const conCambios = this.sinSubir;
    // Object.assign conserva la referencia que usa la pantalla.
    const v = conCambios ? combinar(this.boveda, datos) : datos;
    for (const k of Object.keys(this.boveda)) delete this.boveda[k];
    Object.assign(this.boveda, v);
    this.base = remoto.version; this.enviados = [];
    if (conCambios) { this.#sucio = true; await this.asegurar(); }
    if (dispositivo.get() === "mio") {
      const { salt, iv, data, kdf } = remoto;
      await almacen.guardar("copia", { salt, iv, data, kdf, usuario: this.usuario, version: this.base }).catch(() => {});
    }
    this.#refrescarEstado();
    this.#avisar("datos", { combinado: conCambios });
  }

  /** Revisa el servidor y sube lo que falte. */
  async sincronizar() {
    if (this.modo === "archivo") return;
    await this.asegurar();
    if (await this.traer()) await this.enviar();
  }

  async cambiarLlave(llave) {
    this.llave = llave; this.#sucio = true;
    await this.asegurar();
    await this.enviar();
  }

  exportado() { if (this.modo === "archivo") { this.#sucio = false; this.#refrescarEstado(); } }

  /** Guarda la copia actual al marcar el dispositivo como propio. */
  async guardarCopia() {
    const obj = await cifrar(this.boveda, this.llave);
    await almacen.guardar("copia", { ...obj, usuario: this.usuario, version: this.base });
    if (this.pendiente) await this.#anotar(true);
  }

  /** Cierra la bóveda sin perder nada. `archivo` es la copia cifrada del modo sin servidor. */
  async cerrar() {
    let bien = true, archivo = null;
    if (this.modo === "archivo") {
      archivo = { ...(await cifrar(this.boveda, this.llave)), sucio: this.#sucio };
    } else {
      await this.asegurar(true);
      if (this.pendiente) {
        bien = await this.#anotar(true);
        if (this.sesion !== "no") await Promise.race([this.enviar(), new Promise((r) => setTimeout(r, 4000))]);
        if (!this.pendiente) bien = true;
      }
    }
    clearTimeout(this.#reloj); clearTimeout(this.#reintento);
    this.boveda = this.llave = this.pendiente = null; this.#sucio = false;
    return { bien, archivo };
  }
}

export const hayRescate = () => !!rescate;

/** Lo que hay en este dispositivo: cambios sin subir y última copia. */
export async function enDispositivo() {
  const [pendiente, copia] = await Promise.all([
    almacen.leer("pendiente").catch(() => null), almacen.leer("copia").catch(() => null)]);
  return { pendiente: pendiente ?? rescate, copia: copia ?? null };
}
