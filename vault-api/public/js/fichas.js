// Fichas de correo, cuenta y proyecto: ver, copiar y editar.
import * as M from "./modelo.js";
import { h, hoja, aviso, copiar, direccion, campo, campoClave, lista, confirmar } from "./interfaz.js";

let ctx; // { boveda(), cambio(), pintar(), verEnMapa(id) }
export const conectar = (c) => { ctx = c; };
const V = () => ctx.boveda();
const guardado = (texto) => { ctx.cambio(); ctx.pintar(); if (texto) aviso(texto); };

export const punto = (color) => h("i", { class: "punto", style: { background: color } });
const enlace = (texto, al, clase = "") => h("button", { type: "button", class: `enlace ${clase}`, onclick: al }, texto);
const seccion = (titulo, ...x) => h("section", { class: "bloque" }, h("h3", {}, titulo), x);
const vacio = (t) => h("p", { class: "tenue" }, t);

export function botonesCuenta(a, chico = true) {
  const u = direccion(a.url), k = `btn ${chico ? "chico" : ""}`;
  return [
    a.password && h("button", { type: "button", class: `${k} principal`, onclick: (e) => { e.stopPropagation(); copiar(a.password, "Contraseña copiada", true); } }, "Copiar clave"),
    (a.username ?? a.address) && h("button", { type: "button", class: k, onclick: (e) => { e.stopPropagation(); copiar(a.username ?? a.address, "Usuario copiado"); } }, "Copiar usuario"),
    u && h("a", { class: k, href: u, target: "_blank", rel: "noopener noreferrer", onclick: (e) => e.stopPropagation() }, "Abrir"),
  ];
}

function dato(nombre, valor, extra) {
  return h("div", { class: "dato" }, h("span", {}, nombre), h("strong", {}, valor || "—"), extra);
}
function datoClave(valor) {
  const s = h("strong", { class: "mono" }, valor ? "••••••••••" : "—");
  const b = valor && h("button", { type: "button", class: "btn chico", onclick: () => {
    const oculto = b.textContent === "Ver"; s.textContent = oculto ? valor : "••••••••••"; b.textContent = oculto ? "Ocultar" : "Ver"; } }, "Ver");
  return h("div", { class: "dato" }, h("span", {}, "Contraseña"), s, b);
}

export function abrirFicha(id) {
  const n = M.nodo(V(), id);
  if (!n) return;
  ({ correo: fichaCorreo, cuenta: fichaCuenta, proyecto: fichaProyecto })[n.tipo](n.dato);
}
/** Vuelve a dibujar una ficha abierta después de un cambio. */
function reabrir(d, id) { d.close(); abrirFicha(id); }

function pie(d, x, editar, nombre) {
  return h("div", { class: "acciones" },
    h("button", { type: "button", class: "btn peligro izq", onclick: async () => {
      if (!(await confirmar(`¿Eliminar ${nombre}?`, "También se quitan sus vínculos. Puedes recuperarlo desde Ajustes → Historial.", "Eliminar"))) return;
      M.borrar(V(), x.id); d().close(); guardado("Eliminado");
    } }, "Eliminar"),
    h("button", { type: "button", class: "btn", onclick: () => { d().close(); ctx.verEnMapa(x.id); } }, "Ver en el mapa"),
    h("button", { type: "button", class: "btn principal", onclick: () => { d().close(); editar(x); } }, "Editar"));
}

function pendientes(d, id) {
  const l = V().todos.filter((t) => t.linkedId === id);
  return seccion("Pendientes",
    l.map((t) => filaPendiente(t, () => reabrir(d(), id))),
    enlace("+ Agregar pendiente", () => { d().close(); editarPendiente(null, id, () => abrirFicha(id)); }));
}
export function filaPendiente(t, despues, conVinculo = false) {
  const n = t.linkedId && M.nodo(V(), t.linkedId);
  return h("div", { class: `pendiente ${t.resolved ? "hecho" : ""}` },
    h("input", { type: "checkbox", checked: !!t.resolved, "aria-label": `Marcar ${t.title}`, onchange: () => { t.resolved = !t.resolved; M.tocar(t); guardado(); despues?.(); } }),
    h("button", { type: "button", class: "pendiente-texto", onclick: () => editarPendiente(t, null, despues) }, h("b", {}, t.title),
      t.description && h("span", {}, t.description), conVinculo && n && h("span", { class: "tenue" }, n.nombre)));
}
export function editarPendiente(t, vinculo, despues) {
  const titulo = h("input", { value: t?.title ?? "", maxlength: "200" });
  const desc = h("textarea", {}, t?.description ?? "");
  const op = [["", "Sin vincular"], ...V().projects.map((p) => [p.id, `Proyecto: ${p.name}`]), ...V().emails.map((e) => [e.id, `Correo: ${e.address}`]),
    ...V().accounts.map((a) => [a.id, `Cuenta: ${etiqueta(a)}`])];
  const con = lista(op, t ? t.linkedId : vinculo);
  const d = hoja(t ? "Editar pendiente" : "Nuevo pendiente", formulario([campo("Título", titulo), campo("Detalle", desc), campo("Relacionado con", con)], () => {
    if (!titulo.value.trim()) return titulo.focus();
    const x = { title: titulo.value.trim(), description: desc.value.trim(), linkedId: con.value || null };
    if (t) M.tocar(Object.assign(t, x)); else M.agregar(V(), "todos", { ...x, resolved: false, createdAt: Date.now() });
    d.close(); guardado("Pendiente guardado");
  }, t && { texto: "Eliminar", al: () => { M.borrarPendiente(V(), t.id); d.close(); guardado("Pendiente eliminado"); } }), { ancho: "chica", alCerrar: despues });
}

const etiqueta = (a) => { const e = M.duenio(V(), a.id); return `${a.name} · ${e?.address ?? (a.username || "sin correo")}`; };

function formulario(campos, guardar, extra) {
  return h("form", { class: "formulario", onsubmit: (e) => { e.preventDefault(); guardar(); } }, campos,
    h("div", { class: "acciones" }, extra && h("button", { type: "button", class: "btn peligro izq", onclick: extra.al }, extra.texto),
      h("button", { type: "submit", class: "btn principal" }, "Guardar")));
}

// ---------- Correo ----------
function fichaCorreo(e) {
  const cuentas = M.cuentasDe(V(), e.id), pro = M.proyectosDeCorreo(V(), e.id), rel = M.relacionadas(V(), e.id);
  let d; const D = () => d;
  d = hoja(e.address, [
    h("div", { class: "botones" }, botonesCuenta(e, false)),
    h("div", { class: "datos" }, datoClave(e.password), e.notes && h("p", { class: "notas" }, e.notes)),
    seccion(`Si pierdes este correo, se afectan ${pro.length} ${pro.length === 1 ? "proyecto" : "proyectos"}`,
      pro.length ? h("div", { class: "fichitas" }, pro.map((p) => enlace(p.name, () => { d.close(); abrirFicha(p.id); }, "ficha"))) : vacio("Ningún proyecto usa sus cuentas.")),
    seccion(`Cuentas de este correo (${cuentas.length})`, cuentas.map((a) => filaCuenta(a, D)),
      enlace("+ Agregar cuenta a este correo", () => { d.close(); editarCuenta(null, { correo: e.id }); })),
    rel.length > 0 && relaciones(rel, D, e.id),
    pendientes(D, e.id),
    pie(D, e, editarCorreo, "este correo"),
  ], { sub: "Correo" });
}
function filaCuenta(a, d) {
  const p = M.proyectosDeCuenta(V(), a.id);
  return h("div", { class: "fila" }, h("button", { type: "button", class: "fila-texto", onclick: () => { d().close(); abrirFicha(a.id); } },
    h("b", {}, punto(M.color(V(), a)), a.name), h("span", {}, p.length ? p.map((x) => x.name).join(", ") : M.plano(a.username) === M.plano(M.duenio(V(), a.id)?.address) ? "" : a.username ?? "")), h("div", { class: "fila-botones" }, botonesCuenta(a)));
}
function relaciones(rel, d, id) {
  return seccion("Relacionado con", rel.map(({ link, otro }) => h("div", { class: "fila" },
    h("button", { type: "button", class: "fila-texto", onclick: () => { d().close(); abrirFicha(otro.dato.id); } }, h("b", {}, otro.nombre), h("span", {}, link.label || "vinculado")),
    h("button", { type: "button", class: "icono", "aria-label": `Quitar relación con ${otro.nombre}`, onclick: () => { M.quitarRelacion(V(), link.id); guardado(); reabrir(d(), id); } }, "✕"))));
}
export function editarCorreo(e) {
  const dir = h("input", { type: "email", value: e?.address ?? "", placeholder: "nombre@gmail.com", autocomplete: "off", required: true });
  const clave = campoClave({ value: e?.password ?? "" });
  const url = h("input", { value: e?.url ?? "", placeholder: "https://mail.google.com", autocomplete: "off" });
  const notas = h("textarea", { placeholder: "Teléfono de recuperación, verificación en dos pasos…" }, e?.notes ?? "");
  const d = hoja(e ? "Editar correo" : "Nuevo correo", formulario([campo("Correo", dir), campo("Contraseña", clave.caja), campo("Dirección de acceso", url), campo("Notas", notas)], () => {
    const address = dir.value.trim();
    if (V().emails.some((x) => x.id !== e?.id && M.plano(x.address) === M.plano(address))) return aviso("Ese correo ya está registrado", "error");
    const x = { address, password: clave.input.value, url: direccion(url.value), notes: notas.value.trim() };
    if (e) M.tocar(Object.assign(e, x)); else e = M.agregar(V(), "emails", x);
    d.close(); guardado("Correo guardado"); abrirFicha(e.id);
  }), { ancho: "chica" });
}

// ---------- Cuenta ----------
const NOTAS_CUPO = {
  render: "En el plan gratuito de Render, los 5 GB mensuales se reparten entre todos los proyectos de esta cuenta. Si uno los agota, se suspenden todos.",
  neon: "En el plan gratuito de Neon, cada proyecto tiene sus propios 5 GB mensuales.",
};
function fichaCuenta(a) {
  const e = M.duenio(V(), a.id), pro = M.proyectosDeCuenta(V(), a.id), rel = M.relacionadas(V(), a.id), cupo = NOTAS_CUPO[M.plano(M.servicioDe(a))];
  const otros = V().projects.filter((p) => !pro.includes(p));
  let d; const D = () => d;
  const elegir = lista([["", "Vincular a un proyecto…"], ...otros.map((p) => [p.id, p.name])], "", { "aria-label": "Vincular a un proyecto",
    onchange: (ev) => { const p = M.proyecto(V(), ev.target.value); if (p) { M.vincular(p, a); guardado("Vinculada"); reabrir(d, a.id); } } });
  const quien = lista([["", "Relacionar con otra cuenta o correo…"], ...V().accounts.filter((x) => x !== a).map((x) => [x.id, etiqueta(x)]), ...V().emails.filter((x) => x !== e).map((x) => [x.id, x.address])], "", { "aria-label": "Relacionar con",
    onchange: (ev) => { if (ev.target.value) { M.relacionar(V(), a.id, ev.target.value); guardado("Relacionadas"); reabrir(d, a.id); } } });
  d = hoja(a.name, [
    h("div", { class: "botones" }, botonesCuenta(a, false)),
    h("div", { class: "datos" },
      h("div", { class: "dato" }, h("span", {}, "Correo dueño"), e ? enlace(e.address, () => { d.close(); abrirFicha(e.id); }) : h("strong", { class: "alerta" }, "Sin asignar")),
      dato("Usuario", a.username), datoClave(a.password), a.url && dato("Dirección", a.url), a.notes && h("p", { class: "notas" }, a.notes)),
    seccion(`Proyectos que dependen de esta cuenta (${pro.length})`, cupo && h("p", { class: "nota" }, cupo),
      pro.length > 0 && h("div", { class: "fichitas" }, pro.map((p) => enlace(p.name, () => { d.close(); abrirFicha(p.id); }, "ficha"))), otros.length > 0 && elegir,
      !V().projects.length && vacio("Aún no hay proyectos registrados.")),
    rel.length > 0 && relaciones(rel, D, a.id), quien,
    pendientes(D, a.id),
    pie(D, a, editarCuenta, "esta cuenta"),
  ], { sub: V().categories.find((c) => c.id === a.category)?.name ?? "Cuenta" });
}
export function editarCuenta(a, { correo: correoId, servicio, alGuardar } = {}) {
  const servicios = [...new Set([...M.PLANTILLA_WEB, "Facebook", "Instagram", "TikTok", ...V().accounts.map(M.servicioDe)])].sort(M.porNombre);
  const nombre = h("input", { value: a?.name ?? servicio ?? "", list: "servicios", placeholder: "Render, Neon, Facebook…", required: true, autocomplete: "off" });
  const correos = [...V().emails].sort((x, y) => M.porNombre(x.address, y.address));
  const due = lista([["", "Sin asignar"], ...correos.map((e) => [e.id, e.address])], a ? M.duenio(V(), a.id)?.id : correoId);
  const usuario = h("input", { value: a?.username ?? "", placeholder: "Si es distinto del correo", autocomplete: "off" });
  const clave = campoClave({ value: a?.password ?? "" });
  const url = h("input", { value: a?.url ?? "", placeholder: "https://dashboard.render.com", autocomplete: "off" });
  const tipos = V().categories.filter((c) => c.id !== "correo");
  const tipo = lista(tipos.map((c) => [c.id, c.name]), a?.category ?? "otro");
  // Al escribir un servicio conocido, propone el tipo que ya usas para él.
  if (!a) {
    const proponer = () => { const t = tipoDe(nombre.value); if (t) tipo.value = t; };
    nombre.addEventListener("change", proponer); proponer();
  }
  const notas = h("textarea", { placeholder: "Códigos de recuperación, detalles…" }, a?.notes ?? "");
  const d = hoja(a ? "Editar cuenta" : "Nueva cuenta", formulario([h("datalist", { id: "servicios" }, servicios.map((s) => h("option", { value: s }))),
    campo("Servicio", nombre), campo("Correo dueño", due, !correos.length && "Primero registra un correo para poder elegirlo."), campo("Usuario", usuario), campo("Contraseña", clave.caja), campo("Dirección de acceso", url), campo("Tipo", tipo), campo("Notas", notas)], () => {
    const name = nombre.value.trim(); if (!name) return nombre.focus();
    const x = { name, username: usuario.value.trim(), password: clave.input.value, url: direccion(url.value), category: tipo.value, notes: notas.value.trim() };
    const igual = !a && V().accounts.find((o) => M.plano(o.name) === M.plano(name) && M.plano(o.username) === M.plano(x.username) && due.value && M.duenio(V(), o.id)?.id === due.value);
    if (igual) return aviso("Ese correo ya tiene esta misma cuenta", "error");
    const nueva = !a;
    if (a) M.tocar(Object.assign(a, x)); else a = M.agregar(V(), "accounts", x);
    M.asignarDuenio(V(), a.id, due.value || null);
    if (nueva) alGuardar?.(a);
    d.close(); guardado("Cuenta guardada"); if (!alGuardar) abrirFicha(a.id);
  }), { ancho: "chica" });
}
function tipoDe(nombre) {
  const s = M.plano(M.servicioDe({ name: nombre })); if (!s) return null;
  const previa = V().accounts.find((x) => M.plano(M.servicioDe(x)) === s); if (previa) return previa.category;
  const t = { render: "hosting", vercel: "hosting", netlify: "hosting", railway: "hosting", cloudinary: "hosting", neon: "base de datos", supabase: "base de datos",
    facebook: "social", instagram: "social", tiktok: "social", youtube: "social", telegram: "mensajería", whatsapp: "mensajería", openai: "ia", claude: "ia", deepseek: "ia", gemini: "ia", manus: "ia", uptimerobot: "monitoreo" }[s];
  return V().categories.some((c) => c.id === t) ? t : null;
}

// ---------- Proyecto ----------
const ESTADOS = [["activo", "Activo"], ["pausado", "Pausado"], ["terminado", "Terminado"]];
export function filaUso(p, u, cerrar) {
  const a = M.cuenta(V(), u.accountId), e = a && M.duenio(V(), a.id);
  return h("div", { class: `uso ${a ? "" : "falta"}` },
    h("div", { class: "uso-servicio" }, punto(a ? M.color(V(), a) : "transparent"), u.service),
    a ? h("button", { type: "button", class: "uso-correo", onclick: () => { cerrar?.(); abrirFicha(a.id); } }, e?.address ?? (a.username ? `${a.username} (sin correo)` : "Sin correo asignado"), u.note && h("small", {}, u.note))
      : h("button", { type: "button", class: "uso-correo", onclick: () => { cerrar?.(); elegirCuenta(p, u); } }, "Elegir cuenta"),
    a && h("div", { class: "uso-botones" }, botonesCuenta(a).slice(0, 1), botonesCuenta(a).slice(2)));
}
function fichaProyecto(p) {
  const sug = M.sugerencias(V(), p), repo = direccion(p.repo), web = direccion(p.url);
  let d; const D = () => d;
  d = hoja(p.name, [
    (repo || web) && h("div", { class: "botones" },
      web && h("a", { class: "btn", href: web, target: "_blank", rel: "noopener noreferrer" }, "Abrir web"),
      repo && h("a", { class: "btn", href: repo, target: "_blank", rel: "noopener noreferrer" }, "Abrir repositorio")),
    seccion("Dónde vive y con qué correo entras", h("div", { class: "usos" }, p.uses.map((u) => filaUso(p, u, () => d.close()))),
      enlace("+ Agregar servicio", () => { d.close(); agregarServicio(p); })),
    sug.length > 0 && seccion("Estas cuentas mencionan el proyecto", sug.map((a) => h("div", { class: "fila" }, h("div", { class: "fila-texto" }, h("b", {}, a.name), h("span", {}, M.duenio(V(), a.id)?.address ?? a.username)),
      h("button", { type: "button", class: "btn chico", onclick: () => { M.vincular(p, a); guardado("Vinculada"); reabrir(d, p.id); } }, "Vincular")))),
    p.notes && h("p", { class: "notas" }, p.notes),
    pendientes(D, p.id),
    pie(D, p, editarProyecto, "este proyecto"),
  ], { sub: `Proyecto ${(ESTADOS.find((x) => x[0] === p.status) ?? ESTADOS[0])[1].toLowerCase()}` });
}
function elegirCuenta(p, u) {
  const propias = M.cuentasDeServicio(V(), u.service), otras = V().accounts.filter((a) => !propias.includes(a)).sort((a, b) => M.porNombre(etiqueta(a), etiqueta(b)));
  const nota = h("input", { value: u.note ?? "", placeholder: "Nombre del servicio o de la base, si ayuda" });
  let d, listo = false;
  const poner = (a) => { u.accountId = a.id; u.note = nota.value.trim(); M.tocar(p); };
  const fila = (a) => { const n = M.proyectosDeCuenta(V(), a.id).filter((x) => x !== p).length;
    return h("button", { type: "button", class: "opcion", onclick: () => { poner(a); guardado("Cuenta asignada"); d.close(); } },
      h("b", {}, M.duenio(V(), a.id)?.address ?? (a.username || "Sin correo")), h("span", {}, `${a.name}${n ? ` · ya la usan ${n} ${n === 1 ? "proyecto" : "proyectos"}` : ""}`)); };
  d = hoja(`¿Qué cuenta de ${u.service} usa ${p.name}?`, [
    propias.length ? h("div", { class: "opciones" }, propias.map(fila)) : vacio(`Aún no tienes cuentas de ${u.service} registradas.`),
    campo("Nota (opcional)", nota),
    h("button", { type: "button", class: "btn", onclick: () => { listo = true; d.close(); editarCuenta(null, { servicio: u.service, alGuardar: (a) => { poner(a); setTimeout(() => abrirFicha(p.id)); } }); } }, `+ Registrar otra cuenta de ${u.service}`),
    otras.length > 0 && h("details", {}, h("summary", {}, "Usar una cuenta de otro servicio"), h("div", { class: "opciones" }, otras.map(fila))),
    h("div", { class: "acciones" }, h("button", { type: "button", class: "btn peligro izq", onclick: () => { p.uses = p.uses.filter((x) => x !== u); M.tocar(p); guardado(`${u.service} quitado del proyecto`); d.close(); } }, `Este proyecto no usa ${u.service}`)),
  ], { ancho: "chica", alCerrar: () => { if (!listo) abrirFicha(p.id); } });
}
function agregarServicio(p) {
  const nombres = [...new Set([...M.PLANTILLA_WEB, "Dominio", ...V().accounts.map(M.servicioDe)])].sort(M.porNombre);
  const i = h("input", { list: "servicios2", placeholder: "Render, Dominio, Firebase…", required: true, autocomplete: "off" });
  let u = null;
  const d = hoja("Agregar servicio", formulario([h("datalist", { id: "servicios2" }, nombres.map((s) => h("option", { value: s }))), campo("Servicio", i)], () => {
    u = { id: M.uid(), service: i.value.trim(), accountId: null, note: "" }; p.uses.push(u); M.tocar(p); guardado(); d.close();
  }), { ancho: "chica", alCerrar: () => (u ? elegirCuenta(p, u) : abrirFicha(p.id)) });
}
export function editarProyecto(p) {
  const nombre = h("input", { value: p?.name ?? "", required: true, placeholder: "Truquini", autocomplete: "off" });
  const repo = h("input", { value: p?.repo ?? "", placeholder: "https://github.com/…", autocomplete: "off" });
  const url = h("input", { value: p?.url ?? "", placeholder: "https://….onrender.com", autocomplete: "off" });
  const estado = lista(ESTADOS, p?.status ?? "activo");
  const notas = h("textarea", {}, p?.notes ?? "");
  const usos = !p && h("fieldset", { class: "casillas" }, h("legend", {}, "¿Qué servicios usa?"), M.PLANTILLA_WEB.map((s) => h("label", {}, h("input", { type: "checkbox", checked: true, value: s }), s)));
  const d = hoja(p ? "Editar proyecto" : "Nuevo proyecto", formulario([campo("Nombre", nombre), usos, campo("Repositorio", repo), campo("Dirección web", url), campo("Estado", estado), campo("Notas", notas)], () => {
    const name = nombre.value.trim(); if (!name) return nombre.focus();
    if (V().projects.some((x) => x !== p && M.plano(x.name) === M.plano(name))) return aviso("Ya existe un proyecto con ese nombre", "error");
    if (!p) { p = M.crearProyecto(V(), name, [...usos.querySelectorAll("input:checked")].map((c) => c.value)); for (const a of M.sugerencias(V(), p)) M.vincular(p, a); }
    M.tocar(Object.assign(p, { name, repo: direccion(repo.value), url: direccion(url.value), status: estado.value, notes: notas.value.trim() }));
    d.close(); guardado("Proyecto guardado"); abrirFicha(p.id);
  }), { ancho: "chica" });
}
export function pegarProyectos() {
  const t = h("textarea", { class: "alto", placeholder: "Truquini\nRadarVecinal\nBaja.pe" });
  const d = hoja("Carga rápida de proyectos", formulario([campo("Un proyecto por línea", t, "Se crea cada uno con GitHub, Render, Neon y Cloudinary. Si una cuenta ya menciona el proyecto en su nombre o notas, se vincula sola.")], () => {
    const n = M.cargaRapida(V(), t.value); if (!n.length) return aviso("No hay nombres nuevos en la lista", "error");
    d.close(); guardado(`${n.length} ${n.length === 1 ? "proyecto creado" : "proyectos creados"}`);
  }), { ancho: "chica" });
}
export function menuAgregar() {
  const op = (t, s, f) => h("button", { type: "button", class: "opcion", onclick: () => { d.close(); f(); } }, h("b", {}, t), h("span", {}, s));
  const d = hoja("¿Qué quieres agregar?", h("div", { class: "opciones" },
    op("Cuenta", "Render, Neon, Facebook, TikTok…", () => editarCuenta()), op("Correo", "Uno de tus correos principales", () => editarCorreo()),
    op("Proyecto", "Con sus servicios y correos", () => editarProyecto()), op("Varios proyectos", "Pegar una lista", pegarProyectos), op("Pendiente", "Algo por hacer", () => editarPendiente())), { ancho: "chica" });
}
