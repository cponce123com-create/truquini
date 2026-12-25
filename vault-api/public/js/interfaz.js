// Piezas de pantalla. Todo se crea como texto (nunca HTML armado a mano),
// así un dato guardado no puede ejecutar nada.
export function h(etiqueta, props = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && typeof v !== "string") el[k] = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...hijos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

let relojAviso;
export function aviso(texto, tipo = "") {
  const el = $("#aviso");
  // Un diálogo abierto tapa la página: el aviso se muestra dentro del último.
  ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append(el);
  el.textContent = texto; el.dataset.tipo = tipo; el.classList.add("ver");
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => el.classList.remove("ver"), tipo === "error" ? 6000 : 2600);
}

let relojCopia;
export async function copiar(texto, que = "Copiado", secreto = false) {
  if (!texto) return aviso("No hay nada anotado para copiar");
  try { await navigator.clipboard.writeText(texto); }
  catch {
    const t = h("textarea", { class: "fuera" }); t.value = texto;
    ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append(t);
    t.select(); const ok = document.execCommand("copy"); t.remove();
    if (!ok) return aviso("El navegador no permitió copiar", "error");
  }
  aviso(que);
  clearTimeout(relojCopia);
  // Por seguridad se intenta vaciar el portapapeles; el navegador puede negarse.
  if (secreto) relojCopia = setTimeout(() => navigator.clipboard?.writeText("").catch(() => {}), 30000);
}

/** Solo http(s): una dirección guardada no puede ser "javascript:". */
export function direccion(u) {
  const t = String(u ?? "").trim();
  if (!t) return "";
  try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d/.test(t) ? t : `https://${t}`); return /^https?:$/.test(x.protocol) ? x.href : ""; }
  catch { return ""; }
}

/** Panel sobre la página. Devuelve el <dialog>; se cierra con Esc, ✕ o tocando afuera. */
export function hoja(titulo, contenido, { sub, ancho = "", alCerrar } = {}) {
  const d = h("dialog", { class: `hoja ${ancho}`, "aria-label": titulo },
    h("header", { class: "hoja-cab" },
      h("div", {}, h("h2", {}, titulo), sub && h("p", { class: "tenue" }, sub)),
      h("button", { type: "button", class: "icono", "aria-label": "Cerrar", onclick: () => d.close() }, "✕")),
    h("div", { class: "hoja-cuerpo" }, contenido));
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => {
    if (d.contains($("#aviso"))) ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append($("#aviso"));
    d.remove(); alCerrar?.();
  });
  document.body.append(d);
  d.showModal();
  return d;
}

export function preguntar(titulo, texto, opciones) {
  return new Promise((ok) => {
    let r = null;
    const d = hoja(titulo, [
      h("p", { class: "parrafo" }, texto),
      h("div", { class: "acciones" }, opciones.map((o) =>
        h("button", { type: "button", class: `btn ${o.clase ?? ""}`, onclick: () => { r = o.valor; d.close(); } }, o.texto))),
    ], { ancho: "chica", alCerrar: () => ok(r) });
  });
}
export const confirmar = (titulo, texto, si = "Continuar", clase = "peligro") =>
  preguntar(titulo, texto, [{ texto: "Cancelar", valor: false }, { texto: si, valor: true, clase }]).then(Boolean);

export function campo(etiqueta, control, ayuda) {
  return h("label", { class: "campo" }, h("span", {}, etiqueta), control, ayuda && h("small", {}, ayuda));
}
export function campoClave(props = {}) {
  const i = h("input", { type: "password", autocomplete: "off", spellcheck: "false", ...props });
  const b = h("button", { type: "button", class: "ver-clave", "aria-label": "Mostrar u ocultar contraseña",
    onclick: () => { i.type = i.type === "password" ? "text" : "password"; b.textContent = i.type === "password" ? "Ver" : "Ocultar"; } }, "Ver");
  const caja = h("div", { class: "clave" }, i, b);
  return { caja, input: i };
}
export function lista(opciones, valor, props = {}) {
  const s = h("select", props, opciones.map(([v, t]) => h("option", { value: v }, t)));
  s.value = valor ?? ""; return s;
}
export function descargar(nombre, contenido, tipo = "application/json") {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = h("a", { href: url, download: nombre }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const fecha = (d) => {
  const x = typeof d === "string" && !/Z|[+-]\d\d:?\d\d$/.test(d) ? new Date(d.replace(" ", "T") + "Z") : new Date(d);
  return x.toLocaleString("es-PE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
