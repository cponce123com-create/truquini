// Une toda la aplicación en un solo archivo HTML que abre sin servidor ni internet.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const leer = (f) => fs.readFileSync(path.join(pub, f), "utf8");
const { outputFiles } = await build({ entryPoints: [path.join(pub, "js/app.js")], bundle: true, format: "iife", minify: true, target: "es2022", charset: "utf8", write: false });
const enLinea = (js) => js.replace(/<\/script/gi, "<\\/script");

const cambiar = (s, de, a) => { if (!s.includes(de)) throw new Error(`No se encontró en index.html: ${de}`); return s.replace(de, () => a); };
let html = leer("index.html").replace(/<link rel="(icon|apple-touch-icon|manifest)"[^>]*>\n/g, "");
// Sin permiso para conectarse a nada: el navegador lo garantiza.
html = cambiar(html, '<meta charset="UTF-8">', `<meta charset="UTF-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">`);
html = cambiar(html, "<title>Truquini</title>", "<title>Truquini sin conexión</title>");
html = cambiar(html, '<link rel="stylesheet" href="/estilos.css">', `<style>${leer("estilos.css")}</style>`);
html = cambiar(html, '<script type="module" src="/js/app.js"></script>', `<script>${enLinea(leer("d3.min.js"))}</script>\n<script>${enLinea(outputFiles[0].text)}</script>`);
fs.writeFileSync(path.join(pub, "truquini-sin-conexion.html"), html);
console.log(`truquini-sin-conexion.html: ${Math.round(html.length / 1024)} KB`);
