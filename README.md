<div align="center">
  <img src="docs/banner.svg" alt="Truquini — bóveda digital privada para organizar accesos" width="100%">

  <br><br>

  [![Node.js](https://img.shields.io/badge/Node.js-20%2B-22c55e?style=for-the-badge&logo=nodedotjs&logoColor=white)](#inicio-rápido)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](#tecnologías)
  [![Cifrado](https://img.shields.io/badge/AES--256--GCM-cifrado%20en%20el%20cliente-06b6d4?style=for-the-badge)](#cómo-protege-tus-datos)

  <p><strong>Todos tus accesos, correos y relaciones en una bóveda clara.</strong><br>
  Cifrado en tu navegador. Una interfaz preparada para mantener orden incluso con decenas de correos.</p>

  [Explorar](#truquini) · [Organización](#un-sistema-para-tus-cuentas) · [Seguridad](#cómo-protege-tus-datos) · [Instalar](#inicio-rápido) · [Desplegar](#despliegue)
</div>

---

## Truquini

Truquini es una bóveda personal para organizar contraseñas y saber **qué correo está asociado a cada cuenta**. El contenido de la bóveda se cifra en el navegador antes de guardarse. La API almacena únicamente el paquete cifrado y los datos técnicos necesarios para gestionarlo.

Está pensada para que una colección grande —por ejemplo, alrededor de 50 correos— siga siendo navegable mediante búsqueda, filtros, categorías y relaciones entre registros, en lugar de convertirse en una lista difícil de mantener.

> **Principio de privacidad:** la contraseña maestra y la clave de cifrado no se envían a la API.

## Un sistema para tus cuentas

La interfaz web activa agrupa las herramientas de la bóveda en una navegación lateral. La búsqueda, los filtros y las vistas ayudan a pasar de una colección amplia a la cuenta que necesitas.

| Necesidad | Organización en Truquini |
|---|---|
| Encontrar un acceso rápido | Buscar y recorrer una lista compacta ordenada alfabéticamente. |
| Saber qué email usa una cuenta | Vincular cuentas con correos y filtrar por vinculadas o sin vincular. |
| Entender cómo se relacionan los registros | Consultar la vista de árbol y el grafo de relaciones. |
| Mantener la colección legible | Agrupar y navegar por categorías desde la interfaz. |
| Detectar oportunidades de orden | Revisar recomendaciones y tareas disponibles en la bóveda. |

### Una colección grande, con estructura

```mermaid
flowchart TD
    Vault["Bóveda"] --> Emails["Correos"]
    Vault --> Accounts["Cuentas y accesos"]
    Vault --> Categories["Categorías"]
    Emails --> Links["Relaciones correo ↔ cuenta"]
    Accounts --> Links
    Links --> Views["Búsqueda · filtros · árbol · grafo"]
```

Para una colección de cerca de 50 correos, conviene asignar nombres reconocibles, registrar las relaciones con cuentas y usar categorías consistentes. Así puedes responder preguntas prácticas como “¿con qué email abrí esta cuenta?” o “¿qué servicios siguen asociados a este correo?”.

## Recorrido visual

| Vista | Para qué sirve |
|---|---|
| **Lista y búsqueda** | Acceso directo a credenciales y filtrado de la colección. |
| **Relaciones** | Explorar conexiones entre correos y cuentas mediante árbol o grafo. |
| **Categorías** | Separar tipos de servicios para reducir ruido al navegar. |
| **Recomendaciones y tareas** | Apoyar el mantenimiento y la revisión de la bóveda. |

## Cómo protege tus datos

```mermaid
flowchart LR
    subgraph Client["Navegador · zona de cifrado"]
        Input["Contraseña maestra"] --> KDF["PBKDF2-HMAC-SHA256"]
        KDF --> Encrypt["AES-256-GCM"]
        Encrypt --> Cipher["Blob cifrado"]
    end
    Cipher -->|"HTTPS"| API["API Truquini"]
    API --> DB[("SQLite local / Neon")]
```

La API no puede descifrar la bóveda. Cada guardado incluye una versión base: si otro dispositivo guardó primero, la API devuelve `409 Conflict` y evita sobrescribir silenciosamente una versión más reciente.

| Protección | Implementación |
|---|---|
| Cifrado de bóveda | AES-256-GCM mediante Web Crypto API; IV aleatorio por operación. |
| Derivación de clave | PBKDF2-HMAC-SHA256, 600.000 iteraciones en bóvedas nuevas. |
| Compatibilidad | Las bóvedas legadas conservan sus parámetros y se migran al desbloquear. |
| Sesión de aplicación | bcrypt para contraseña de acceso y JWT en cookie `httpOnly`. |
| Bloqueo | Auto-bloqueo tras 15 minutos de inactividad. |
| Guardado | Autosave serializado y control optimista por `baseVersion`. |
| API | Helmet, CORS restringido, rate limiting y `Cache-Control: no-store`. |

> [!CAUTION]
> No existe recuperación de la contraseña maestra. Si la pierdes, no será posible descifrar la bóveda. Conserva la contraseña y una exportación `.vault` en un lugar seguro.

> [!WARNING]
> El frontend canónico y la API se sirven desde el mismo origen para que funcione la cookie `SameSite=Strict`. Despliega `vault-api/`; `html5/` y `Otros/` son versiones anteriores.

## Tecnologías

| Área | Tecnologías |
|---|---|
| Interfaz | HTML, CSS, JavaScript, Web Crypto API y D3.js |
| API | Node.js ≥ 20, Express 5 y TypeScript 5.7 |
| Persistencia | Drizzle ORM, SQLite local y Neon Postgres en producción |
| Seguridad | PBKDF2, AES-256-GCM, bcrypt, JWT y Helmet |
| Hosting | Render + Neon; frontend servido por la misma API |

## Inicio rápido

### Requisitos

- Node.js 20 o superior y npm.
- Git.
- Neon Postgres solo si se configurará una instancia de producción.

### 1. Instalar

```bash
git clone https://github.com/cponce123com-create/truquini.git
cd truquini/vault-api
cp .env.example .env
npm ci --include=dev
```

En Windows, reemplaza `cp` por `Copy-Item`.

### 2. Configurar

Genera un secreto para firmar las sesiones:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Configura `vault-api/.env`:

```env
NODE_ENV=development
DB_TYPE=sqlite
JWT_SECRET=pega-aqui-el-secreto-generado
FRONTEND_ORIGIN=http://localhost:3000
TRUST_PROXY=1
PORT=3000
```

Activa `ALLOW_REGISTRATION=true` solo para crear el usuario inicial. Luego restablécelo a `false` y reinicia la API.

### 3. Preparar y arrancar

```bash
npm run db:push
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000). SQLite crea `vault-api/vault.db`, que está excluida de Git.

## API

| Método | Endpoint | Auth | Uso |
|---|---|---|---|
| `POST` | `/api/auth/register` | — | Crear un usuario mientras `ALLOW_REGISTRATION=true`. |
| `POST` | `/api/auth/login` | — | Iniciar sesión y establecer la cookie `token`. |
| `POST` | `/api/auth/logout` | — | Cerrar sesión y limpiar la cookie. |
| `GET` | `/api/auth/me` | 🔒 | Consultar el usuario autenticado. |
| `GET` | `/api/vault` | 🔒 | Obtener metadata y blob cifrado, o `404`. |
| `PUT` | `/api/vault` | 🔒 | Crear o actualizar el blob con control de versión. |
| `GET` | `/health` | — | Comprobar que la API responde. |

Ejemplo de cuerpo para `PUT /api/vault`:

```json
{
  "salt": "base64...",
  "iv": "base64...",
  "data": "base64...",
  "kdf": "{\"version\":2,\"name\":\"PBKDF2\",\"hash\":\"SHA-256\",\"iterations\":600000}",
  "baseVersion": 0
}
```

- `baseVersion: 0` crea una bóveda.
- Para actualizar, envía la versión que devolvió la lectura anterior.
- Si hay un conflicto, la API responde `409` con la versión actual y no guarda encima de ella.
- `kdf` es metadata pública para que el cliente pueda abrir bóvedas creadas con parámetros distintos.

## Estructura del repositorio

```text
truquini/
├── docs/
│   └── banner.svg              # Identidad visual de este README
├── vault-api/
│   ├── public/                 # Frontend canónico
│   ├── src/
│   │   ├── db/                 # Esquema y conexiones SQLite/Neon
│   │   ├── middleware/         # Autenticación y rate limiting
│   │   ├── routes/             # Endpoints de auth y vault
│   │   └── tests/              # Pruebas de API
│   ├── .env.example
│   └── package.json
├── html5/                      # Frontend legado; no desplegar
├── Otros/                      # Código legado; no desplegar
└── CAMBIOS.md                  # Historial técnico de fases
```

## Estado del proyecto

| Área | Estado documentado |
|---|---|
| Seguridad y persistencia | Fases 1 y 2 completadas. |
| Organización y navegación | Interfaz con búsqueda, filtros, categorías y visualizaciones de relaciones. |
| Pruebas automatizadas | 19 pruebas reportadas en la suite del proyecto. |

El detalle de cambios está en [CAMBIOS.md](CAMBIOS.md). La fase 2 agrega la columna nullable `kdf` a `vault_blobs`; ejecuta `npm run db:push` antes de desplegar un backend con ese cambio.

## Pruebas y scripts

```bash
cd vault-api
npm test
npm run build
```

| Comando | Función |
|---|---|
| `npm run dev` | Iniciar la API con recarga en caliente. |
| `npm run build` | Compilar TypeScript a `dist/`. |
| `npm start` | Ejecutar la API compilada. |
| `npm run db:push` | Sincronizar el esquema con la base de datos. |
| `npm run db:generate` | Generar migraciones de Drizzle. |
| `npm run db:migrate` | Aplicar migraciones existentes. |
| `npm test` | Ejecutar Vitest una vez. |
| `npm run test:watch` | Ejecutar Vitest en modo watch. |

## Despliegue en Render + Neon

1. Crea una base de datos en [Neon](https://neon.tech) y copia su connection string.
2. Crea un **Web Service** en [Render](https://render.com) conectado al repositorio.
3. Usa `vault-api` como **Root Directory**, `npm ci --include=dev && npm run build` como build y `npm start` como start.
4. Configura `NODE_ENV=production`, `DB_TYPE=neon`, `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_ORIGIN` y `TRUST_PROXY=1`.
5. Con el entorno local apuntando a Neon, ejecuta manualmente `npm run db:push`.
6. Habilita el registro solo durante la creación del usuario inicial y vuelve a desactivarlo inmediatamente.

> No ejecutes `drizzle-kit push` en cada build de Render. El cambio de esquema es una operación manual para evitar modificar datos en cada despliegue.

Consulta la [guía detallada de la API y el despliegue](vault-api/README.md).

## Limitaciones conocidas

- No hay recuperación de la contraseña maestra.
- El registro está pensado para una cuenta personal; no es un servicio multiusuario.
- Frontend y API deben compartir origen para la cookie de sesión.
- `html5/` y `Otros/` son versiones anteriores sin las mejoras actuales de seguridad.
- Los cambios de esquema requieren aplicar `npm run db:push` manualmente.

---

<div align="center">
  <sub>Diseñado para mantener tus accesos organizados y bajo tu control · truquini</sub>
</div>
