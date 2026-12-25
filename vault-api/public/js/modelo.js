// Datos de la bóveda, sin pantalla ni red: por eso se puede probar solo.
//
// Regla central: un PROYECTO usa CUENTAS y cada cuenta pertenece a un solo CORREO.
//   emails[]   { id, address, password, url, notes, m }
//   accounts[] { id, name, username, password, url, category, notes, m }
//   projects[] { id, name, repo, url, status, notes, uses:[{ id, service, accountId, note }], m }
//   links[]    { id, from, to, type:"owner"|"cross", label, m }   owner = correo → cuenta
//   todos[]    { id, title, description, linkedId, resolved, createdAt, m }
//   deleted    { id: momento }  para no revivir lo borrado al combinar dispositivos
// "m" es el momento del último cambio.

export const ESQUEMA = 2;
const LISTAS = ["emails", "accounts", "projects", "links", "categories", "todos"];
const MESES_6 = 180 * 24 * 3600 * 1000;

export const TIPOS = [
  { id: "correo", name: "Correo", color: "#5b8cff" },
  { id: "hosting", name: "Hosting", color: "#3ecf8e" },
  { id: "base de datos", name: "Base de datos", color: "#9b6bff" },
  { id: "social", name: "Social", color: "#e2a23a" },
  { id: "mensajería", name: "Mensajería", color: "#3ab0e2" },
  { id: "ia", name: "IA", color: "#e25c9e" },
  { id: "banco", name: "Banco", color: "#e25c5c" },
  { id: "monitoreo", name: "Monitoreo", color: "#5cc9c0" },
  { id: "otro", name: "Otro", color: "#9aa1b4" },
];
export const PLANTILLA_WEB = ["GitHub", "Render", "Neon", "Cloudinary"];

const CONOCIDOS = ["GitHub", "Render", "Neon", "Cloudinary", "Supabase", "Vercel", "Netlify", "Railway", "Cloudflare",
  "Firebase", "Facebook", "Instagram", "TikTok", "YouTube", "Telegram", "WhatsApp", "Discord", "LinkedIn", "Google Cloud",
  "OpenAI", "ChatGPT", "Claude", "DeepSeek", "Gemini", "Manus", "Groq", "Resend", "UptimeRobot", "Expo", "Canva"];

export const uid = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export const plano = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const palabras = (s) => plano(s).split(/[^a-z0-9]+/).filter(Boolean);
export const porNombre = (a, b) => String(a).localeCompare(String(b), "es", { sensitivity: "base", numeric: true });

export function nueva() {
  return { schema: ESQUEMA, emails: [], accounts: [], projects: [], links: [], todos: [],
    categories: TIPOS.map((c) => ({ ...c })), deleted: {}, settings: {} };
}

/** "Render cuenta 2" → "Render". Si no lo reconoce, usa el nombre tal cual. */
export function servicioDe(cuenta) {
  const n = ` ${palabras(cuenta.name).join(" ")} `;
  return CONOCIDOS.find((s) => n.includes(` ${palabras(s).join(" ")} `)) ?? String(cuenta.name ?? "").trim();
}

// ---------- Migración ----------
/** Deja la bóveda en el formato actual sin perder nada. Devuelve si hubo cambios. */
export function normalizar(v) {
  let cambio = false;
  for (const l of LISTAS) if (!Array.isArray(v[l])) { v[l] = []; cambio = true; }
  if (!v.deleted || typeof v.deleted !== "object") { v.deleted = {}; cambio = true; }
  if (!v.settings || typeof v.settings !== "object") { v.settings = {}; cambio = true; }
  if (!v.categories.length) { v.categories = TIPOS.map((c) => ({ ...c })); cambio = true; }
  if (!v.categories.some((c) => c.id === "otro")) { v.categories.push({ ...TIPOS.at(-1) }); cambio = true; }
  for (const p of v.projects) if (!Array.isArray(p.uses)) { p.uses = []; cambio = true; }

  if ((v.schema ?? 1) < 2) {
    // Antes un correo podía unirse a una cuenta como "dueño" o como "conexión".
    // Si la cuenta no tenía dueño y solo hay un correo conectado, ese es el dueño.
    // Con dos o más correos no se adivina: queda en "Por revisar".
    for (const a of v.accounts) {
      if (duenio(v, a.id)) continue;
      const c = correosConectados(v, a.id);
      if (c.length === 1) asignarDuenio(v, a.id, c[0].id);
    }
    v.schema = ESQUEMA;
    cambio = true;
  }
  // Una cuenta, un dueño: si quedaron dos (por combinar dispositivos), gana el más reciente.
  const vistos = new Map();
  for (const l of v.links) if (l.type === "owner") {
    const otro = vistos.get(l.to);
    if (!otro || (l.m ?? 0) > (otro.m ?? 0)) vistos.set(l.to, l);
  }
  const antes = v.links.length;
  v.links = v.links.filter((l) => l.type !== "owner" || vistos.get(l.to) === l);
  return cambio || v.links.length !== antes;
}

// ---------- Consultas ----------
export const correo = (v, id) => v.emails.find((e) => e.id === id) ?? null;
export const cuenta = (v, id) => v.accounts.find((a) => a.id === id) ?? null;
export const proyecto = (v, id) => v.projects.find((p) => p.id === id) ?? null;
export function nodo(v, id) {
  const e = correo(v, id); if (e) return { tipo: "correo", dato: e, nombre: e.address };
  const a = cuenta(v, id); if (a) return { tipo: "cuenta", dato: a, nombre: a.name };
  const p = proyecto(v, id); if (p) return { tipo: "proyecto", dato: p, nombre: p.name };
  return null;
}
export function duenio(v, cuentaId) {
  const l = v.links.find((x) => x.type === "owner" && x.to === cuentaId);
  return l ? correo(v, l.from) : null;
}
function correosConectados(v, cuentaId) {
  const ids = v.links.filter((l) => l.type !== "owner" && (l.from === cuentaId || l.to === cuentaId))
    .map((l) => (l.from === cuentaId ? l.to : l.from));
  return [...new Set(ids)].map((id) => correo(v, id)).filter(Boolean);
}
export const cuentasDe = (v, correoId) => v.links.filter((l) => l.type === "owner" && l.from === correoId)
  .map((l) => cuenta(v, l.to)).filter(Boolean).sort((a, b) => porNombre(a.name, b.name));
export const proyectosDeCuenta = (v, cuentaId) => v.projects
  .filter((p) => p.uses.some((u) => u.accountId === cuentaId)).sort((a, b) => porNombre(a.name, b.name));
export function proyectosDeCorreo(v, correoId) {
  const ids = new Set(cuentasDe(v, correoId).map((a) => a.id));
  return v.projects.filter((p) => p.uses.some((u) => ids.has(u.accountId))).sort((a, b) => porNombre(a.name, b.name));
}
export const relacionadas = (v, id) => v.links.filter((l) => l.type !== "owner" && (l.from === id || l.to === id))
  .map((l) => ({ link: l, otro: nodo(v, l.from === id ? l.to : l.from) })).filter((r) => r.otro);
export const cuentasDeServicio = (v, servicio) => v.accounts
  .filter((a) => plano(servicioDe(a)) === plano(servicio))
  .sort((a, b) => porNombre(duenio(v, a.id)?.address ?? "~", duenio(v, b.id)?.address ?? "~"));
export function color(v, cuentaOCategoria) {
  const id = typeof cuentaOCategoria === "string" ? cuentaOCategoria : cuentaOCategoria?.category;
  const c = (v.categories.find((x) => x.id === id) ?? v.categories.find((x) => x.id === "otro"))?.color;
  return /^#[0-9a-f]{6}$/i.test(c ?? "") ? c : "#9aa1b4";
}
/** Cuentas que mencionan el proyecto en su nombre, notas o dirección y aún no están vinculadas. */
export function sugerencias(v, p) {
  const n = palabras(p.name).join("");
  if (n.length < 4) return [];
  const ya = new Set(p.uses.map((u) => u.accountId));
  return v.accounts.filter((a) => !ya.has(a.id) &&
    [a.name, a.notes, a.url].some((t) => palabras(t).join("").includes(n)));
}

// ---------- Cambios ----------
export const tocar = (x) => { x.m = Date.now(); return x; };
export function agregar(v, lista, dato) { const x = tocar({ id: uid(), ...dato }); v[lista].push(x); return x; }
function borrarDe(v, lista, id) { v[lista] = v[lista].filter((x) => x.id !== id); v.deleted[id] = Date.now(); }
export function asignarDuenio(v, cuentaId, correoId) {
  for (const l of v.links.filter((x) => x.to === cuentaId && x.type === "owner")) {
    if (l.from === correoId) return;
    borrarDe(v, "links", l.id);
  }
  if (!correoId) return;
  // Si ya había una "conexión" con ese mismo correo, sobra.
  for (const l of v.links.filter((x) => x.type !== "owner" &&
    ((x.from === cuentaId && x.to === correoId) || (x.to === cuentaId && x.from === correoId)))) borrarDe(v, "links", l.id);
  agregar(v, "links", { from: correoId, to: cuentaId, type: "owner", label: "" });
}
export function relacionar(v, a, b, label) {
  if (a === b || v.links.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))) return false;
  agregar(v, "links", { from: a, to: b, type: "cross", label: label || "vinculado" });
  return true;
}
export function quitarRelacion(v, id) { borrarDe(v, "links", id); }
export function borrar(v, id) {
  const n = nodo(v, id);
  if (!n) return;
  borrarDe(v, { correo: "emails", cuenta: "accounts", proyecto: "projects" }[n.tipo], id);
  for (const l of v.links.filter((x) => x.from === id || x.to === id)) borrarDe(v, "links", l.id);
  for (const p of v.projects) for (const u of p.uses) if (u.accountId === id) { u.accountId = null; tocar(p); }
  for (const t of v.todos) if (t.linkedId === id) { t.linkedId = null; tocar(t); }
}
export function borrarPendiente(v, id) { borrarDe(v, "todos", id); }
export function borrarTipo(v, id) {
  if (id === "otro" || id === "correo") return;
  for (const a of v.accounts) if (a.category === id) { a.category = "otro"; tocar(a); }
  borrarDe(v, "categories", id);
}
export function crearProyecto(v, nombre, servicios = PLANTILLA_WEB) {
  return agregar(v, "projects", { name: nombre.trim(), repo: "", url: "", status: "activo", notes: "",
    uses: servicios.map((service) => ({ id: uid(), service, accountId: null, note: "" })) });
}
/** Vincula una cuenta: ocupa el espacio vacío de su servicio o agrega uno. */
export function vincular(p, a) {
  const s = servicioDe(a);
  const libre = p.uses.find((u) => !u.accountId && plano(u.service) === plano(s));
  if (libre) libre.accountId = a.id; else p.uses.push({ id: uid(), service: s, accountId: a.id, note: "" });
  tocar(p);
}
/** Crea proyectos desde una lista pegada, uno por línea; omite los que ya existen. */
export function cargaRapida(v, texto) {
  const hay = new Set(v.projects.map((p) => plano(p.name)));
  const creados = [];
  for (const linea of texto.split(/\r?\n/)) {
    const nombre = linea.replace(/^[\s\-*•\d.)]+(?=\S)/, (x) => (/^\d+$/.test(x.trim()) ? x : "")).trim().slice(0, 120);
    if (!nombre || hay.has(plano(nombre))) continue;
    hay.add(plano(nombre));
    const p = crearProyecto(v, nombre);
    for (const a of sugerencias(v, p)) vincular(p, a);
    creados.push(p);
  }
  return creados;
}

// ---------- Buscar ----------
export function buscar(v, consulta) {
  const q = plano(consulta).split(/\s+/).filter(Boolean);
  const pasa = (...t) => { const h = plano(t.flat().filter(Boolean).join(" ")); return q.every((x) => h.includes(x)); };
  const texCuenta = (a) => a ? [a.name, a.username, a.url, duenio(v, a.id)?.address] : [];
  const orden = (nombre) => (a, b) => {
    const r = (x) => { const n = plano(nombre(x)); return n === q.join(" ") ? 0 : n.startsWith(q[0] ?? "") ? 1 : 2; };
    return r(a) - r(b) || porNombre(nombre(a), nombre(b));
  };
  return {
    proyectos: v.projects.filter((p) => pasa(p.name, p.repo, p.url, p.notes, p.uses.flatMap((u) => [u.service, u.note, ...texCuenta(cuenta(v, u.accountId))])))
      .sort(orden((p) => p.name)),
    cuentas: v.accounts.filter((a) => pasa(texCuenta(a), a.notes, proyectosDeCuenta(v, a.id).map((p) => p.name)))
      .sort(orden((a) => a.name)),
    correos: v.emails.filter((e) => pasa(e.address, e.notes)).sort(orden((e) => e.address)),
  };
}

// ---------- Árbol ----------
const hoja = (tipo, d, nombre, sub, hijos = []) => ({ clave: `${tipo}:${d?.id ?? nombre}`, tipo, id: d?.id ?? null, nombre, sub, hijos });
export function arbol(v, modo = "correo") {
  const pro = (a) => proyectosDeCuenta(v, a.id).map((p) => hoja("proyecto", p, p.name, ""));
  const deCuenta = (a, sub) => hoja("cuenta", a, a.name, sub, pro(a));
  if (modo === "proyecto") {
    return [...v.projects].sort((a, b) => porNombre(a.name, b.name)).map((p) => hoja("proyecto", p, p.name, p.status, p.uses.map((u) => {
      const a = cuenta(v, u.accountId);
      return a ? { ...hoja("cuenta", a, u.service, duenio(v, a.id)?.address ?? "sin correo"), clave: u.id }
        : { ...hoja("vacio", null, u.service, "sin cuenta asignada"), clave: u.id };
    })));
  }
  if (modo === "servicio") {
    const g = new Map();
    for (const a of v.accounts) { const s = servicioDe(a), k = plano(s); if (!g.has(k)) g.set(k, { s, l: [] }); g.get(k).l.push(a); }
    return [...g.values()].sort((a, b) => porNombre(a.s, b.s)).map(({ s, l }) => hoja("servicio", null, s, "", l
      .map((a) => ({ ...deCuenta(a, plano(a.name) === plano(s) ? "" : a.name), nombre: duenio(v, a.id)?.address ?? (a.username || "sin correo") }))
      .sort((a, b) => porNombre(a.nombre, b.nombre))));
  }
  const r = [...v.emails].sort((a, b) => porNombre(a.address, b.address))
    .map((e) => hoja("correo", e, e.address, "", cuentasDe(v, e.id).map((a) => deCuenta(a, a.username && plano(a.username) !== plano(e.address) ? a.username : ""))));
  const sueltas = v.accounts.filter((a) => !duenio(v, a.id)).sort((a, b) => porNombre(a.name, b.name));
  if (sueltas.length) r.push(hoja("grupo", null, "Sin correo asignado", "", sueltas.map((a) => deCuenta(a, a.username))));
  return r;
}

// ---------- Por revisar ----------
/** Solo problemas reales. Tener Render en 15 correos NO es un problema. */
export function revisar(v) {
  const r = [];
  for (const a of v.accounts) if (!duenio(v, a.id)) {
    const cand = correosConectados(v, a.id);
    const u = plano(a.username);
    const igual = v.emails.find((e) => plano(e.address) === u);
    if (igual && !cand.includes(igual)) cand.unshift(igual);
    r.push({ tipo: "sin-correo", id: a.id, titulo: a.name, texto: a.username || "Sin usuario anotado", candidatos: cand });
  }
  for (const p of v.projects) if (p.status !== "terminado") {
    const falta = p.uses.filter((u) => !cuenta(v, u.accountId)).map((u) => u.service);
    if (falta.length) r.push({ tipo: "proyecto", id: p.id, titulo: p.name, texto: `Falta elegir la cuenta de ${falta.join(", ")}` });
  }
  const claves = new Map();
  for (const x of [...v.emails, ...v.accounts]) if (x.password) claves.set(x.password, [...(claves.get(x.password) ?? []), x]);
  for (const g of claves.values()) if (g.length > 1) {
    r.push({ tipo: "repetida", id: g[0].id, titulo: `${g.length} accesos con la misma contraseña`,
      texto: g.map((x) => x.address ?? `${x.name}${duenio(v, x.id) ? ` (${duenio(v, x.id).address})` : ""}`).join(", ") });
  }
  const iguales = new Map();
  for (const a of v.accounts) {
    const d = duenio(v, a.id); if (!d) continue;
    const k = [plano(a.name), d.id, plano(a.username)].join("|");
    iguales.set(k, [...(iguales.get(k) ?? []), a]);
  }
  for (const g of iguales.values()) if (g.length > 1) {
    r.push({ tipo: "duplicada", id: g[1].id, titulo: `${g[0].name} está ${g.length} veces`, texto: `Mismo usuario y mismo correo: ${duenio(v, g[0].id).address}` });
  }
  return r;
}

// ---------- Combinar dos dispositivos ----------
/** Une dos copias dato por dato: gana el cambio más reciente. En empate, el servidor. */
export function combinar(local, servidor) {
  const v = { ...servidor, schema: Math.max(local.schema ?? 1, servidor.schema ?? 1), deleted: { ...servidor.deleted } };
  for (const [id, t] of Object.entries(local.deleted ?? {})) v.deleted[id] = Math.max(t, v.deleted[id] ?? 0);
  const limite = Date.now() - MESES_6;
  for (const [id, t] of Object.entries(v.deleted)) if (t < limite) delete v.deleted[id];
  for (const l of LISTAS) {
    const m = new Map((servidor[l] ?? []).map((x) => [x.id, x]));
    for (const x of local[l] ?? []) { const o = m.get(x.id); if (!o || (x.m ?? 0) > (o.m ?? 0)) m.set(x.id, x); }
    v[l] = [...m.values()].filter((x) => !(v.deleted[x.id] >= (x.m ?? 0) && v.deleted[x.id]));
  }
  v.settings = (local.settings?.m ?? 0) > (servidor.settings?.m ?? 0) ? local.settings : servidor.settings ?? {};
  v.links = v.links.filter((l) => nodo(v, l.from) && nodo(v, l.to));
  normalizar(v);
  return v;
}
