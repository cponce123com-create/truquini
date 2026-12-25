// Las pantallas: Buscar, Proyectos, Correos (árbol) y las tarjetas que comparten.
import * as M from "./modelo.js";
import { h, copiar } from "./interfaz.js";
import { abrirFicha, botonesCuenta, editarCorreo, editarProyecto, filaPendiente, filaUso, menuAgregar, pegarProyectos, punto } from "./fichas.js";

let ctx;
export const conectar = (c) => { ctx = c; };
const V = () => ctx.boveda();
const TANDA = 40;

function tarjetaProyecto(p) {
  return h("article", { class: "tarjeta proyecto" },
    h("button", { type: "button", class: "tarjeta-cab", onclick: () => abrirFicha(p.id) }, h("b", {}, p.name), p.status !== "activo" && h("span", { class: "sello" }, p.status)),
    h("div", { class: "usos" }, p.uses.map((u) => filaUso(p, u))));
}
function tarjetaCuenta(a) {
  const e = M.duenio(V(), a.id), pro = M.proyectosDeCuenta(V(), a.id);
  return h("article", { class: "tarjeta cuenta" },
    h("button", { type: "button", class: "fila-texto", onclick: () => abrirFicha(a.id) },
      h("b", {}, punto(M.color(V(), a)), a.name), h("span", { class: e ? "" : "alerta" }, e?.address ?? "Sin correo asignado"),
      (pro.length > 0 || (a.username && M.plano(a.username) !== M.plano(e?.address))) && h("small", {}, [a.username && M.plano(a.username) !== M.plano(e?.address) && a.username, pro.length && `Proyectos: ${pro.map((p) => p.name).join(", ")}`].filter(Boolean).join(" · "))),
    h("div", { class: "fila-botones" }, botonesCuenta(a)));
}
function tarjetaCorreo(e) {
  const n = M.cuentasDe(V(), e.id).length;
  return h("article", { class: "tarjeta cuenta" },
    h("button", { type: "button", class: "fila-texto", onclick: () => abrirFicha(e.id) }, h("b", {}, punto(M.color(V(), "correo")), e.address), h("span", {}, `${n} ${n === 1 ? "cuenta" : "cuentas"}`)),
    h("div", { class: "fila-botones" }, e.password && h("button", { type: "button", class: "btn chico principal", onclick: () => copiar(e.password, "Contraseña copiada", true) }, "Copiar clave")));
}
/** Muestra de a poco las listas largas, para que el celular no se trabe. */
function porTandas(items, dibujar) {
  const caja = h("div", { class: "lista" }); let i = 0;
  const mas = h("button", { type: "button", class: "btn ancho", onclick: () => seguir() });
  function seguir() {
    mas.remove(); caja.append(...items.slice(i, i + TANDA).map(dibujar)); i += TANDA;
    if (i < items.length) { mas.textContent = `Ver más (${items.length - i})`; caja.append(mas); }
  }
  seguir(); return caja;
}
const grupo = (titulo, n, ...x) => h("section", { class: "grupo" }, h("h2", {}, titulo, h("span", { class: "cuenta-n" }, n)), x);

// ---------- Buscar ----------
const filtro = { q: "", tipo: "" };
export function vistaBuscar() {
  const resultados = h("div", { "aria-live": "polite" });
  const q = h("input", { type: "search", class: "buscador", value: filtro.q, placeholder: "Proyecto, servicio, correo o red social", "aria-label": "Buscar", autocomplete: "off", enterkeyhint: "search" });
  let t; q.addEventListener("input", () => { filtro.q = q.value; clearTimeout(t); t = setTimeout(pintar, 90); });
  function pintar() {
    if (!ctx.boveda()) return;
    resultados.replaceChildren(...(filtro.q.trim() ? encontrados() : inicio(pintar)));
  }
  pintar();
  return h("div", {}, h("h1", { class: "solo-lector" }, "Buscar"), q, resultados);
}
function encontrados() {
  const r = M.buscar(V(), filtro.q), total = r.proyectos.length + r.cuentas.length + r.correos.length;
  if (!total) return [h("div", { class: "vacio" }, h("p", {}, `Nada coincide con «${filtro.q.trim()}».`), h("button", { type: "button", class: "btn", onclick: menuAgregar }, "Agregar"))];
  return [
    r.proyectos.length > 0 && grupo("Proyectos", r.proyectos.length, porTandas(r.proyectos, tarjetaProyecto)),
    r.cuentas.length > 0 && grupo("Cuentas", r.cuentas.length, porTandas(r.cuentas, tarjetaCuenta)),
    r.correos.length > 0 && grupo("Correos", r.correos.length, porTandas(r.correos, tarjetaCorreo)),
  ].filter(Boolean);
}
function inicio(repintar) {
  const v = V();
  if (!v.emails.length && !v.accounts.length && !v.projects.length) {
    return [h("div", { class: "vacio" }, h("h2", {}, "Empieza por tus correos"), h("p", {}, "Registra un correo, luego las cuentas que abriste con él y al final los proyectos que las usan."),
      h("button", { type: "button", class: "btn principal", onclick: () => editarCorreo() }, "Agregar mi primer correo"))];
  }
  const rev = M.revisar(v), pen = v.todos.filter((t) => !t.resolved);
  const servicios = new Map();
  for (const a of v.accounts) { const s = M.servicioDe(a), k = M.plano(s); servicios.set(k, { s, n: (servicios.get(k)?.n ?? 0) + 1 }); }
  const orden = [...servicios.entries()].sort((a, b) => b[1].n - a[1].n || M.porNombre(a[1].s, b[1].s));
  if (filtro.tipo && filtro.tipo !== "@" && !servicios.has(filtro.tipo)) filtro.tipo = "";
  const ficha = (k, t, n) => h("button", { type: "button", class: "ficha", "aria-pressed": String(filtro.tipo === k), onclick: () => { filtro.tipo = k; repintar(); } }, t, h("i", {}, n));
  const cuentas = v.accounts.filter((a) => !filtro.tipo || M.plano(M.servicioDe(a)) === filtro.tipo)
    .sort((a, b) => M.porNombre(a.name, b.name) || M.porNombre(M.duenio(v, a.id)?.address ?? "", M.duenio(v, b.id)?.address ?? ""));
  return [
    rev.length > 0 && h("details", { class: "aviso-caja" }, h("summary", {}, `Por revisar (${rev.length})`), revision(rev)),
    pen.length > 0 && h("details", { class: "aviso-caja" }, h("summary", {}, `Pendientes (${pen.length})`), pen.map((t) => filaPendiente(t, null, true))),
    h("div", { class: "fichitas filtros", role: "group", "aria-label": "Filtrar por servicio" }, ficha("", "Todas", v.accounts.length), ficha("@", "Correos", v.emails.length), orden.map(([k, x]) => ficha(k, x.s, x.n))),
    filtro.tipo === "@" ? porTandas([...v.emails].sort((a, b) => M.porNombre(a.address, b.address)), tarjetaCorreo) : porTandas(cuentas, tarjetaCuenta),
  ].filter(Boolean);
}
const GRUPOS = { "sin-correo": "Cuentas sin correo dueño", proyecto: "Proyectos incompletos", repetida: "Contraseñas repetidas", duplicada: "Registros duplicados" };
function revision(rev) {
  return Object.entries(GRUPOS).map(([tipo, titulo]) => {
    const l = rev.filter((r) => r.tipo === tipo);
    return l.length > 0 && h("div", { class: "revision" }, h("h3", {}, `${titulo} (${l.length})`), porTandas(l, (r) => h("div", { class: "fila" },
      h("button", { type: "button", class: "fila-texto", onclick: () => abrirFicha(r.id) }, h("b", {}, r.titulo), h("span", {}, r.texto)),
      r.candidatos?.length > 0 && h("div", { class: "fila-botones" }, r.candidatos.slice(0, 3).map((e) =>
        h("button", { type: "button", class: "btn chico", title: `Asignar ${e.address} como dueño`, onclick: () => { M.asignarDuenio(V(), r.id, e.id); ctx.cambio(); ctx.pintar(); } }, `Es ${e.address}`))))));
  });
}

// ---------- Proyectos ----------
export function vistaProyectos() {
  const v = V(), peso = { activo: 0, pausado: 1, terminado: 2 };
  const l = [...v.projects].sort((a, b) => (peso[a.status] ?? 0) - (peso[b.status] ?? 0) || M.porNombre(a.name, b.name));
  return h("div", {}, h("div", { class: "titulo" }, h("h1", {}, "Proyectos"), h("div", { class: "botones" },
    h("button", { type: "button", class: "btn", onclick: pegarProyectos }, "Pegar lista"), h("button", { type: "button", class: "btn principal", onclick: () => editarProyecto() }, "+ Proyecto"))),
  l.length ? h("div", { class: "rejilla" }, l.map(tarjetaProyecto))
    : h("div", { class: "vacio" }, h("h2", {}, "Aún no hay proyectos"), h("p", {}, "Pega la lista de tus proyectos y luego elige qué cuenta de GitHub, Render, Neon y Cloudinary usa cada uno."),
      h("button", { type: "button", class: "btn principal", onclick: pegarProyectos }, "Pegar mi lista de proyectos")));
}

// ---------- Árbol ----------
const abiertos = new Set(); let modoArbol = "correo";
export function olvidar() { abiertos.clear(); modoArbol = "correo"; filtro.q = ""; filtro.tipo = ""; }
export function vistaArbol() {
  const raiz = M.arbol(V(), modoArbol);
  const modo = (id, t) => h("button", { type: "button", "aria-pressed": String(modoArbol === id), onclick: () => { modoArbol = id; ctx.pintar(); } }, t);
  const claves = []; const reunir = (n, ruta) => { const k = `${ruta}/${n.clave}`; if (n.hijos.length) claves.push(k); n.hijos.forEach((x) => reunir(x, k)); };
  raiz.forEach((n) => reunir(n, modoArbol));
  const todo = claves.some((k) => !abiertos.has(k));
  return h("div", {}, h("div", { class: "titulo" }, h("h1", {}, "Árbol"),
    claves.length > 0 && h("button", { type: "button", class: "btn", onclick: () => { claves.forEach((k) => (todo ? abiertos.add(k) : abiertos.delete(k))); ctx.pintar(); } }, todo ? "Abrir todo" : "Cerrar todo")),
  h("div", { class: "segmento", role: "group", "aria-label": "Ordenar el árbol por" }, modo("correo", "Por correo"), modo("servicio", "Por servicio"), modo("proyecto", "Por proyecto")),
  raiz.length ? h("ul", { class: "arbol" }, raiz.map((n) => rama(n, modoArbol))) : h("div", { class: "vacio" }, h("p", {}, "Todavía no hay nada que mostrar aquí.")));
}
function colorNodo(n) {
  if (n.tipo === "correo") return M.color(V(), "correo");
  if (n.tipo === "proyecto") return "var(--proyecto)";
  if (n.tipo === "cuenta") return M.color(V(), M.cuenta(V(), n.id));
  if (n.tipo === "servicio") { const a = M.cuentasDeServicio(V(), n.nombre)[0]; return a ? M.color(V(), a) : "var(--tenue)"; }
  return "var(--tenue)";
}
function rama(n, ruta) {
  const k = `${ruta}/${n.clave}`, li = h("li", {}), sub = h("ul", {});
  const conHijos = n.hijos.length > 0;
  const llenar = () => { const a = abiertos.has(k); sub.replaceChildren(...(a ? n.hijos.map((x) => rama(x, k)) : [])); sub.hidden = !a; if (conHijos) { boton.setAttribute("aria-expanded", String(a)); boton.textContent = a ? "−" : "+"; } };
  const alternar = () => { abiertos.has(k) ? abiertos.delete(k) : abiertos.add(k); llenar(); };
  const boton = h("button", { type: "button", class: "plegar", "aria-label": `Desplegar ${n.nombre}`, onclick: alternar });
  const a = n.tipo === "cuenta" && M.cuenta(V(), n.id);
  li.append(h("div", { class: "rama" }, conHijos ? boton : h("span", { class: "plegar" }),
    h("button", { type: "button", class: `rama-texto ${n.tipo}`, onclick: () => (n.id ? abrirFicha(n.id) : conHijos && alternar()) }, punto(colorNodo(n)), h("span", {}, h("b", {}, n.nombre), n.sub && h("small", {}, n.sub))),
    conHijos && h("span", { class: "cuenta-n" }, n.hijos.length),
    a?.password && h("button", { type: "button", class: "btn chico", onclick: () => copiar(a.password, "Contraseña copiada", true) }, "Copiar clave")), sub);
  llenar(); return li;
}
