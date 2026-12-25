// Red de relaciones. Parte de un punto y muestra lo que depende de él.
import * as M from "./modelo.js";
import { h, lista, aviso } from "./interfaz.js";
import { abrirFicha } from "./fichas.js";

let ctx, sim = null, foco = null;
export const conectar = (c) => { ctx = c; };
export const enfocar = (id) => { foco = id; };
export function parar() { sim?.stop(); sim = null; }
export function olvidar() { parar(); foco = null; }

let carga = null;
function d3Listo() {
  if (globalThis.d3) return Promise.resolve();
  carga ??= new Promise((ok, mal) => { const s = h("script", { src: "/d3.min.js", onload: ok, onerror: () => { carga = null; mal(); } }); document.head.append(s); });
  return carga;
}

function red(v) {
  const nodos = new Map(), lazos = [];
  for (const e of v.emails) nodos.set(e.id, { id: e.id, tipo: "correo", nombre: e.address, color: M.color(v, "correo"), r: 17 });
  for (const a of v.accounts) nodos.set(a.id, { id: a.id, tipo: "cuenta", nombre: a.name, color: M.color(v, a), r: 11 });
  for (const p of v.projects) nodos.set(p.id, { id: p.id, tipo: "proyecto", nombre: p.name, color: "#ff8fb1", r: 15 });
  for (const l of v.links) if (nodos.has(l.from) && nodos.has(l.to)) lazos.push({ source: l.from, target: l.to, tipo: l.type === "owner" ? "owner" : "cross" });
  for (const p of v.projects) for (const u of p.uses) if (nodos.has(u.accountId)) lazos.push({ source: u.accountId, target: p.id, tipo: "uso" });
  return { nodos, lazos };
}
/** Vecinos a dos pasos; el segundo paso solo avanza hacia el dueño o el proyecto. */
function alrededor({ nodos, lazos }, id) {
  const ve = new Set([id]);
  const paso = (desde) => { const n = new Set(); for (const l of lazos) { if (desde.has(l.source)) n.add(l.target); if (desde.has(l.target)) n.add(l.source); } return n; };
  const uno = paso(ve); uno.forEach((x) => ve.add(x));
  const cuentas = new Set([...uno].filter((x) => nodos.get(x).tipo === "cuenta"));
  paso(cuentas).forEach((x) => ve.add(x));
  return { nodos: [...ve].map((x) => ({ ...nodos.get(x) })), lazos: lazos.filter((l) => ve.has(l.source) && ve.has(l.target)).map((l) => ({ ...l })) };
}

export function vistaMapa() {
  parar();
  const v = ctx.boveda(), r = red(v);
  if (foco !== "*" && !r.nodos.has(foco)) {
    const grado = (id) => r.lazos.filter((l) => l.source === id || l.target === id).length;
    foco = [...v.projects, ...v.emails].map((x) => [x.id, grado(x.id)]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "*";
  }
  const ord = (t) => [...r.nodos.values()].filter((n) => n.tipo === t).sort((a, b) => M.porNombre(a.nombre, b.nombre));
  const elegir = lista([["*", "Toda la red"], ...ord("proyecto").map((n) => [n.id, `Proyecto: ${n.nombre}`]), ...ord("correo").map((n) => [n.id, `Correo: ${n.nombre}`]),
    ...ord("cuenta").map((n) => [n.id, `Cuenta: ${n.nombre} · ${M.duenio(v, n.id)?.address ?? "sin correo"}`])], foco, { "aria-label": "Centrar el mapa en", onchange: (e) => { foco = e.target.value; ctx.pintar(); } });
  const lienzo = h("div", { class: "lienzo" });
  const ficha = foco !== "*" && h("button", { type: "button", class: "btn", onclick: () => abrirFicha(foco) }, "Ver ficha");
  const pagina = h("div", { class: "pagina-mapa" }, h("div", { class: "titulo" }, h("h1", {}, "Mapa"), h("div", { class: "botones" }, elegir, ficha)), lienzo,
    h("div", { class: "leyenda" }, h("span", {}, h("i", { class: "punto", style: { background: M.color(v, "correo") } }), "Correo"), h("span", {}, h("i", { class: "punto", style: { background: "#ff8fb1" } }), "Proyecto"),
      [...new Set(v.accounts.map((a) => a.category || "otro"))].map((c) => h("span", {}, h("i", { class: "punto", style: { background: M.color(v, c) } }), v.categories.find((x) => x.id === c)?.name ?? "Otro"))));
  if (!r.nodos.size) { lienzo.append(h("p", { class: "vacio" }, "Agrega correos y cuentas para ver la red.")); return pagina; }
  d3Listo().then(() => { if (lienzo.isConnected && ctx.boveda()) dibujar(lienzo, foco === "*" ? { nodos: [...r.nodos.values()].map((n) => ({ ...n })), lazos: r.lazos } : alrededor(r, foco)); })
    .catch(() => aviso("No se pudo cargar el mapa", "error"));
  return pagina;
}

function dibujar(caja, { nodos, lazos }) {
  const d3 = globalThis.d3, W = caja.clientWidth, H = caja.clientHeight, todo = foco === "*";
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const svg = d3.select(caja).append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", "Red de correos, cuentas y proyectos");
  // El brillo es un degradado fijo por color: mucho más liviano que un filtro animado.
  const defs = svg.append("defs"), colores = [...new Set(nodos.map((n) => n.color))];
  colores.forEach((c, i) => { const g = defs.append("radialGradient").attr("id", `luz${i}`); g.append("stop").attr("offset", "35%").attr("stop-color", c).attr("stop-opacity", .5); g.append("stop").attr("offset", "100%").attr("stop-color", c).attr("stop-opacity", 0); });
  const g = svg.append("g");
  const zoom = d3.zoom().scaleExtent([.2, 3]).on("zoom", (e) => g.attr("transform", e.transform));
  svg.call(zoom).on("dblclick.zoom", null);
  const linea = g.append("g").selectAll("line").data(lazos).join("line").attr("class", (d) => `lazo ${d.tipo}`);
  const nodo = g.append("g").selectAll("g").data(nodos).join("g").attr("class", (d) => `neurona ${d.tipo} ${d.id === foco ? "foco" : ""}`).attr("tabindex", 0).attr("role", "button").attr("aria-label", (d) => d.nombre);
  nodo.append("circle").attr("class", "luz").attr("r", (d) => (d.id === foco ? d.r * 2.6 : d.r * 1.9)).attr("fill", (d) => `url(#luz${colores.indexOf(d.color)})`);
  nodo.append("circle").attr("r", (d) => (d.id === foco ? d.r * 1.25 : d.r)).attr("fill", (d) => d.color);
  nodo.append("text").attr("dy", (d) => (d.id === foco ? d.r * 1.25 : d.r) + 14).text((d) => (d.nombre.length > 24 && d.id !== foco ? `${d.nombre.slice(0, 23)}…` : d.nombre));
  const ir = (_e, d) => { if (d.id === foco) abrirFicha(d.id); else { foco = d.id; ctx.pintar(); } };
  nodo.on("click", ir).on("keydown", (e, d) => { if (e.key === "Enter") ir(e, d); });
  if (todo) {
    const vec = new Map(nodos.map((n) => [n.id, new Set([n.id])]));
    lazos.forEach((l) => { vec.get(l.source.id ?? l.source).add(l.target.id ?? l.target); vec.get(l.target.id ?? l.target).add(l.source.id ?? l.source); });
    nodo.on("mouseenter", (_e, d) => { nodo.classed("lejos", (n) => !vec.get(d.id).has(n.id)); linea.classed("lejos", (l) => l.source.id !== d.id && l.target.id !== d.id); })
      .on("mouseleave", () => { nodo.classed("lejos", false); linea.classed("lejos", false); });
  }
  const mover = () => { linea.attr("x1", (d) => d.source.x).attr("y1", (d) => d.source.y).attr("x2", (d) => d.target.x).attr("y2", (d) => d.target.y); nodo.attr("transform", (d) => `translate(${d.x},${d.y})`); };
  const f = nodos.find((n) => n.id === foco); if (f) { f.fx = W / 2; f.fy = H / 2; }
  const encuadrar = (ms) => {
    const x = d3.extent(nodos, (n) => n.x), y = d3.extent(nodos, (n) => n.y), m = 56, mx = 90;
    const k = Math.min(1.25, W / (x[1] - x[0] + mx * 2), H / (y[1] - y[0] + m * 2));
    (ms ? svg.transition().duration(ms) : svg).call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * (x[0] + x[1]) / 2, H / 2 - k * (y[0] + y[1]) / 2).scale(k));
  };
  sim = d3.forceSimulation(nodos)
    .force("lazos", d3.forceLink(lazos).id((d) => d.id).distance((d) => (d.tipo === "owner" ? 85 : 100)).strength(.55))
    .force("carga", d3.forceManyBody().strength(todo ? -260 : -480)).force("choque", d3.forceCollide((d) => d.r + 22))
    .force("x", d3.forceX(W / 2).strength(.05)).force("y", d3.forceY(H / 2).strength(.05)).stop();
  // Se calcula casi todo antes de mostrar: aparece ordenado y gasta menos batería.
  sim.tick(quieto ? 300 : 220); mover(); encuadrar(0);
  sim.on("tick", mover).alpha(quieto ? 0 : .12).restart();
  nodo.call(d3.drag().on("start", (e) => { if (!e.active) sim?.alphaTarget(.2).restart(); }).on("drag", (e, d) => { d.fx = e.x; d.fy = e.y; }).on("end", (e, d) => { if (!e.active) sim?.alphaTarget(0); if (d.id !== foco) d.fx = d.fy = null; }));
}
