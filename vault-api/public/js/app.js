import * as C from "./cifrado.js";
import * as M from "./modelo.js";
import * as almacen from "./almacen.js";
import { api, enDispositivo, hayRescate, Sincronizador } from "./sincronizar.js";
import { $, h, aviso, campo, campoClave, confirmar, descargar, fecha, hoja, preguntar } from "./interfaz.js";
import * as fichas from "./fichas.js";
import * as vistas from "./vistas.js";
import * as mapa from "./mapa.js";

const { dispositivo } = almacen;
const SIN_SERVIDOR = location.protocol === "file:";
const BLOQUEO_MS = 15 * 60 * 1000;
const sinc = new Sincronizador();
const puerta = $("#puerta"), app = $("#app"), contenido = $("#contenido");
let vista = "buscar", cerrando = false, archivoAbierto = "truquini";

const ctx = {
  boveda: () => sinc.boveda,
  cambio: () => sinc.cambio(),
  pintar,
  verEnMapa: (id) => { mapa.enfocar(id); ir("mapa"); },
};
[fichas, vistas, mapa].forEach((m) => m.conectar(ctx));

// ---------- Pantallas ----------
const VISTAS = { buscar: vistas.vistaBuscar, proyectos: vistas.vistaProyectos, arbol: vistas.vistaArbol, mapa: mapa.vistaMapa, ajustes: vistaAjustes };
function pintar() {
  if (!sinc.boveda) return;
  const y = contenido.scrollTop;
  mapa.parar();
  contenido.replaceChildren(VISTAS[vista]());
  contenido.scrollTop = y;
}
function ir(v) {
  vista = v;
  document.querySelectorAll("[data-vista]").forEach((b) => (b.dataset.vista === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  pintar();
  contenido.scrollTop = 0;
}
document.querySelectorAll("[data-vista]").forEach((b) => b.addEventListener("click", () => ir(b.dataset.vista)));
$("#agregar").addEventListener("click", fichas.menuAgregar);
$("#bloquear").addEventListener("click", () => bloquear());
$("#estado").addEventListener("click", () => { if (sinc.sesion === "no") iniciarSesionAqui(); else ir("ajustes"); });
let anchoPrevio = innerWidth;
addEventListener("resize", () => { if (vista === "mapa" && innerWidth !== anchoPrevio) pintar(); anchoPrevio = innerWidth; });

sinc.addEventListener("estado", () => { const e = $("#estado"); e.dataset.tipo = sinc.estado.tipo; $("span", e).textContent = sinc.estado.texto; });
sinc.addEventListener("datos", (e) => { pintar(); if (e.detail.combinado) aviso("Se combinaron los cambios de otro dispositivo"); });
sinc.addEventListener("clave-cambiada", (e) => pedirClaveNueva(e.detail));

// ---------- Puerta ----------
function mostrarPuerta(titulo, texto, ...x) {
  app.hidden = true; puerta.hidden = false;
  const error = h("p", { class: "error", role: "alert" });
  $("#puerta-caja").replaceChildren(h("h1", {}, titulo), h("p", { class: "tenue" }, texto), ...x.flat().filter(Boolean), error);
  $("#puerta-caja input:not([type=file])")?.focus();
  return (t) => { error.textContent = t; };
}
/** Formulario de la puerta que bloquea el botón mientras trabaja. */
function paso(campos, boton, trabajando, al) {
  const b = h("button", { type: "submit", class: "btn principal ancho" }, boton);
  return h("form", { onsubmit: async (e) => {
    e.preventDefault(); if (b.disabled) return;
    b.disabled = true; b.textContent = trabajando;
    const t = setTimeout(() => { b.textContent = "El servidor está despertando, puede tardar un minuto…"; }, 6000);
    try { await al(); } finally { clearTimeout(t); b.disabled = false; b.textContent = boton; }
  } }, campos, b);
}
const enlace = (t, al) => h("button", { type: "button", class: "enlace", onclick: al }, t);

function pantallaLogin(nota) {
  const u = h("input", { autocomplete: "username", required: true, autocapitalize: "none" }), c = campoClave({ autocomplete: "current-password", maxlength: "72", required: true });
  const mal = mostrarPuerta("Truquini", nota ?? "Entra con tu usuario para traer tu bóveda.",
    paso([campo("Usuario", u), campo("Contraseña de acceso", c.caja)], "Entrar", "Entrando…", async () => {
      mal("");
      const r = await api("POST", "/api/auth/login", { username: u.value.trim(), password: c.input.value });
      if (!r.ok) return mal(r.datos.error ?? "No se pudo iniciar sesión.");
      c.input.value = "";
      const v = await api("GET", "/api/vault");
      if (v.ok) return pantallaAbrir({ registro: v.datos, usuario: r.datos.username, delServidor: true });
      if (v.estado === 404) return pantallaCrear(r.datos.username);
      mal(v.datos.error ?? "No se pudo leer tu bóveda.");
    }),
    enlace("Abrir un archivo .vault sin iniciar sesión", () => pantallaArchivo()));
}

function pantallaAbrir({ registro, usuario, pendiente = null, delServidor = false }) {
  const c = campoClave({ autocomplete: "off", maxlength: String(C.MAX_MAESTRA), required: true });
  const mal = mostrarPuerta("Abre tu bóveda", pendiente ? "Tienes cambios guardados en este dispositivo que aún no se subieron." : delServidor ? "Escribe tu contraseña maestra." : "Tu copia está en este dispositivo: abre aunque no haya internet.",
    paso([campo("Contraseña maestra", c.caja)], "Abrir", "Abriendo…", async () => {
      mal("");
      try {
        const maestra = c.input.value;
        let { boveda, llave } = await C.descifrar(registro, maestra);
        if (llave.kdf.version < C.KDF_ACTUAL.version) { // cifrado antiguo: se moderniza
          llave = await C.crearClave(maestra, { yaExistia: true });
          M.tocar(boveda.settings ??= {});
          boveda.schema = Math.min(boveda.schema ?? 1, 1); // obliga a volver a guardar
        }
        if (delServidor) {
          const extra = await recuperarPendiente(registro, maestra, boveda);
          if (extra === false) return;
          if (extra) boveda = extra;
        }
        c.input.value = "";
        await entrar({ boveda, llave, usuario, sesion: delServidor ? "si" : "?", base: pendiente ? registro.base : registro.version,
          enviados: pendiente ? [...(registro.enviados ?? []), registro.saveId] : [],
          pendiente: pendiente ? { v: registro.v, salt: registro.salt, iv: registro.iv, data: registro.data, kdf: registro.kdf, saveId: registro.saveId } : null }, maestra);
        if (!delServidor) sinc.sincronizar();
      } catch (e) { mal(e.message); }
    }),
    enlace(delServidor ? "Entrar con otro usuario" : "Traer la bóveda del servidor", () => pantallaLogin()));
}

/** Al entrar por el servidor puede quedar aquí un cambio sin subir: se une, nunca se pisa. */
async function recuperarPendiente(remoto, maestra, boveda) {
  const { pendiente: p } = await enDispositivo();
  if (!p) return null;
  if (p.saveId && remoto.saveId === p.saveId) { // ya había llegado
    await almacen.quitar("pendiente").catch(() => {});
    return null;
  }
  try {
    const { boveda: b } = await C.descifrar(p, maestra);
    M.normalizar(b); M.normalizar(boveda);
    const unida = M.combinar(b, boveda); unida.schema = 1;
    return unida;
  } catch {
    const r = await preguntar("Hay cambios sin subir con otra contraseña", "Este dispositivo guarda cambios cifrados con una contraseña maestra anterior. Descárgalos antes de seguir; podrás abrirlos con esa contraseña.",
      [{ texto: "Cancelar", valor: null }, { texto: "Descargar y seguir", valor: "si", clase: "principal" }]);
    if (!r) return false;
    const { salt, iv, data, kdf } = p;
    descargar("truquini-cambios-sin-subir.vault", JSON.stringify({ salt, iv, data, kdf }));
    return null;
  }
}

function claveDoble() {
  const a = campoClave({ autocomplete: "new-password", maxlength: String(C.MAX_MAESTRA), required: true }), b = campoClave({ autocomplete: "new-password", maxlength: String(C.MAX_MAESTRA), required: true });
  return { campos: [campo("Contraseña maestra nueva", a.caja, `Mínimo ${C.MIN_MAESTRA} caracteres. Una frase larga es fácil de recordar.`), campo("Repítela", b.caja)],
    leer: () => { if (a.input.value !== b.input.value) throw new Error("Las contraseñas no coinciden."); return a.input.value; } };
}
function pantallaCrear(usuario) {
  const k = claveDoble();
  const mal = mostrarPuerta("Crea tu bóveda", "La contraseña maestra cifra todo. Si la olvidas, nadie puede recuperarla: anótala en un lugar físico seguro.",
    paso(k.campos, "Crear bóveda", "Creando…", async () => {
      mal("");
      try { const maestra = k.leer(), llave = await C.crearClave(maestra); await entrar({ boveda: M.nueva(), llave, usuario, sesion: usuario ? "si" : "?", modo: usuario ? "servidor" : "archivo" }, maestra); if (usuario) sinc.cambio(); }
      catch (e) { mal(e.message); }
    }),
    usuario && enlace("Ya tengo un archivo .vault y quiero subirlo", () => pantallaArchivo(usuario)));
}

function pantallaArchivo(usuario, enMemoria) {
  let reg = enMemoria ?? null;
  const c = campoClave({ autocomplete: "off", maxlength: String(C.MAX_MAESTRA), required: true });
  const nombre = h("span", {}, reg ? "Archivo que tenías abierto" : "Elegir archivo (.vault, .json o .csv)");
  const f = h("input", { type: "file", accept: ".vault,.json,.csv,.txt", class: "fuera", onchange: async () => {
    const x = f.files[0]; if (!x) return;
    try { reg = C.leerArchivo(await x.text()); archivoAbierto = x.name.replace(/\.[a-z]+$/i, ""); nombre.textContent = x.name; mal(""); c.input.focus(); }
    catch (e) { reg = null; mal(e.message); }
  } });
  const mal = mostrarPuerta(SIN_SERVIDOR ? "Truquini sin conexión" : "Abrir un archivo", "Todo ocurre en este dispositivo. Al terminar, exporta para conservar los cambios.",
    h("label", { class: "btn ancho archivo" }, f, nombre),
    paso([campo("Contraseña maestra", c.caja)], "Abrir", "Abriendo…", async () => {
      mal(""); if (!reg) return mal("Primero elige el archivo.");
      try {
        const maestra = c.input.value; let { boveda, llave } = await C.descifrar(reg, maestra);
        if (llave.kdf.version < C.KDF_ACTUAL.version) llave = await C.crearClave(maestra, { yaExistia: true });
        M.normalizar(boveda); c.input.value = "";
        await entrar({ boveda, llave, usuario, sesion: usuario ? "si" : "?", modo: usuario ? "servidor" : "archivo" }, maestra);
        if (usuario || enMemoria?.sucio) sinc.cambio();
      } catch (e) { mal(e.message); }
    }),
    SIN_SERVIDOR ? enlace("Crear una bóveda vacía", () => pantallaCrear()) : enlace("Volver", () => (usuario ? pantallaCrear(usuario) : inicio())));
}

async function entrar(datos, maestra) {
  await sinc.iniciar(datos);
  puerta.hidden = true; $("#puerta-caja").replaceChildren(); app.hidden = false;
  actividad = Date.now(); vigilar(); ir("buscar");
  if (datos.modo === "archivo") return;
  if (!dispositivo.get()) await preguntarDispositivo();
  else if (dispositivo.get() === "mio" && datos.sesion === "si") sinc.guardarCopia().catch(() => {});
  if (maestra.length < C.MIN_MAESTRA && sinc.boveda) {
    const r = await preguntar("Tu contraseña maestra es corta", `Tiene menos de ${C.MIN_MAESTRA} caracteres. Es lo único que protege tus datos si alguien consigue el archivo.`, [{ texto: "Después", valor: 0 }, { texto: "Cambiarla ahora", valor: 1, clase: "principal" }]);
    if (r) cambiarMaestra();
  }
}
async function preguntarDispositivo() {
  const r = await preguntar("¿Este dispositivo es solo tuyo?", "Si es tuyo, se guarda aquí una copia cifrada para abrir Truquini aunque Render esté caído. No la guardes en equipos compartidos ni del trabajo.",
    [{ texto: "No, es compartido", valor: "ajeno" }, { texto: "Sí, guardar copia", valor: "mio", clase: "principal" }]);
  await ponerDispositivo(r ?? "ajeno", !r);
}
async function ponerDispositivo(tipo, sinRecordar = false) {
  if (tipo === "mio") {
    dispositivo.set("mio");
    try { await sinc.guardarCopia(); navigator.storage?.persist?.(); aviso("Copia cifrada guardada en este dispositivo"); }
    catch { dispositivo.set("ajeno"); aviso("El navegador no permite guardar aquí (¿modo privado?)", "error"); }
  } else {
    if (!sinRecordar) dispositivo.set("ajeno");
    await almacen.quitar("copia").catch(() => {});
  }
}

// ---------- Sesión y bloqueo ----------
function iniciarSesionAqui() {
  const u = h("input", { value: sinc.usuario ?? "", autocomplete: "username", required: true }), c = campoClave({ autocomplete: "current-password", required: true, maxlength: "72" }), error = h("p", { class: "error", role: "alert" });
  const d = hoja("Inicia sesión para sincronizar", [h("p", { class: "tenue" }, "Tus cambios ya están guardados aquí. Al entrar se subirán."), paso([campo("Usuario", u), campo("Contraseña de acceso", c.caja)], "Entrar", "Entrando…", async () => {
    const r = await api("POST", "/api/auth/login", { username: u.value.trim(), password: c.input.value });
    if (!r.ok) { error.textContent = r.datos.error; return; }
    if (sinc.usuario && r.datos.username !== sinc.usuario) { error.textContent = `Esta bóveda es de ${sinc.usuario}.`; await api("POST", "/api/auth/logout"); return; }
    sinc.usuario = r.datos.username; sinc.sesion = "si"; d.close(); sinc.sincronizar();
  }), error], { ancho: "chica" });
}
function pedirClaveNueva(remoto) {
  if ($("dialog.clave-nueva")) return;
  const c = campoClave({ required: true, autocomplete: "off" }), error = h("p", { class: "error", role: "alert" });
  const d = hoja("La contraseña maestra cambió", [h("p", { class: "tenue" }, "La cambiaste en otro dispositivo. Escribe la nueva para unir los cambios de ambos."), paso([campo("Contraseña maestra nueva", c.caja)], "Unir", "Uniendo…", async () => {
    try { await sinc.conClaveNueva(remoto, c.input.value); d.close(); } catch (e) { error.textContent = e.message; }
  }), error], { ancho: "chica clave-nueva" });
}

async function bloquear(automatico = false) {
  if (cerrando || !sinc.boveda) return;
  cerrando = true; clearTimeout(reloj);
  // Se tapa la pantalla de inmediato; el guardado termina detrás.
  document.querySelectorAll("dialog").forEach((d) => { if (d.contains($("#aviso"))) document.body.append($("#aviso")); d.remove(); });
  app.hidden = true; contenido.replaceChildren(); vistas.olvidar(); mapa.olvidar();
  mostrarPuerta("Bloqueando…", "Guardando tus cambios cifrados.");
  try {
    const usuario = sinc.usuario, { bien, archivo } = await sinc.cerrar();
    if (archivo) return pantallaArchivo(null, archivo);
    if (dispositivo.get() !== "mio") await api("POST", "/api/auth/logout", undefined, 4000);
    await inicio(usuario);
    if (!bien) aviso("No cierres esta pestaña: hay cambios que solo están en memoria", "error");
    else if (automatico) aviso("Se bloqueó por 15 minutos sin uso");
  } finally { cerrando = false; }
}
let actividad = Date.now(), reloj;
function vigilar() {
  clearTimeout(reloj); if (!sinc.boveda) return;
  const falta = BLOQUEO_MS - (Date.now() - actividad);
  if (falta <= 0) return void bloquear(true);
  reloj = setTimeout(vigilar, Math.min(falta + 50, 60000));
}
for (const e of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(e, () => { actividad = Date.now(); }, { passive: true, capture: true });
let ultimaRevision = 0;
document.addEventListener("visibilitychange", () => {
  if (!sinc.boveda) return;
  if (document.visibilityState === "hidden") { sinc.asegurar().then(() => sinc.enviar()); return; }
  vigilar();
  if (sinc.boveda && sinc.sesion !== "no" && Date.now() - ultimaRevision > 60000) { ultimaRevision = Date.now(); sinc.sincronizar(); }
});
addEventListener("online", () => { if (sinc.boveda) sinc.sincronizar(); });
addEventListener("beforeunload", (e) => {
  const enRiesgo = hayRescate() || (sinc.boveda && (sinc.modo === "archivo" ? sinc.estado.tipo === "aviso" : sinc.sinSubir && dispositivo.get() !== "mio"));
  if (enRiesgo) e.preventDefault();
});

// ---------- Ajustes ----------
function vistaAjustes() {
  const v = sinc.boveda, local = sinc.modo === "archivo", mio = dispositivo.get() === "mio";
  const caja = (t, texto, ...x) => h("section", { class: "ajuste" }, h("h2", {}, t), texto && h("p", { class: "tenue" }, texto), h("div", { class: "botones" }, x));
  const b = (t, al, clase = "") => h("button", { type: "button", class: `btn ${clase}`, onclick: al }, t);
  let ultimo = null; try { ultimo = localStorage.getItem("truquini.respaldo"); } catch { /* sin permiso */ }
  return h("div", { class: "ajustes" }, h("h1", {}, "Ajustes"),
    !local && caja("Sincronización", `${sinc.estado.texto}. Usuario: ${sinc.usuario}.`, sinc.sesion === "no" ? b("Iniciar sesión", iniciarSesionAqui, "principal") : b("Sincronizar ahora", async () => { await sinc.sincronizar(); aviso(sinc.estado.texto); pintar(); })),
    caja("Respaldo", ultimo ? `Último respaldo desde este dispositivo: ${fecha(ultimo)}.` : "Aún no exportas un respaldo desde este dispositivo.", b("Exportar .vault", exportar, "principal"), b("Restaurar desde .vault", restaurarArchivo),
      !SIN_SERVIDOR && h("a", { class: "btn", href: "/truquini-sin-conexion.html", download: "truquini-sin-conexion.html" }, "Descargar Truquini sin conexión")),
    !local && caja("Historial", "Se guardan las 10 últimas versiones y una por día durante 30 días.", b("Ver versiones", verHistorial)),
    caja("Contraseña maestra", "Es la que cifra todo. Es distinta de la contraseña con la que inicias sesión.", b("Cambiarla", cambiarMaestra)),
    !local && caja("Este dispositivo", mio ? "Guarda una copia cifrada para abrir Truquini sin internet." : "No guarda copia. Sin servidor no podrás abrir la bóveda aquí.", mio
      ? b("Quitar la copia", async () => { if (await confirmar("¿Quitar la copia de este dispositivo?", "Sin ella, necesitarás que el servidor funcione para entrar desde aquí.", "Quitar")) { await ponerDispositivo("ajeno"); pintar(); } })
      : b("Es mío, guardar copia", async () => { await ponerDispositivo("mio"); pintar(); })),
    caja("Datos por guardado", v.settings.compress ? "La bóveda se comprime antes de cifrarse." : "Comprimir la bóveda reduce lo que se envía en cada guardado. Actívalo cuando ya confíes en esta versión: la versión anterior de Truquini no puede leer una bóveda comprimida.",
      b(v.settings.compress ? "Dejar de comprimir" : "Comprimir", () => { v.settings.compress = !v.settings.compress; M.tocar(v.settings); sinc.cambio(); pintar(); })),
    h("section", { class: "ajuste" }, h("h2", {}, "Tipos de servicio"), h("p", { class: "tenue" }, "Dan color a las cuentas en las listas, el árbol y el mapa."),
      h("div", { class: "tipos" }, v.categories.filter((c) => c.id !== "correo").map(filaTipo)), h("div", { class: "botones" }, b("+ Tipo", () => { M.agregar(v, "categories", { name: "Nuevo tipo", color: "#84a7ff" }); sinc.cambio(); pintar(); }))),
    !local && caja("Cerrar sesión", "Cierra la sesión del servidor y borra la copia de este dispositivo.", b("Cerrar sesión", cerrarSesion, "peligro")));
}
function filaTipo(c) {
  const v = sinc.boveda, n = v.accounts.filter((a) => a.category === c.id).length;
  return h("div", { class: "tipo" }, h("input", { type: "color", value: M.color(v, c.id), "aria-label": `Color de ${c.name}`, onchange: (e) => { c.color = e.target.value; M.tocar(c); sinc.cambio(); } }),
    h("input", { value: c.name, maxlength: "40", "aria-label": "Nombre del tipo", onchange: (e) => { const t = e.target.value.trim(); if (!t) { e.target.value = c.name; return; } c.name = t; M.tocar(c); sinc.cambio(); } }), h("span", { class: "tenue" }, `${n} ${n === 1 ? "cuenta" : "cuentas"}`),
    c.id !== "otro" && h("button", { type: "button", class: "icono", "aria-label": `Eliminar ${c.name}`, onclick: async () => { if (n && !(await confirmar(`¿Eliminar «${c.name}»?`, `Sus ${n} cuentas pasarán a «Otro».`, "Eliminar"))) return; M.borrarTipo(v, c.id); sinc.cambio(); pintar(); } }, "✕"));
}
async function exportar() {
  descargar(`${sinc.modo === "archivo" ? archivoAbierto.replace(/-\d{4}-\d\d-\d\d$/, "") : "truquini"}-${new Date().toLocaleDateString("sv")}.vault`, JSON.stringify(await C.cifrar(sinc.boveda, sinc.llave)));
  try { localStorage.setItem("truquini.respaldo", new Date().toISOString()); } catch { /* sin permiso */ }
  sinc.exportado(); aviso("Respaldo descargado"); pintar();
}
/** Cambia todo el contenido por una versión anterior (la actual queda en el historial). */
function reemplazar(datos) {
  M.normalizar(datos);
  for (const l of ["emails", "accounts", "projects", "links", "categories", "todos"]) datos[l].forEach(M.tocar);
  const v = sinc.boveda; for (const k of Object.keys(v)) delete v[k];
  Object.assign(v, datos); sinc.cambio(); pintar();
}
const resumen = (b) => `${b.emails?.length ?? 0} correos, ${b.accounts?.length ?? 0} cuentas y ${b.projects?.length ?? 0} proyectos`;
async function ofrecer(obj, cuando) {
  let datos;
  try { if (obj.salt !== sinc.llave.sal) throw 0; datos = await C.descifrarCon(sinc.llave.clave, obj); }
  catch { datos = await pedirClaveDe(obj); if (!datos) return; }
  if (await confirmar(`¿Volver a ${cuando}?`, `Contiene ${resumen(datos)}. Ahora tienes ${resumen(sinc.boveda)}. La versión actual ${sinc.modo === "archivo" ? "se perderá si no la exportaste" : "queda en el historial"}.`, "Restaurar", "principal")) { reemplazar(datos); aviso("Bóveda restaurada"); return true; }
}
function pedirClaveDe(obj) {
  return new Promise((ok) => {
    let r = null; const c = campoClave({ required: true, autocomplete: "off" }), error = h("p", { class: "error", role: "alert" });
    const d = hoja("Contraseña de esa copia", [h("p", { class: "tenue" }, "Se cifró con otra contraseña maestra."), paso([campo("Contraseña maestra", c.caja)], "Abrir", "Abriendo…", async () => { try { r = (await C.descifrar(obj, c.input.value)).boveda; d.close(); } catch (e) { error.textContent = e.message; } }), error], { ancho: "chica", alCerrar: () => ok(r) });
  });
}
function restaurarArchivo() {
  const f = h("input", { type: "file", accept: ".vault,.json,.csv,.txt", onchange: async () => { try { await ofrecer(C.leerArchivo(await f.files[0].text()), "este respaldo"); } catch (e) { aviso(e.message, "error"); } } });
  f.click();
}
async function verHistorial() {
  await sinc.asegurar(); await sinc.enviar();
  const r = await api("GET", "/api/vault/versions");
  if (!r.ok) return r.estado === 401 ? iniciarSesionAqui() : aviso(r.datos.error, "error");
  const l = r.datos.versions;
  const d = hoja("Historial", l.length ? [h("div", { class: "opciones" }, l.map((x) => h("button", { type: "button", class: "opcion", onclick: async () => {
    const y = await api("GET", `/api/vault/versions/${x.version}`); if (!y.ok) return aviso(y.datos.error, "error");
    if (await ofrecer(y.datos, `la versión del ${fecha(x.savedAt)}`)) d.close();
  } }, h("b", {}, fecha(x.savedAt)), h("span", {}, `Versión ${x.version}`)))),
  h("div", { class: "acciones" }, h("button", { type: "button", class: "btn peligro izq", onclick: () => borrarHistorial().then((x) => x && d.close()) }, "Borrar historial"))] : h("p", { class: "tenue" }, "Aparecerá la primera versión cuando guardes un cambio."), { ancho: "chica" });
}
async function borrarHistorial() {
  if (!(await confirmar("¿Borrar el historial?", "Ya no podrás volver a versiones anteriores. Tu bóveda actual no cambia.", "Borrar"))) return false;
  const r = await api("DELETE", "/api/vault/versions"); aviso(r.ok ? "Historial borrado" : r.datos.error, r.ok ? "" : "error"); return r.ok;
}
function cambiarMaestra() {
  const act = campoClave({ required: true, autocomplete: "off" }), k = claveDoble(), error = h("p", { class: "error", role: "alert" });
  const d = hoja("Cambiar contraseña maestra", [paso([campo("Contraseña maestra actual", act.caja), ...k.campos], "Cambiar", "Cambiando…", async () => {
    error.textContent = "";
    try {
      const prueba = await C.cifrar({ prueba: 1 }, sinc.llave);
      await C.descifrar(prueba, act.input.value).catch(() => { throw new Error("La contraseña actual no es correcta."); });
      const llave = await C.crearClave(k.leer());
      await sinc.cambiarLlave(llave); d.close(); aviso("Contraseña maestra cambiada");
      if (sinc.modo !== "archivo" && await preguntar("Exporta un respaldo nuevo", "Tus respaldos y versiones anteriores siguen abriendo con la contraseña vieja. Si la cambiaste porque alguien la vio, borra también el historial.",
        [{ texto: "Conservar historial", valor: null }, { texto: "Borrar historial", valor: 1, clase: "peligro" }])) borrarHistorial();
    } catch (e) { error.textContent = e.message; }
  }), error], { ancho: "chica" });
}
async function cerrarSesion() {
  await sinc.asegurar(true); await sinc.enviar();
  if (sinc.sinSubir) return aviso("Hay cambios sin subir. Sincroniza o exporta antes de cerrar sesión.", "error");
  if (!(await confirmar("¿Cerrar sesión?", "Se borrará la copia de este dispositivo. Tu bóveda sigue en el servidor.", "Cerrar sesión"))) return;
  await sinc.cerrar(); await almacen.vaciar().catch(() => {}); dispositivo.set(null);
  await api("POST", "/api/auth/logout", undefined, 8000);
  contenido.replaceChildren(); vistas.olvidar(); mapa.olvidar(); pantallaLogin();
}

// ---------- Arranque ----------
async function inicio(usuario) {
  if (SIN_SERVIDOR) return pantallaArchivo();
  const { pendiente, copia } = await enDispositivo();
  if (pendiente) return pantallaAbrir({ registro: pendiente, pendiente, usuario: pendiente.usuario ?? usuario });
  if (copia) return pantallaAbrir({ registro: copia, usuario: copia.usuario ?? usuario });
  pantallaLogin();
}
if (!SIN_SERVIDOR && "serviceWorker" in navigator) {
  const habia = !!navigator.serviceWorker.controller; let recargado = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (habia && !recargado) { recargado = true; location.reload(); } });
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((reg) => {
    const ofrecerVersion = () => {
      if (!reg.waiting || !habia) return;
      // Con la bóveda cerrada se actualiza sola; abierta, espera tu permiso.
      if (!sinc.boveda && !cerrando) return reg.waiting.postMessage("actualizar");
      const b = $("#version"); b.hidden = false;
      b.onclick = async () => { b.disabled = true; await bloquear(); reg.waiting?.postMessage("actualizar"); };
    };
    ofrecerVersion();
    reg.addEventListener("updatefound", () => { const n = reg.installing; n?.addEventListener("statechange", () => { if (n.state === "installed") ofrecerVersion(); }); });
  }).catch(() => {});
}
inicio();
