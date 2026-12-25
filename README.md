<div align="center">
  <img src="docs/banner.svg" alt="Truquini: bóveda de credenciales cifrada en el navegador" width="100%">
</div>

# Truquini

Una bóveda cifrada para responder rápido: **¿con qué correo entro a cada servicio de cada proyecto?**

Regla central: un **proyecto** usa **cuentas** (Render, Neon, Cloudinary, GitHub, Facebook…) y cada cuenta pertenece a un solo **correo**.

| Sección | Para qué sirve |
|---|---|
| **Buscar** | Un solo cuadro para proyectos, servicios, correos y redes. Copia usuario y contraseña desde el resultado. |
| **Proyectos** | Cada proyecto con el correo de su GitHub, Render, Neon y Cloudinary. |
| **Árbol** | Lo mismo ordenado por correo, por servicio o por proyecto. |
| **Mapa** | Red neuronal centrada en un proyecto, correo o cuenta. |
| **Ajustes** | Respaldo, historial, contraseña maestra, copia del dispositivo y tipos de servicio. |

## Cómo cuida tus datos

- **Cifrado en el navegador** (AES-256-GCM, clave derivada con PBKDF2 y 600 000 iteraciones). El servidor nunca recibe la contraseña maestra ni datos legibles.
- **Copia cifrada en tus dispositivos.** Truquini abre aunque Render esté suspendido. En equipos compartidos no se guarda.
- **Nada se borra por falta de servidor.** Lo que no se pudo subir queda cifrado en el dispositivo y se envía después.
- **Varios dispositivos.** Los cambios se combinan dato por dato; gana el más reciente.
- **Historial.** Las 10 últimas versiones y una por día durante 30 días.
- **Bloqueo** automático a los 15 minutos sin uso.

> [!CAUTION]
> Si olvidas la contraseña maestra, nadie puede recuperar la bóveda. Anótala en un lugar físico seguro y exporta un `.vault` de vez en cuando.

## Publicar en Render

1. Crea un **Web Service** conectado a este repositorio:
   - **Root Directory:** `vault-api`
   - **Build Command:** `npm ci --include=dev && npm run build`
   - **Start Command:** `npm start`
2. Agrega las variables:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La conexión de Neon. Al mudarte de cuenta de Render, usa **la misma** o la bóveda aparecerá vacía. |
| `JWT_SECRET` | Un texto largo y aleatorio. Si lo cambias, solo tendrás que iniciar sesión otra vez. |
| `NODE_ENV` | `production` |
| `ALLOW_REGISTRATION` | `false`. Ponlo en `true` solo para crear el primer usuario. |
| `TRUST_PROXY` | `1` |
| `FRONTEND_ORIGIN` | No hace falta. |

La base se prepara sola al arrancar: crea lo que falte y nunca borra ni modifica lo que ya existe. No hay que ejecutar SQL.

Crear el primer usuario (con `ALLOW_REGISTRATION=true`), desde la consola del navegador en la página de Truquini:

```js
await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "tu-usuario", password: "tu-contraseña-de-acceso" }) }).then((r) => r.json())
```

## Abrir la bóveda sin Truquini en línea

En **Ajustes → Descargar Truquini sin conexión** obtienes un solo archivo HTML que abre en Chrome o Edge y no se conecta a nada. Acepta tus `.vault` y también la tabla `vault_blobs` descargada de Neon en CSV o JSON (`SELECT * FROM vault_blobs;`).

## Desarrollo

```bash
cd vault-api
cp .env.example .env
npm ci
npm run build
npm run dev      # http://localhost:3000, con Postgres embebido
npm test
```

```text
vault-api/
├── public/              La aplicación (sin paso de compilación)
│   ├── js/cifrado.js        cifrado y lectura de archivos
│   ├── js/modelo.js         datos, migración, búsqueda y combinación (sin pantalla)
│   ├── js/sincronizar.js    guardado, reintentos y varios dispositivos
│   ├── js/almacen.js        copia cifrada del dispositivo
│   ├── js/fichas.js · vistas.js · mapa.js · interfaz.js · app.js
│   └── sw.js                permite abrir sin servidor
├── scripts/copia-sin-conexion.mjs
└── src/                 API: Express 5, Drizzle y Neon
```

| Método | Ruta | Qué hace |
|---|---|---|
| `POST` | `/api/auth/login` · `/logout` · `/register` | Sesión de 7 días en cookie `httpOnly` |
| `GET` | `/api/vault?since=N` | La bóveda cifrada, o `{ unchanged: true }` si ya tienes la versión N |
| `PUT` | `/api/vault` | Guarda si partes de la versión vigente (`baseVersion`) o de un envío propio (`supersedes`) |
| `GET` | `/api/vault/versions` · `/versions/:n` | Historial cifrado |
| `DELETE` | `/api/vault/versions` | Borra el historial |
| `GET` | `/health` | Estado del servidor |

El detalle de cada cambio está en [CAMBIOS.md](CAMBIOS.md).
