# POS Tercos — Guía para Claude Code

> **Documento canónico de estado.** Cualquier nuevo contexto/chat debe leer este archivo primero. Refleja todo lo construido y todas las decisiones arquitectónicas que NO se pueden violar.

---

## 0. Contexto del proyecto

POS para restaurante de comida rápida en Colombia. 1 punto de venta, 1 cajero por turno. Solo + Claude Code, target 14–18 semanas, 15 fases local-first.

**Documentos fuente** (leer en este orden si arrancás cold):

1. `CLAUDE.md` (este archivo) — estado vigente, decisiones, módulos vivos. **Único doc canónico de arquitectura del POS.**
2. `pos-spec.v1.md` — alcance v1 cerrado (qué entra, qué no)
3. `ARCHITECTURE.md` — arquitectura REAL del monorepo POS (reescrito 2026-06-10). La plantilla Flutter vieja vive en `apps/kds-flutter/ARCHITECTURE-flutter-template.md`.
4. `implementation-plan.md` — fases de implementación local-first (15 fases; algunas obsoletas por reorientación v2)
5. `kickoff-plan.md` — pendientes externos (hardware, contador, etc.)
6. `testing-guide.md` — checklist e2e ~50 tests sec 1-11 (FASES 0-3)
7. `CHECKLIST-QA-DESPLIEGUE.md` — checklist de QA manual módulo por módulo antes de desplegar (supersede `qa-guiado.md`)
8. `openwa-setup.md` — guía para levantar el gateway OpenWA self-hosted
9. `probar-backend-sin-apps.md` — flujo para testear el backend (venta web + WhatsApp) sin abrir las apps

---

## 1. Stack

- **Backend:** NestJS 11 + Prisma 6 + PostgreSQL 16 (Railway en prod, Docker en dev)
- **Frontends:** Next.js 15 App Router + React 19 + Tailwind v4 (Vercel en prod)
- **Monorepo:** Turborepo + pnpm workspaces
- **Auth:** JWT (access **24h** en cookie+Bearer + refresh 7d httpOnly cookie con rotación). KDS refresca en `auth.error` del WS; POS y admin con `SessionKeeper` (refresh cada 6h + al volver el foco) **+ refresh automático en el middleware** (si el access venció pero el refresh vive, renueva en la misma request — el usuario no ve login mientras el refresh de 7d sea válido).
  - **Aislamiento admin/pos (2026-06-11):** cookies por app (`admin_*`/`pos_*`) + el guard del API exige la cookie de la app que declara `X-Client-App` (sin fallback cruzado) + el middleware de cada app sanea las cookies ajenas antes de proxiar `/api`. ⚠️ Gotcha Next 15.5: el matcher regex `'/((?!...).*)'` NO matchea `/api` — por eso hay una entrada explícita `'/api/:path*'` en ambos middleware. NO quitarla.
  - **DB de tests separada:** los e2e corren contra `pos_tercos_test` (creada+migrada por `test/global-setup.ts`; `setup-env.ts` fuerza `DATABASE_URL`). NUNCA tocan la DB de dev (antes `cleanDb` truncaba usuarios/catálogo de dev y "desaparecían" las sesiones).
- **Realtime:** WebSocket (KDS Flutter via `socket_io_client`, POS via socket.io-client) + SSE (pantalla pública)
- **IA:** Anthropic Claude Haiku 4.5 (primario) + OpenAI GPT-4o-mini (fallback) — vision para facturas
- **WhatsApp:** OpenWA (gateway self-hosted, `whatsapp-web.js`) — envío automático desde backend. Ver sec 4.10. Dev: `MockWhatsAppAdapter` (sin config OpenWA).
- **Storage:** Cloudflare R2 en prod (`R2StorageAdapter`), filesystem local en dev (`./tmp/uploads/...`)
- **Impresora térmica:** Epson TM-T20III via Print Agent local (`apps/print-agent`, ESC/POS bytes), cajón monedero RJ-11
- **PWA:** Solo POS instalable (manifest + SW offline-first). KDS es app Flutter nativa (APK en tablet Android).

---

## 2. Apps y packages

### Apps

| App | Path | Rol | Estado |
|---|---|---|---|
| API | `apps/api` | NestJS backend | FASE 0-9 + 11 + 12 + 13 + 14 + 15 backend ✅ + WS-1/2/3/4 v2 ✅ |
| Admin | `apps/admin` | Next.js — gestión catálogo / inventario / facturas / auditoría / turnos / reportes (ventas/productos/operación) / promos / sugerencias IA / RRHH | FASE 0-4 + 11 + 12 + 13 + 14 UI ✅ |
| ~~POS Cajero~~ | ~~`apps/pos`~~ | **ELIMINADA en el cutover 2026-07-21** (`feat/unify-pos-admin`): la caja vive en `apps/admin` bajo `/caja/*` (features `caja-shifts`, `caja-cortesias`, `catalog`, `sales`, `offline`, `printing`; PWA + SW propios; rol de operación = ADMIN_OPERATIVO — CAJERO retirado). §7.bis abajo es historial. | Cutover ✅ |
| Pantalla del local | `apps/public-display` | Next.js — kiosko de **productos + publicidad + música** (B-roll, sin auth, **sin turnos**) | §7.v10 |
| Cocina | `apps/cocina` | Next.js (responsive, puerto 3006, cookies `cocina_*`) — biblia + producción + inventario de cocina (merma + conteo ciego) + incidencias + checklist | §7.v11 ✅ |
| Web Pública | `apps/web` | Next.js — menú + checkout WEB_PICKUP + status tracking | FASE 7.C-D UI ✅ |
| Print Agent | `apps/print-agent` | Node service local — ESC/POS + cajón monedero | FASE 15.C ✅ |

> **Eliminados en reorientación v2:** `apps/kds` (Next.js KDS), `apps/repa` (repartidor).
> **Eliminados en §7.v10 (2026-06-27):** `apps/kds-flutter` (KDS Flutter) + turnero. La app de cocina futura será **web** (a construir); su backend de producción/biblia/inventario sigue vivo.

### Packages compartidos

| Package | Path | Contenido | SOLO entra | NUNCA entra |
|---|---|---|---|---|
| Types | `packages/types` | Schemas Zod + tipos inferidos + enums | Zod, tipos, enums | Lógica, IO, deps pesadas |
| Domain | `packages/domain` | Funciones puras: `expandRecipe`, fuzzy `bestMatch`, prompts LLM, interfaces de adapters, builders WhatsApp | Lógica pura | IO, HTTP, DB, side-effects |
| UI | `packages/ui` | Componentes visuales (Button, Dialog, LoginForm, Input, Label) | Componentes puros | Lógica de negocio, fetch, estado global |
| Brand | `packages/brand` | Identidad visual compartida entre apps (assets, componentes de marca, data) | Componentes de marca, assets estáticos | Lógica de negocio |

**Build pipeline:**
- `types/` y `domain/` compilan a `dist/` CJS (`pnpm -F @pos-tercos/types build`).
- `ui/` y `brand/` se quedan como source y se transpilan vía `transpilePackages` en cada `next.config.ts`.
- Turbo con `dependsOn: ["^build"]` garantiza orden.
- `packages/config` fue eliminado (estaba vacío).

---

## 3. Reglas de código (OBLIGATORIAS)

> **Enforcement automático (2026-08-14):** las reglas de tamaño y boundaries ya
> NO dependen de memoria — son errores de ESLint: `max-lines` (200 líneas de
> código por `.tsx`), `max-lines-per-function` (50, en `apps/api` +
> `packages/domain`) y `no-restricted-imports` (a un feature ajeno se entra por
> su `index.ts` o `server.ts`, nunca por internos). La deuda EXISTENTE quedó
> congelada en baselines dentro de `eslint.config.mjs` — esa lista solo puede
> achicarse; si tu archivo nuevo la necesita, parte el archivo. Además, el
> nightly `.github/workflows/nightly-checks.yml` corre las leyes matemáticas
> del ledger con 20.000 historias aleatorias (así se encontró el bug de la
> reversa post-corte del snapshot).

### Generales

- **TypeScript strict** en todo el monorepo.
- **Zod** = single source of truth de validación. Backend infiere tipos desde Zod.
- **Prisma** ORM. Una migration por feature, revisable.
- **Idempotency keys** en POST que crean recursos críticos (ventas, movements, confirmaciones).
- **Audit log inmutable** (insert-only via trigger DB) para acciones sensibles.
- **Comentarios mínimos**. Solo "por qué" no evidente, nunca "qué" hace el código.
- **Adapter pattern** OBLIGATORIO para WhatsApp, IA, pagos, billing, storage.

### Backend (`apps/api`) — un módulo por dominio

```
apps/api/src/<dominio>/
├── <dominio>.module.ts
├── <dominio>.controller.ts    # SOLO routing. NUNCA lógica.
├── <dominio>.service.ts       # Toda la lógica. Inyecta otros services.
├── dto/                       # DTOs Zod desde @pos-tercos/types
└── <dominio>.service.spec.ts
```

**Dominios vivos hoy:** `auth`, `users`, `prisma`, `health`, `ingredients`, `subproducts`, `products`, `recipes`, `inventory`, `audit`, `suppliers`, `invoices`, `sales`, `kds`, `shifts`, `promotions`, `web-orders`, `web-menu`, `public-display`, `reports`, `purchase-suggestions`, `workers`, `notifications`, `adapters/llm`, `adapters/storage`, `adapters/printer`, `adapters/cash-drawer`, `adapters/whatsapp`, `common`. (WhatsApp se envía automáticamente desde `NotificationService` via `WhatsAppProvider` + `OpenWaWhatsAppAdapter`/`MockWhatsAppAdapter`. El endpoint `POST /sales/:id/whatsapp-clicked` fue **eliminado** en v2.)

**Dominios eliminados en v2:** `adapters/maps` (Mapbox/geocoding). **No existen más.** `delivery` nunca se creó y está descartado.

**Reglas backend:**
- ❌ NUNCA `PrismaService` en controller. Solo en service.
- ❌ NUNCA lógica de negocio en controller.
- ❌ NUNCA acceder a entidades de otro dominio directamente con Prisma — pedirle al `<X>Service` inyectado. **Excepción documentada:** los servicios **agregadores de reportes/finanzas** (`reports/*`, `treasury`) leen tablas de varios dominios en una sola pasada (P&G, COGS FIFO cronológico, reconciliación, dashboard). Son read-only y por naturaleza cross-entidad; envolver cada lectura en su `<X>Service` agregaría N llamadas sin valor. Estos módulos PUEDEN usar Prisma cross-dominio para LECTURA; las ESCRITURAS siguen yendo por el service dueño.
- ❌ NUNCA mezclar adapters externos con lógica de dominio (van en `apps/api/src/adapters/<provider>/` detrás de interfaces de `@pos-tercos/domain`).
- ✅ SIEMPRE validar input con Zod en controller (pipe propio).
- ✅ SIEMPRE retornar DTOs explícitos, nunca entidades Prisma crudas.
- ✅ SIEMPRE registrar acciones sensibles vía `AuditService.log(...)` desde el service.
- ✅ Tests en `.spec.ts` happy + edge cases.
- ✅ **Fechas (convención 2026-07-09, `common/local-dates.ts`)**: columnas timestamp (`paidAt`, …) se comparan contra ventanas en hora LOCAL (`getBusinessMonthWindow`/`parseDateRange`); columnas fecha-solo (`@db.Date`/`parseYmd` = medianoche UTC: `hireDate`, `workDate`, `periodStart` nómina, `startedAt` costos fijos, `activeFrom/To` promos, `anchorDate`) se comparan contra `utcDateOfLocalDay(...)`. Serializar un instante local a YYYY-MM-DD SIEMPRE con `ymdLocal` — NUNCA `toISOString().slice(0,10)` (en Bogotá corre el fin de mes al día 1 del mes siguiente). Fecha elegida por el usuario vs timestamps → `localMidnightOfYmd`. **La OPERACIÓN de la caja usa día de NEGOCIO (corte 4 am, `startOfBusinessDay` en domain — ver §7.v14); la atribución contable de ventas sigue en día calendario.**

### Frontend (`apps/<next>`) — feature-based

```
apps/<app>/src/
├── app/                # Pages thin. Composición de features. SIN lógica.
├── features/<feature>/
│   ├── components/
│   ├── hooks/
│   ├── api/            # fetch wrappers tipados (Zod parse)
│   ├── server.ts       # helpers SSR (cookies + serverFetchJson)
│   └── index.ts        # barrel
└── lib/                # utilidades transversales (api-server, auth-config)
```

**Reglas frontend:**
- ❌ NUNCA `fetch()` directo en componente — siempre por `features/<x>/api/`.
- ❌ NUNCA `'use client'` sin necesidad real. Server Components por defecto.
- ❌ NUNCA importar de `app/<route>/...` desde otro lugar.
- ❌ NUNCA importar de un feature ajeno sin pasar por su `index.ts`.
- ✅ SIEMPRE componentes <200 líneas. Si crece, partir.
- ✅ SIEMPRE importar tipos de `@pos-tercos/types` cuando hay contrato compartido.

### Textos que ve el usuario (copy)

- **Español neutro, con TUTEO. Nunca voseo.** "Vuelve a intentar", no "Volvé";
  "no tienes permiso", no "no tenés". La app está escrita así (150 usos contra
  2 al momento de fijar la regla) y mezclar las dos formas se nota. La regla ya
  estaba, pero enterrada dentro de un prompt del LLM
  (`packages/domain/src/llm/prompt.ts`) — por eso se coló voseo más de una vez.
- **Un mensaje de error le dice a la persona QUÉ pasó y QUÉ hacer.** Nada de
  nombres de excepción, códigos, rutas de la API ni UUIDs. Si el texto solo lo
  entiende quien programó, está mal.
- Los mensajes que van a **logs y a metadata de auditoría** son la excepción:
  ahí sí queremos el error crudo, completo y en el idioma que venga.
- La red de seguridad es `mensajeDeError` (`packages/ui/src/lib/error-message.ts`):
  deja pasar los mensajes del negocio y reemplaza los técnicos. Los helpers
  `getErrorMessage` de cada app delegan ahí — no escribir uno nuevo.

### Naming

- Filenames: `kebab-case` (`sales.service.ts`, `expand-recipe.ts`).
- Components React: `PascalCase` archivo y export (`SalesPanel.tsx`).
- Functions/vars: `camelCase`. Constantes top-level: `SCREAMING_SNAKE`.
- Zod schemas: sufijo `Schema`. Tipos inferidos: sin sufijo.
- Servicios NestJS: sufijo `Service`. Controllers: sufijo `Controller`.

### Forbidden globalmente

- ❌ Funciones >50 líneas. Refactor obligatorio.
- ❌ `utils.ts` basurero — utils con nombre específico al dominio.
- ❌ Importaciones cíclicas entre packages.
- ❌ "God modules" (+5 controllers o +10 services).
- ❌ Estado global compartido entre features (Zustand store gigante).
- ❌ `any` sin justificación documentada.
- ❌ Magic numbers — constantes con nombre.

### ⚠️ NUNCA correr `pnpm build` con `pnpm dev` levantado

`next build` y `next dev` escriben en el MISMO `.next`. Compilar producción con
el dev corriendo deja ese directorio mezclado y la app empieza a fallar con
`Loading chunk app/(...)/page failed` — el chunk cliente no existe— aunque el
código esté perfecto. Cuesta media hora entender que el problema no era la app.

Desde 2026-07-25 hay un guard: `pnpm build` corre `scripts/assert-no-dev-server.mjs`
y falla si alguno de los puertos de dev (3000/3004/3005/3006) está escuchando.
Escape para CI o casos deliberados: `ALLOW_BUILD_WITH_DEV=1 pnpm build`.

Si ya te pasó: pará el dev, `rm -rf apps/<app>/.next` y volvé a levantar.

### Validar antes de cada commit

```bash
pnpm lint         # eslint clean
pnpm typecheck    # tsc clean (12/12 packages)
pnpm test         # cuando haya tests
```

---

## 4. Decisiones arquitectónicas críticas (NO violar sin discutir)

### 4.1 Stockables polimórficos (FASE 4 refactor)

`InventoryMovement`, `InvoiceItem` y `SupplierProduct` apuntan a **INGREDIENT o PRODUCT** vía:
- `entity_type` enum `StockableType { INGREDIENT, PRODUCT }`
- `ingredient_id` xor `product_id` (CHECK constraint: exactamente uno NOT NULL coherente con entity_type)

Razón: insumos y productos `directResale=true` (ej. botellas de gaseosa, snacks) consumen el mismo lifecycle de stock. Forzar todo como `Ingredient` rompía coherencia ("Coca Cola 600ml" no es un ingrediente).

**API y UI lo exponen unificado** vía `StockableSchema` (mismo shape, distinguidos por `type`) en `packages/types/src/inventory.ts`.

### 4.2 Costo vs precio de venta (FASE 4 fix)

- `Product.basePrice` = precio de **VENTA** al cliente. Lo define el dueño.
- `Product.lastUnitCost` (+ `lastUnitCostDate`) = costo histórico **auto-actualizado** al confirmar facturas. Está en `unit_purchase` (ej. $/caja).
- `SupplierProduct.lastUnitPrice` = último precio que ese proveedor cobró por ese item.
- En `InvoiceItemRow` (admin), el `unitPrice` de la factura **NUNCA prefilea** `basePrice`. Banner amber explícito + cálculo de margen en vivo cuando el dueño escribe `basePrice`.

### 4.3 Recetas — árbol polimórfico

`recipe_edges` con XOR `parent_product_id` xor `parent_subproduct_id` y XOR `child_ingredient_id` xor `child_subproduct_id`. Permite:
- Producto → ingredientes y/o subproductos
- Subproducto → ingredientes y/o subproductos (anidación)

**`expandRecipe`** en `@pos-tercos/domain`:
- Pura, sin IO.
- Detección de ciclos (`RecipeCycleError`) + `MAX_DEPTH = 32`.
- Aplica `quantityNeta / (1 - mermaPct) / yield` recursivamente.
- Retorna `Map<ingredientId, totalQuantityInUnitRecipe>`.

### 4.4 Insert-only enforcement (FASE 3)

`inventory_movements` y `audit_log` tienen trigger Postgres `reject_update_delete()` que bloquea UPDATE/DELETE con error `Table % is insert-only`. Además `inventory_movements` tiene CHECK `delta != 0`.

Todo cambio retroactivo se hace por **movement compensatorio**, nunca editando.

### 4.5 LLM strategy (FASE 4)

```
@pos-tercos/domain/llm/llm-provider.ts    # interface LLMProvider + ExtractedInvoice tipo
apps/api/src/adapters/llm/
├── anthropic.adapter.ts                  # claude-haiku-4-5 vision
├── openai.adapter.ts                     # gpt-4o-mini vision
├── llm.service.ts                        # strategy primary+fallback (LLM_PROVIDER env)
└── llm.module.ts                         # @Global()
```

- `ExtractedInvoiceSchema` requiere `items: []` y `warnings: []` siempre (los adapters rellenan defaults antes del Zod parse).
- Adapter strip de code-fences (` ```json `) antes de parsear.
- `LLM_PROVIDER=anthropic|openai` controla preferencia. Si falla, intenta el otro.

### 4.6 MIME magic-byte detection (FASE 4 fix)

`apps/api/src/common/image-mime.ts → detectImageMime(buffer)` lee primeros 12 bytes para detectar PNG/JPEG/GIF/WebP. **NUNCA** se confía en `file.mimetype` del header — usuarios suben `.jpg` que en realidad son PNG y Anthropic rechaza el `media_type` incorrecto.

### 4.7 Fuzzy matching (FASE 4)

`@pos-tercos/domain/matching/similarity.ts`:
- `similarity(a, b)` — Jaccard de tokens + boost 0.85 por substring.
- `bestMatch(query, candidates, getName, threshold=0.4)` — devuelve `{candidate, score}` o null.

Usado en `InvoiceConfirmModal` para sugerir el `Stockable` correcto a cada `InvoiceItem` extraído por la IA.

### 4.8 Storage adapter

`StorageProvider` interface en `@pos-tercos/domain`:
- `LocalFilesystemStorageAdapter` en dev → `./tmp/uploads/invoices/{uuid}.{ext}`
- En prod se reemplaza por `R2StorageAdapter` (FASE 15.B).

Inyectado vía token `STORAGE_PROVIDER` en `StorageModule.@Global()`.

### 4.9 Build pipeline

- Cambios en `packages/types` o `packages/domain` requieren `pnpm -F <pkg> build` (o el `^build` lo gatilla turbo).
- `apps/api` levanta en puerto `3001`. `apps/admin` en `3004`. Ambos vía `pnpm dev`.
- En `next.config.ts` rewrites: `/api/* → http://localhost:3001/*` para que el admin cliente pegue cookies httpOnly.

### 4.10 WhatsApp automático vía OpenWA (decisión 2026-05-22, reorientación v2)

> **ACTUALIZACIÓN 2026-07-05 — KAPSO (Cloud API oficial de Meta) reemplaza a OpenWA; código COMPLETO (Fases A+B).** El envío va por Kapso (Meta Business Partner, su API espeja la Cloud API) para eliminar el riesgo de baneo de OpenWA. Mismo puerto `WhatsAppProvider` (+ `sendTemplate?` opcional): factory por prioridad `KAPSO_*` → `OPENWA_*` → mock, con **fail-fast al boot si la config queda parcial**. Templates business-initiated en `packages/domain/src/whatsapp/templates.ts` (5: los 4 stages del cliente + `alerta_negocio` del dueño; `sanitizeTemplateParam` aplana saltos de línea que Meta rechaza en variables) — se activan con `WHATSAPP_TEMPLATES_ENABLED=true` + `WHATSAPP_TEMPLATE_LANG` (apagado = texto libre → sandbox/dev/OpenWA intactos). **Para el go-live solo falta lo operativo** (chip +57 dedicado, registrar número y 5 templates, env vars) — derrotero en `kapso-setup.md`. Lo de abajo (stages, idempotencia por flags `notified_*`, tabla `whatsapp_messages`) sigue vigente sin cambios.
>
> **ATENCIÓN — Esta sección reemplaza completamente la decisión anterior de wa.me (2026-05-04).** El flujo wa.me manual (FASE 9 en `main`) fue descartado y reemplazado por envío automático desde el backend.

**Arquitectura actual (commit `e739ef2`):**

```
@pos-tercos/domain/whatsapp/
├── whatsapp-provider.ts      # interface WhatsAppProvider { sendText(phone, text) }
├── notification-messages.ts  # buildNotificationMessage(stage, snapshot, opts)
└── index.ts

apps/api/src/adapters/whatsapp/
├── openwa.adapter.ts          # OpenWaWhatsAppAdapter — HTTP a OpenWA self-hosted
├── mock.adapter.ts            # MockWhatsAppAdapter — loggea, no envía (dev sin OPENWA_*)
└── whatsapp.module.ts         # @Global(), factory lazy: OPENWA_* presentes → real, si no → mock

apps/api/src/notifications/
├── notification.service.ts    # NotificationService — idempotente, fire-and-forget
└── notification.module.ts     # importa WhatsAppModule, PrismaModule
```

**Flujo automático (3 notificaciones, solo WEB_PICKUP):**

| Stage | `notified_*` flag en Sale | Trigger | Mensaje |
|---|---|---|---|
| `payment_instructions` | `notified_payment_instructions` | `WebOrdersService.create` (al crear el pedido web) | Instrucciones de pago Nequi/transfer + "enviá comprobante" |
| `payment_received` | `notified_payment_received` | `SalesService.confirmPayment` | "Pago verificado, ya en preparación" |
| `pickup_ready` | `notified_ready_for_pickup` | `SalesService.markWebReady` (`POST /sales/:id/mark-ready`, cajero "Marcar listo") | "Listo para retirar" + dirección |
| `canceled` | `notified_canceled` | `SalesService.cancelWebOrder` (cajero rechaza) | "Tu pedido fue cancelado" |

**Reglas duras:**
- ✅ **Idempotente por flags**: si el flag `notified_*` ya está en `true` para ese stage, `NotificationService.notify` no envía de nuevo (previene doble-envío en reintentos).
- ✅ **Fire-and-forget**: un fallo de WhatsApp NUNCA revierte la transición de negocio. El caller usa `void this.notifications.notify(...)`.
- ✅ **Solo WEB_PICKUP**: COUNTER no tiene notificaciones. El servicio revisa `sale.type !== 'WEB_PICKUP'` y retorna sin enviar.
- ✅ **Persiste en `whatsapp_messages`**: cada envío (exitoso o fallido) queda registrado en la tabla con `status: 'sent' | 'failed'`.
- ✅ **MockAdapter en dev**: sin las 3 vars `OPENWA_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID`, el módulo instancia `MockWhatsAppAdapter` que loggea el mensaje sin enviarlo. Dev funciona sin OpenWA.
- ❌ **`POST /sales/:id/whatsapp-clicked` ELIMINADO** — era del flujo wa.me manual y ya no existe.
- ❌ **`POST /sales/:id/accept` ELIMINADO** (2026-05-22) — el paso de "aceptar para enviar instrucciones" se eliminó. Las instrucciones de pago ahora salen automáticamente al **crear** el pedido (`WebOrdersService.create`). El cajero solo tiene una acción: **confirmar el pago** cuando valida el comprobante (`POST /sales/:id/confirm-payment`).
- ❌ **wa.me deep links en el frontend ELIMINADOS** — POS y web ya no abren pestañas de WhatsApp.
- ❌ **No existe `WEB_DELIVERY`** — el campo de dirección y los mensajes de delivery fueron eliminados junto con el módulo Mapbox.

**Variables de entorno (OpenWA):**
- `OPENWA_URL` — URL del gateway OpenWA self-hosted (ej. `http://localhost:3000`)
- `OPENWA_API_KEY` — API key del gateway
- `OPENWA_SESSION_ID` — ID de sesión (ej. `tercos`)
- `BUSINESS_NAME` — Nombre del negocio en los mensajes (server-side, no `NEXT_PUBLIC_`)
- `BUSINESS_ADDRESS_SHORT` — Dirección corta en mensaje de "listo para retirar"
- `PAYMENT_INSTRUCTIONS_NEQUI` / `PAYMENT_INSTRUCTIONS_TRANSFER` — Textos que van en el mensaje de instrucciones de pago

**Setup OpenWA:** ver `openwa-setup.md` en raíz. **Cómo probar flujo completo:** ver `probar-backend-sin-apps.md`.

---

## 5. Schema DB (44 modelos + 19 enums + 1 sequence)

> **Conteo real a 2026-06-26 (auditoría): 44 models / 19 enums.** La lista numerada de abajo quedó en la v2 (30/12) y NO refleja las tablas agregadas después: `stock_counts`, `sale_payments`, `payment_method_settings`, `display_slides`, `display_tracks`, `fixed_costs` + `fixed_cost_payments`, el módulo de nómina (`payroll_days` / `payroll_adjustments` / `payroll_payments`, que reemplazaron `worker_attendance` / `worker_commissions`), y la capa financiera reciente (tesorería, cortesías, payables, web-hero). Columnas nuevas no listadas: `products.preparation_steps` + `subproducts.preparation_steps` (biblia), `sales`/`shifts` varios (tips, arqueo digital). Enums: `PaymentMethod` ganó `CARD`; `PayType` reemplazó `WorkerCommissionType`. ✅ El rol `ADMIN_FINANCIERO` que se citaba como deuda YA NO se referencia en código (0 ocurrencias); el enum `UserRole` es coherente.
>
> Actualizado en reorientación v2 (2026-05-22). Eliminados: `RepartidorAvailability`, `WEB_DELIVERY` de `SaleType`, 5 estados de delivery de `SaleStatus`. Agregada: tabla `whatsapp_messages`.
>
> **Cajero v2.1 (2026-05-23) — ver §7.v3.** Nuevas: tabla `cash_movements`, enum `CashMovementType`. Columnas nuevas: `products.sold_out`, `sales.void_reason`, `shifts.cash_count_breakdown`. Migraciones `20260522190000_product_sold_out`, `20260523120000_sale_void_reason`, `20260523150000_cash_movements_and_arqueo`.

### Enums Prisma
- `UserRole` — CAJERO, COCINERO, ADMIN_OPERATIVO, DUENO, TRABAJADOR (sin REPARTIDOR)
- `InventoryMovementType` — PURCHASE, SALE, MANUAL_ADJUSTMENT, WASTE, INITIAL
- `StockableType` — INGREDIENT, PRODUCT
- `InvoiceStatus` — PENDING_REVIEW, CONFIRMED, REJECTED
- `SaleType` — COUNTER, WEB_PICKUP (sin WEB_DELIVERY)
- `SaleStatus` — PENDIENTE_PAGO, PAGADO, EN_PREPARACION, LISTO_DESPACHO, ENTREGADO, CANCELADO_NO_PAGO, CANCELADO_SIN_REEMBOLSO, VOID (sin ASIGNADO, EN_RUTA, INTENTO_FALLIDO, DEVUELTO, EN_DISPUTA)
- `PaymentMethod` — CASH, NEQUI, DAVIPLATA, QR_BANCOLOMBIA, TRANSFER
- `CashMovementType` — IN, OUT (movimientos de efectivo del turno, v2.1)
- `ShiftStatus` — OPEN, CLOSED, RECONCILED
- `PromotionType` — PERCENT_OFF, BOGO, FIXED_OFF, COMBO_OFF (4 tipos implementados)
- `PurchaseSuggestionStatus` — PENDING, EVALUATED, ACCEPTED, REJECTED, STALE
- `WorkerCommissionType` — PERCENT_OF_SHIFT, FIXED_PER_SALE

### Sequences
- `receipt_seq` — monotónica. **Nota:** el schema actual usa `@default(autoincrement())` en `sales.receipt_number` (Prisma drift con `nextval`). Saltos detectables vía cron.

### Tablas
1. `users` — sin campo `repartidor_*`. Solo `role` enum sin REPARTIDOR.
2. `refresh_tokens`
3. `products` — con `direct_resale`, `unit_purchase`, `unit_stock`, `conversion_factor`, `threshold_min`, `last_unit_cost`, `last_unit_cost_date`, `is_combo`, `combo_price`
4. `product_sizes`
5. `product_modifiers`
6. `combo_components`
7. `subproducts` — `yield`, `unit`
8. `ingredients` — `unit_purchase`, `unit_recipe`, `conversion_factor`, `threshold_min`
9. `recipe_edges` — polimórfico parent/child
10. `inventory_movements` — polimórfico (entity_type + ingredient_id xor product_id), insert-only
11. `audit_log` — insert-only
12. `suppliers`
13. `supplier_products` — polimórfico, last_unit_price + currency + last_seen
14. `invoices` — supplier_name, invoice_number, total, iva, status, image_url, ai_model_used, raw_extraction (JSON), uploaded_by, confirmed_by
15. `invoice_items` — polimórfico, description_raw + matched entity
16. `sales` — receipt_number (autoincrement), type (COUNTER|WEB_PICKUP), status, `turn_number` (**nullable** — se asigna al pagar; secuencia diaria única compartida, ver turnos v2), `ready_at` (cocina marca LISTO_DESPACHO; ordena la cola del cajero), `called_at` (cajero llama el turno a pantalla), customer_name, customer_phone, customer_nit, totals, payment, cashier, shift, idempotency_key UNIQUE. Flags idempotencia WhatsApp: `notified_payment_instructions`, `notified_payment_received`, `notified_ready_for_pickup`, `notified_canceled`. Sin campos de delivery.
17. `sale_items` — product_id (no polimórfico), size_id NULL, modifiers_json snapshot, applied_promotion_id, line_subtotal/discount/total con CHECK
18. `sale_status_log` — insert-only via trigger; trazabilidad de cambios de status
19. `shifts` — apertura + cierre completos
20. `promotions` — `type` enum + `discount_pct` (NULL para FIXED/BOGO) + `discount_fixed` + `bogo_buy_qty` + `bogo_get_qty` + 4 CHECK constraints per-type defensivos
21. `promotion_products` — N:M, PRIMARY KEY composite
22. `idempotency_keys` — cache de respuestas para POSTs idempotentes, TTL 7d
23. `approval_pins` — PIN hash por usuario; trigger valida que role IN (ADMIN_OPERATIVO, DUENO)
24. `purchase_suggestions` — polimórfico (entity_type + ingredient_id xor product_id), snapshot stock/threshold/qty/cost, `llm_rationale` + `llm_model` + `llm_evaluated_at`, status + resolved_by/at/note
25. `worker_attendance` — userId + checkIn + checkOut nullable + hoursWorked Decimal calculado, CHECK checkOut > checkIn
26. `worker_commissions` — userId + type enum + percent / fixedAmount + appliedAt, histórico inmutable. CHECK per-type
27. `payment_reconciliations` — snapshot del módulo FASE 11.E con counts + reportJson completo + importedById
28. `whatsapp_messages` — auditoría de envíos OpenWA: saleId, stage, toPhone, body, status (`sent`|`failed`), providerMessageId, error, createdAt
29. `_prisma_migrations`

---

## 6. API surface vigente

### Auth (FASE 1)
- `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`

### Catálogo (FASE 2)
- `GET/POST/PATCH/DELETE /ingredients`
- `GET/POST/PATCH/DELETE /subproducts`
- `GET/POST/PATCH/DELETE /products`
- `GET/PUT /products/:id/recipe`
- `GET/PUT /subproducts/:id/recipe`
- `GET /products/:id/expanded-cost`

### Inventario + audit (FASE 3)
- `GET /inventory/stock` — devuelve `Stockable[]` (insumos + productos direct-resale)
- `GET /inventory/stock/:type/:id`
- `GET /inventory/movements` — filtros `entity_type`, `ingredient_id`, `product_id`, `type`
- `POST /inventory/movements` — admin/dueño, polimórfico
- `GET /audit` — solo Dueño

### Suppliers + invoices (FASE 4)
- `GET/POST/PATCH/DELETE /suppliers`
- `POST /invoices/upload-photo` (Multer, mime check, 10MB) → llama LLM → guarda draft `PENDING_REVIEW`
- `POST /invoices/from-clone` — admin: clona invoice CONFIRMED como draft PENDING_REVIEW (mismos supplier + items, sin total/iva). Audit log con `stage=cloned + sourceInvoiceId`.
- `GET /invoices/:id/raw-extraction` — devuelve `ExtractedInvoice` cruda (o sintética para clones) usada por `/invoices/[id]/edit`.
- `POST /invoices/:id/confirm` — atómico: replace items + crear `inventory_movements PURCHASE` polimórficos + upsert `supplier_products` + actualizar `Product.lastUnitCost`
- `POST /invoices/:id/reject`
- `GET /invoices`, `GET /invoices/:id`

### Pendiente FASE 4
_(ninguno — FASE 4 cerrada)_

### KDS + Pantalla Pública (FASE 6)
- `GET /kds/orders [cocinero]` — cola PAGADO + EN_PREPARACION ordenado por paidAt asc
- `POST /kds/orders/:id/start [cocinero]` — PAGADO → EN_PREPARACION
- `POST /kds/orders/:id/ready [cocinero]` — EN_PREPARACION → LISTO_DESPACHO
- `WS /ws/kds` (socket.io, namespace `/ws/kds`, room `kitchen.queue`) — auth handshake (auth.token | Authorization: Bearer | cookie pos_access). Eventos: `order.created`, `order.status.changed` con payload `KdsEvent { event, sale, emittedAt }`
- `GET /public-display/state` — `@Public()`, snapshot `{ currentTurn, callSeq, asOf }` del turnero (turnos v2, ver más abajo). `currentTurn` nullable; `callSeq` monotónico para re-flash.
- `GET /public-display/stream` — `@Public()`, SSE con NestJS `@Sse()`. Reconnect automático nativo del browser (`EventSource`)
- `GET /public-display/ready-to-call [cajero]` — cola "listos por llamar" (LISTO_DESPACHO del día, COUNTER+WEB_PICKUP, FIFO por `ready_at`).
- `POST /public-display/call/:saleId [cajero]` — llama/re-llama ese turno a la pantalla (set `called_at` + `currentTurn`).
- `POST /public-display/call-manual [cajero]` — body `{turn}` — llamado de número arbitrario (corrección de desfase).
- `POST /public-display/deliver/:saleId [cajero]` — marca ENTREGADO → sale de la cola.
- `POST /public-display/turn/reset [cajero]` — limpia la pantalla.

> **Turnos v2 (2026-05-22) — supersede §FASE 6.B.** El turnero ya NO usa `current/next` ni un contador manual `+1`. Modelo actual: el `turn_number` se asigna **al pagar** (`confirmPayment`), como **secuencia diaria única compartida** COUNTER+WEB_PICKUP (nullable hasta el pago; los web abandonados no gastan número). El recibo imprime "TU TURNO: N". La pantalla pública muestra **un solo número** con avance **manual** del cajero, alimentado por la **cola de listos** (la cocina marca LISTO_DESPACHO → `ready_at` + `notify`). El cajero llama desde el POS (`features/turn` → `TurnAction`). Flash+campana se disparan por `callSeq` (re-llamar el mismo número también avisa). Migración `20260522170000_turn_numbering_and_call_queue` (turn_number nullable + `ready_at` + `called_at`). **Nota deploy:** el reset diario usa hora local del server → setear `TZ=America/Bogota` en Railway.

### Web pública pedidos (FASE 7 — solo WEB_PICKUP)
- `GET /web/menu` — `@Public()`, Throttle 60/60s. `PublicMenuResponse {products, categories, asOf}`. Subset SAFE del producto (sin `lastUnitCost`/`thresholdMin`/`directResale`)
- `POST /web/orders` — `@Public()`, Throttle 30/60s. `CreateWebOrder {type WEB_PICKUP, items, customerName, customerPhone (E.164 +57XXXXXXXXXX), notes?}`. Header `Idempotency-Key` opcional. Retorna `{order, token, tokenExpiresAt, paymentInstructions}`. Reusa `SalesService.create`. **Dispara `notifications.notify(id, 'payment_instructions')` automáticamente** (el cliente recibe las instrucciones de pago apenas crea el pedido). No acepta `WEB_DELIVERY` ni `deliveryAddress` (eliminados en v2).
- `GET /web/orders/:id?token=` — `@Public()`, Throttle 120/60s. `PublicWebOrder` (subset sin paymentMethod/cashier/shift/idempotencyKey). Token HMAC SHA256, TTL 24h.
- `WS /ws/pos` (socket.io, namespace `/ws/pos`, room `pos.web-orders`) — auth tri-modal idéntica a `/ws/kds`. Role gate `CashierAccess`. Eventos: `web-order.created`, `web-order.cancelled`.
- Confirmación de pago: `POST /sales/:id/confirm-payment` — acción del cajero cuando valida el comprobante. `SalesService.confirmPayment` es **TOCTOU-safe** (update condicionado por status dentro de la tx → no doble-cobro), re-valida monto exacto + doble verificación para pagos digitales, **asocia el turno+cajero** a las ventas WEB_PICKUP (entran al cierre de caja), notifica `payment_received` y manda a cocina.
- `POST /sales/:id/cancel` — `CashierAccess()`. El cajero rechaza un pedido web `PENDIENTE_PAGO` que nunca se pagó → `CANCELADO_NO_PAGO` + `notifications.notify(id, 'canceled')`. No revierte stock (nunca se descontó).
- **Eliminado:** `POST /sales/:id/accept` — el paso de "aceptar para enviar instrucciones" se quitó (las instrucciones salen al crear el pedido).
- **Eliminado:** `POST /web/orders/:id/mark-paid` — deprecated, no se llama desde ninguna UI.

### RRHH (FASE 14.B)
- `GET /workers/users` — Admin/Dueño. Lista candidatos a registrar.
- `GET /workers/attendance[?user_id=&from=&to=&only_open=true&limit=]` — Admin/Dueño.
- `POST /workers/:userId/check-in` body `{at?, notes?}` — Admin/Dueño. Rechaza si ya hay turno abierto.
- `POST /workers/attendance/:id/check-out` body `{at?, notes?}` — Admin/Dueño. Calcula `hoursWorked`.
- `GET /workers/commissions[?user_id=]` — Admin/Dueño.
- `POST /workers/:userId/commission` body `CreateCommission` — Admin/Dueño. Histórico inmutable: cada cambio crea fila nueva.
- `GET /workers/payroll-period?from=&to=` — Admin/Dueño. Agrupa por user con totalHours + activeCommission + estimatedCommission.

### Persistencia reconciliación (FASE 14.D)
- `POST /reports/payment-reconciliation/import?source=&save=true` — Dueño-only. `save=true` persiste el reporte.
- `GET /reports/payment-reconciliation/history[?source=&limit=]` — Dueño-only.
- `GET /reports/payment-reconciliation/history/:id` — Dueño-only. Detalle con rows.

### Reportes y Dashboard (FASE 13)
- `GET /reports/dashboard` — Admin/Dueño. Resumen del día (revenue + WoW% + counts en vivo).
- `GET /reports/sales-summary?from=&to=&granularity=daily|hourly` — Admin/Dueño. Serie temporal + breakdowns por type/method.
- `GET /reports/top-products?from=&to=&limit=` — Admin/Dueño. Ranking con costo/margen estimados.
- `GET /reports/hour-heatmap?from=&to=` — Admin/Dueño. Matriz dow×hour (default 30d).
- `GET /reports/whatsapp-metrics?from=&to=` — Admin/Dueño. Cobertura por stage desde audit `WHATSAPP_LINK_OPENED`.
- `GET /reports/suggestions-metrics?from=&to=` — Admin/Dueño. Counts por status + acceptedEstTotal.
- Default range: 7 días. Heatmap 30. parseDateRange acepta YYYY-MM-DD.

### WhatsApp automático (v2 — reemplaza FASE 9 wa.me)
- **NO existe** `POST /sales/:id/whatsapp-clicked` — eliminado en v2.
- Las 3 notificaciones se disparan automáticamente desde el backend (ver sec 4.10). Métricas de cobertura quedan en tabla `whatsapp_messages` (`status='sent'`), no en `audit_log`.
- `GET /reports/whatsapp-metrics` ✅ ya lee de `whatsapp_messages` (la "deuda menor" de leer del audit `WHATSAPP_LINK_OPENED` está cerrada — ver `sales-reports.service.ts`).

### Promociones (FASE 5.C + 12.B + canal 2026-07-09)
- **Canal por promo** (`promotions.channel`, enum `PromotionChannel BOTH|POS|WEB`, default BOTH — migración `20260709120000_promotion_channel`): el dueño define dónde aplica cada promo (caja, web o ambos) desde el form del admin ("Dónde aplica", editable como campo meta). `loadActiveAt(at, channel)` filtra server-side (COUNTER→POS, WEB_PICKUP→WEB; también en `editItems`). El POS lista con `?channel=POS`. `GET /web/menu` expone `promotions[]` (subset SAFE `PublicMenuPromotion`, solo WEB/BOTH) y la web muestra badge + precio tachado en el menú y descuento en carrito/checkout client-side con el mismo motor de domain (`getPromoBadge`/`applyPromotion`; feature `apps/web/src/features/promotions/` hidratada por `PromotionsHydrator`). El total autoritativo sigue siendo del backend al crear el pedido. E2E `promotion-channels` (6 casos).
- `GET /promotions[?only_active=true&channel=POS|WEB]` — Cajero+ leen para tachados POS; Admin/Dueño escriben.
- `GET /promotions/:id` — Cajero+
- `POST /promotions` — Admin/Dueño. Body `CreatePromotion` validado por `superRefine` per-type (PERCENT_OFF, FIXED_OFF, BOGO, COMBO_OFF). CHECK constraints DB defensivos (`chk_promo_pct/fixed/bogo/combo`).
- `PATCH /promotions/:id` — Admin/Dueño. Solo permite cambiar campos meta (name, days, time, dates, isActive, productIds, channel). Campos per-tipo son inmutables.
- `DELETE /promotions/:id` — Admin/Dueño. Soft delete (isActive=false).

### Sugerencias de compra (FASE 12.C-12.D)
- `GET /purchase-suggestions[?status=&limit=]` — Admin/Dueño. `status` acepta CSV (`PENDING,EVALUATED`).
- `GET /purchase-suggestions/:id` — Admin/Dueño.
- `POST /purchase-suggestions/:id/accept` — Admin/Dueño. Body `{note?: string}`. Solo desde PENDING/EVALUATED.
- `POST /purchase-suggestions/:id/reject` — Admin/Dueño. Body `{note?: string}`.
- `POST /purchase-suggestions/:id/evaluate` — Dueño-only. LLM (Anthropic Haiku 4.5 primary, OpenAI fallback) escribe `llmRationale` + `llmModel`. Cuesta ~$0.0001/eval.
- `POST /purchase-suggestions/admin/scan` — Dueño-only. Trigger manual del scan horario.
- `POST /purchase-suggestions/admin/evaluate-all-pending` — Dueño-only. Batch sobre PENDING.
- `GET /purchase-suggestions/:id/suppliers` — Admin/Dueño. Proveedores que ya vendieron ese item (el más reciente marcado `isLast`).
- `POST /purchase-suggestions/:id/supplier-order/preview` — Admin/Dueño. Body `SendToSupplier {supplierId, quantity?, note?}` → `SupplierOrderLink {url, messagePlain, phone, …}`. **Read-only**: arma el texto del pedido y el link `wa.me`, no cambia nada.
- `POST /purchase-suggestions/:id/supplier-order` — Admin/Dueño. Mismo body; marca la sugerencia ACCEPTED + audit `PURCHASE_SUGGESTION_SENT_SUPPLIER` (`metadata.channel='wa_link'` + el mensaje). **Reemplaza a `POST /:id/send-to-supplier`** (eliminado, ver §7.v19).
- Cron `EVERY_HOUR`: detecta low-stock + crea PENDING + marca STALE las que se repusieron.

### Cierre de caja + Anti-fraude (FASE 11)
- `POST /shifts/:id/close [cajero]` — body `{countedCash, notes?}`. Calcula `expectedCash = openingCash + sum(sales CASH PAGADOS+)` y `difference = counted - expected`. Audit `SHIFT_CLOSED` siempre; `SHIFT_DISCREPANCY_DETECTED` adicional si `|diff| >= $5.000`. Solo el cajero dueño del turno puede cerrarlo.
- `POST /approvals/pin [admin/dueño]` (FASE 11.C: cambió de OnlyDueno a AdminAccess) — cada user con rol cambia su propio PIN. Body `{pin: 6 dígitos}`.
- `GET /reports/anomalies [dueño]` — `CashierAnomalies[]` con baseline (avg+σ) y flags por shift más reciente cuando métrica > avg + 2σ. Métricas trackeadas: `|difference|`, `voidCount`, `noSaleCount`. Necesita ≥5 shifts de baseline; menos → `baseline=null`.
- `POST /reports/payment-reconciliation/import?source=NEQUI_CSV|BANCOLOMBIA_CSV [dueño]` multipart `file` — parser CSV minimalista (cols `fecha,monto,referencia`) + greedy match contra sales digitales por monto + fecha ±24h. Devuelve `ReconciliationReport {summary, rows}` con flags `matched|unmatched_csv|unmatched_sale`. Stateless por ahora (persistencia diferida a FASE 14).

---

## 7. Admin UI vigente

### Rutas

```
/login                                   # FASE 1
/unauthorized
/                                        # dashboard + 4 stat cards
/ingredients                             # lista + new + [id]
/subproducts                             # lista + new + [id]
/products                                # lista + new + [id]
/products/[id]/recipe                    # editor de receta + expanded-cost
/subproducts/[id]/recipe
/inventory                               # tabla unificada Stockable[]
/inventory/[type]/[id]/adjust            # MANUAL_ADJUSTMENT / WASTE / INITIAL
/inventory/movements                     # tabla con filtros
/invoices                                # lista
/invoices/new                            # uploader + IA extract + InvoiceConfirmModal
/invoices/[id]                           # detalle (botón "Continuar" si PENDING / "Clonar" si CONFIRMED)
/invoices/[id]/edit                      # reabre modal sobre draft existente (resume + clone targets)
/suppliers                               # lista + new + [id]
/promotions                              # lista + new + [id] (FASE 12.B)
/purchase-suggestions                    # lista + tabs filtro + scan + evaluar (FASE 12.E)
/purchase-suggestions/[id]               # detalle con rationale IA + accept/reject
/reports/sales                           # serie + breakdowns (FASE 13.C)
/reports/products                        # top productos con margen (FASE 13.D)
/reports/operations                      # WhatsApp + IA + heatmap (FASE 13.E)
/reports/anomalies                       # 2σ histórico personal (FASE 11.D)
/reports/reconciliation                  # CSV match + histórico (FASE 11.E + 14.D)
/reports/reconciliation/history/[id]     # detalle de report guardado (FASE 14.D)
/workers/attendance                      # asistencia trabajadores (FASE 14.C)
/workers/commissions                     # config comisiones (FASE 14.C)
/workers/payroll                         # payroll del período (FASE 14.C)
/audit                                   # solo Dueño
```

### Componentes shell (canónico)

```
apps/admin/src/
├── app/
│   ├── (authenticated)/layout.tsx       # AdminShell wrapper
│   ├── login/page.tsx
│   └── unauthorized/page.tsx
├── components/{AdminShell,AdminSidebar,AdminTopbar}.tsx
├── features/auth/                       # FASE 1
├── features/ingredients/
├── features/subproducts/
├── features/products/
├── features/recipes/
├── features/inventory/
├── features/audit/
├── features/suppliers/                  # CRUD UI completo
├── features/invoices/
│   └── components/
│       ├── InvoiceUploader.tsx          # dropzone + fetch stockables
│       ├── InvoiceConfirmModal.tsx      # editor pre-confirm; selección pre-resuelta cuando invoice.items existe, fuzzy match si no
│       ├── InvoiceItemRow.tsx           # row polimórfica con "+ Crear nuevo"
│       ├── EditDraftScreen.tsx          # client wrapper para /invoices/[id]/edit
│       └── CloneInvoiceButton.tsx       # POST /invoices/from-clone → redirect a /edit
├── lib/api-server.ts                    # serverFetchJson + ApiError
├── lib/auth-config.ts                   # ADMIN_ALLOWED_ROLES
└── middleware.ts                        # jose JWT verify (Edge runtime)
```

### Design system aplicado

- **Tema oscuro permanente** ("grafito azulado", tokens v6 en `packages/ui/src/styles/tokens.css`; `color-scheme: dark`). Sidebar fijo 240px en desktop; en <1024px se abre como `Drawer` izquierdo desde la hamburguesa del topbar (`AdminShell`/`AdminTopbar`).
- Primary: **rojo** `#E5293E` (= destructive) / Warning/Stock crítico: amber `#FBBF24` / Success: verde `#4ADE80` / Neutros: escala `ink-*` grafito azulado. (El `/styleguide` aún tiene labels de hex de la paleta clara vieja — deuda menor; la fuente de verdad es `tokens.css`.)
- Tablas: borders sutiles (`border-border`), hover row, no zebra, `tabular-nums` en columnas numéricas.
- Empty states explícitos con CTA.
- Badges polimórficos: 🌾 Insumo (emerald) / 📦 Producto (blue).

---

## 7.bis POS UI vigente (FASE 5.E)

### Rutas

```
/login                                   # FASE 5.E.1
/unauthorized
/                                        # FASE 5.E.3+ — gate shift → catálogo + carrito + cobro
/shift/open                              # FASE 5.E.2 — apertura turno (gate inverso si ya hay OPEN)
```

### Estructura

```
apps/pos/src/
├── app/
│   ├── (authenticated)/
│   │   ├── layout.tsx                   # PosTopbar + main; fetch user + shift en paralelo
│   │   ├── page.tsx                     # gate shift → CatalogGrid + CartPanel split lg:[1fr_360px]
│   │   └── shift/open/page.tsx          # gate inverso + OpenShiftForm
│   ├── login/page.tsx
│   └── unauthorized/page.tsx
├── components/PosTopbar.tsx              # APP_LABEL + badge "● Turno abierto" + VoidSaleAction + role/email + LogoutButton
├── features/auth/                        # replicado de admin (POS_ALLOWED_ROLES = [CAJERO, ADMIN_OPERATIVO, DUENO])
├── features/shifts/
│   ├── api/{getCurrent,open}.ts
│   ├── server.ts                         # getCurrentShiftServer (SSR)
│   └── components/OpenShiftForm.tsx
├── features/catalog/
│   ├── api/list.ts                       # GET /products?only_active=true
│   ├── server.ts                         # SSR
│   ├── lib/format.ts                     # COP Intl
│   └── components/{CatalogGrid,ProductPickerModal}.tsx
├── features/sales/
│   ├── api/{create,confirm-payment,print,open-drawer,list,void,list-promotions}.ts
│   ├── store/cart-store.ts               # Zustand (items + lastSale + actions)
│   ├── lib/{cart-types,totals,open-receipt-window}.ts
│   └── components/{CartPanel,CheckoutModal,LastSaleBanner,VoidModal,VoidSaleAction}.tsx
├── features/web-orders/                  # FASE 7.E
│   ├── api/{list,get-sale}.ts            # GET /sales (filtros) + GET /sales/:id
│   ├── server.ts                         # getPendingWebOrdersServer (SSR initial)
│   ├── lib/project.ts                    # saleToPublicWebOrder
│   ├── hooks/useWebOrdersSocket.ts       # socket.io-client → /ws/pos con auth.token
│   └── components/{WebOrdersAction (topbar wrapper), WebOrdersDrawer, ConfirmWebPaymentModal}.tsx
├── lib/{api-server,auth-config}.ts       # serverFetchJson + POS_ALLOWED_ROLES
└── middleware.ts                         # jose JWT verify + role gate (Edge runtime)
```

### Decisiones de UX aplicadas

- Layout fullscreen split `lg:[1fr_360px]` (catálogo izquierda, carrito derecha) — no sidebar (a diferencia de admin).
- Botón `Cobrar` siempre visible en footer del carrito; deshabilitado cuando `items.length === 0`.
- Idempotency-Key (`crypto.randomUUID()`) generado al abrir `CheckoutModal` — vive una vida del modal; reintentos transparentes.
- Promos: refresh cada 60s mientras el carrito esté montado (auto-reflejan cambios desde admin sin reload).
- Recibo HTML: `window.open(blob)` + `window.print()` automático en `load`. El POS NO mantiene el HTML — lo abre y se va.
- `LastSaleBanner` no tiene autodismiss (cajero decide cuándo limpiarlo); badge `Anulada #N` en topbar SÍ tiene autodismiss 5s.

---

## 7.ter KDS — Flutter (reorientación v2, WS-3)

> **`apps/kds` (Next.js) fue eliminado.** El KDS ahora es una app Flutter nativa (`apps/kds-flutter`) para tablet Android en la cocina.

### Stack Flutter

- Flutter + Dart (sin null-safety issues, SDK 3.x)
- **Arquitectura:** Clean Architecture (core / domain / data / presentation)
- **State:** Riverpod (providers)
- **Models:** Freezed + json_serializable (código generado en `*.freezed.dart`, `*.g.dart`)
- **HTTP:** Dio (`DioHttpProvider`)
- **WS:** `socket_io_client` (conecta directo al backend `/ws/kds`)
- **Router:** GoRouter
- **Temas:** `AppTheme` centralizado (dark, accent rojo)

### Estructura

```
apps/kds-flutter/lib/
├── main.dart
└── app/
    ├── core/
    │   ├── config/app_config.dart          # vars de entorno (API URL, WS URL)
    │   ├── constants/endpoints.dart        # rutas de API
    │   ├── di/providers.dart               # providers Riverpod globales
    │   ├── network/
    │   │   ├── dio_http_provider.dart      # cliente HTTP
    │   │   ├── kds_socket.dart             # socket.io-client /ws/kds
    │   │   └── failure.dart + either.dart  # manejo de errores
    │   ├── router/app_router.dart          # GoRouter (login → board)
    │   └── theme/app_theme.dart
    ├── domain/
    │   ├── models/kds/
    │   │   ├── kitchen_order_model.dart + .freezed.dart + .g.dart
    │   │   └── kitchen_order_item_model.dart + .freezed.dart + .g.dart
    │   └── repositories/{auth,kds}_repository.dart
    ├── data/
    │   ├── sources/{auth,kds}_api_provider.dart
    │   ├── repositories_impl/{auth,kds}_repository_impl.dart
    │   └── use_cases/{login,get_kitchen_orders,start_order,ready_order}_use_case.dart
    └── presentation/
        ├── auth/login_screen.dart
        └── kds/{board_screen.dart, board_controller.dart}
```

### Pantallas

- **LoginScreen** — email + password, llama `POST /auth/login`, guarda token en memoria.
- **BoardScreen** — grid de órdenes vivas (PAGADO + EN_PREPARACION). Recarga inicial vía REST (`GET /kds/orders`) y actualizaciones en tiempo real por WebSocket `/ws/kds`. Cards con cronómetro, botón "Iniciar" y "Marcar listo".

### Decisiones de arquitectura Flutter

- Auth WS: el token JWT se pasa en `handshake.auth.token` (no en cookie — la app no es browser). Se obtiene de `loginScreen` y lo maneja `KdsSocket`.
- `BoardController` es un `Notifier` (Riverpod); el socket emite eventos que el controller procesa para actualizar la lista sin refetch completo.
- Freezed para modelos: inmutables, con `copyWith`, JSON serialization autogenerada.
- **No hay middleware de auth** (es nativo, no browser). El router solo verifica si el token está presente para decidir entre login y board.
- Al hacer "Marcar listo", el backend (`KdsService.ready`) envía `notifications.notify(saleId, 'pickup_ready')` automáticamente (no hay acción en el Flutter para WhatsApp).

---

## 7.5 Web Pública UI vigente (FASE 7.C-D)

### Rutas

```
/                                        # SIN auth, menú + carrito
/checkout                                # form 1-página pickup (solo WEB_PICKUP)
/checkout/success/[id]?token=            # tracking + instrucciones de pago
```

### Estructura

```
apps/web/src/
├── app/
│   ├── globals.css                       # light theme
│   ├── layout.tsx
│   ├── page.tsx                          # SSR getMenuServer + WebTopbar + CatalogGrid
│   ├── checkout/page.tsx                 # CheckoutForm (client)
│   └── checkout/success/[id]/page.tsx    # SSR getWebOrderServer + OrderStatusView
├── components/WebTopbar.tsx              # logo + CartButton + CartDrawer
├── features/catalog/
│   ├── server.ts                         # getMenuServer (publicFetch /web/menu, fallback EMPTY)
│   └── components/{CatalogGrid, ProductCard, ProductPickerModal}.tsx
├── features/cart/
│   ├── store/cart-store.ts               # Zustand + persist (localStorage 'pos-tercos-web-cart')
│   ├── lib/cart-types.ts
│   └── components/{CartButton, CartDrawer}.tsx
├── features/checkout/
│   ├── api/{create-order, get-order}.ts  # mark-paid.ts ELIMINADO
│   ├── server.ts                         # getWebOrderServer + buildPaymentInstructions
│   └── components/{CheckoutForm, OrderStatusView, OrderStatusPoller (hook), PaymentInstructionsView}.tsx
└── lib/{api-server, format}.ts           # publicFetch + COP Intl
```

### Decisiones de UX aplicadas

- Sin auth, sin login. El cliente es anónimo.
- Carrito en localStorage (`pos-tercos-web-cart`), survive a navigation/reload. Hydration flag para evitar SSR mismatch.
- Checkout solo WEB_PICKUP (no delivery). Toggle pickup/delivery **eliminado** en v2.
- Phone input con prefijo `+57` locked + 10 dígitos (E.164 estricto, alineado con backend).
- Idempotency-Key uuid v4 generado al submit del checkout.
- Token HMAC siempre en URL `?token=`, NO en localStorage. Cliente puede compartir/recuperar URL.
- Status poller cada 5s (NO SSE) — rate-limit holgado (120/60s) y evita conexiones colgadas en pestañas inactivas. Detiene en estados terminales (ENTREGADO, CANCELADO_*, VOID).
- `paymentInstructions` se reconstruye server-side en el web app — sobrevive a reload, devices distintos, share del URL.
- Banner status tonal: amber pending / blue cooking / emerald ready / gray done / red failed.
- **"Ya pagué" REMOVIDO** (FASE 14.A + v2). Banner blue explica que el local contactará por WhatsApp con instrucciones.

---

## 7.quater Pantalla Pública UI vigente (FASE 6.D)

### Rutas

```
/                                        # SIN auth (público), full-screen kiosko
```

### Estructura

```
apps/public-display/src/
├── app/
│   ├── globals.css                       # cursor:none, hide scrollbars
│   ├── layout.tsx                        # viewport maximumScale=1, userScalable=false
│   └── page.tsx                          # dynamic='force-dynamic' + SSR fetch initial
└── features/display/
    ├── server.ts                         # getInitialDisplayState (sin auth, fallback EMPTY_STATE = {currentTurn:null, callSeq:0})
    ├── hooks/useDisplayStream.ts         # EventSource → dedupe por callSeq + reconnect nativo
    └── components/                       # Display + Carousel (B-roll) + TurnBadgeCircular + WhiteFlashOverlay + useTurnChime
```

### Decisiones de UX aplicadas (turnos v2 + rediseño kiosko)

- **Modo kiosko**: `cursor: none`, `overflow: hidden`, viewport sin user-scalable. Chrome/Edge kiosko en tablet Android.
- **EventSource > socket.io**: SSE uno-a-muchos read-only, reconnect nativo del browser.
- **Un solo número grande** (`TurnBadgeCircular`) — el turno que el cajero llama. "—" cuando no hay turno llamado.
- **Disparo por `callSeq`** (no por el valor): flash blanco + campana + pausa del carrusel se disparan en cada llamado, incluido re-llamar el mismo número.
- B-roll (`Carousel`) ocupa el viewport; se pausa 5s al llamar un turno.
- Indicador "Reconectando…" discreto cuando la conexión SSE no está sana.

---

## 7.v2 Reorientación v2 — resumen de cambios (2026-05-22)

Esta sección documenta los cambios estructurales introducidos en la rama `refactor/v2-reorientacion` sobre la base de `main` (FASES 0-15 completas). Una sesión nueva que lea este doc NO debe trabajar con los supuestos de `main`.

### Commits v2 (sobre main)

```
e96ffd6 feat(kds-flutter): WebSocket /ws/kds en vivo (socket_io_client)
99cb6a1 feat(kds-flutter): WS-3 KDS en Flutter (Clean Architecture) + elimina KDS Next
08eca88 docs: guía para probar el backend (flujo venta web + WhatsApp) sin abrir las apps
e739ef2 feat(whatsapp)!: WS-2 envío automático vía OpenWA (reemplaza wa.me)
6ee44ae refactor(admin,pos): WS-4 calidad — abrir cajón + barrels + partir componentes gigantes
385635d feat(delivery)!: elimina delivery/repartidor — solo COUNTER + WEB_PICKUP
f1324ea chore: higiene de base — lint funcional + limpieza de código muerto
aea24b8 feat(public-display): completa rediseño turnero kiosko + limpieza
4b58ac5 feat(public-display): rediseño completo + watchdog kiosko + chime de turno + B-roll
```

### Cambios críticos

| Área | Antes (main) | Ahora (v2) |
|---|---|---|
| Delivery | WEB_DELIVERY, Mapbox, 3km, `apps/repa` | **ELIMINADO**. Solo COUNTER + WEB_PICKUP |
| WhatsApp | wa.me manual (click en frontend) | OpenWA automático desde backend (sec 4.10) |
| KDS | `apps/kds` Next.js PWA | `apps/kds-flutter` Flutter nativo (tablet Android) |
| `ARCHITECTURE.md` | Plantilla Flutter (hasta 2026-06-10) | Arquitectura real del monorepo; plantilla movida a apps/kds-flutter/ |
| `packages/brand` | No existía | Nuevo — identidad visual compartida |
| `packages/config` | Existía (vacío) | **Eliminado** |
| Lint | `ignoreDuringBuilds: true` en varios frontends | Funcional. `eslint-plugin-react-hooks` registrado |
| Enums eliminados | `RepartidorAvailability`, `WEB_DELIVERY`, `ASIGNADO`, `EN_RUTA`, `INTENTO_FALLIDO`, `DEVUELTO`, `EN_DISPUTA`, `REPARTIDOR` | Removidos del schema y tipos |
| Tabla nueva | — | `whatsapp_messages` (auditoría OpenWA) |
| Endpoint eliminado | `POST /sales/:id/whatsapp-clicked` | No existe |
| Instrucciones de pago | click del cajero (wa.me) | automáticas al crear el pedido (`WebOrdersService.create`) |

### Lo que NO cambió

- Todo el backend (excepto: se agrega `notifications` + `adapters/whatsapp`, se elimina `adapters/maps`).
- `apps/admin` — sin cambios de fondo.
- `apps/pos` — pedidos web en un **modal** (`WebOrdersModal`); la única acción del cajero es "Confirmar pago" (las instrucciones de pago las recibe el cliente solo al crear el pedido).
- `apps/web` — mínimos cambios (removido toggle delivery y `mark-paid`).
- `apps/public-display` — rediseño visual (turnero), sin cambios de backend.
- FASES 0-15 del historial `main` — siguen siendo válidas como referencia del trabajo previo.

---

## 7.v3 Cajero v2.1 — caja, anulación, turnos, bitácora, IA, KDS (2026-05-23)

Cambios sobre `refactor/v2-reorientacion`. **Superseden** los supuestos de §5/§6 sobre caja-por-cajero y turno diario. Verificado: typecheck 12/12, e2e 37/37, lint limpio, `flutter analyze` limpio.

### Caja (turno)
- **Caja ÚNICA por negocio** (no por cajero): `open()` rechaza si hay CUALQUIER caja OPEN (dueño o cajero). `getCurrent`/`getActiveTodayShift`/`getCurrentStatus` devuelven la caja abierta global. La cierra quien la abrió o un admin (`close(...,isAdmin)`). Una por día calendario; admin la reabre con `reopen`.
- **Caja del día anterior sin cerrar (stale)**: si quedó OPEN de un día previo, se bloquean ventas/movimientos (409) hasta cerrarla. POS: `StaleShiftGate` + `GET /shifts/current-status` (`{shift, stalePreviousDay}`). El cierre solo es por "Cerrar turno" (con efectivo contado), nunca por logout. Se registra `closedAt` (tracking de eficiencia; el admin ve duración).
- **Movimientos de efectivo** (tabla `cash_movements`, enum `CashMovementType IN|OUT`): entradas/salidas del cajón aparte de ventas. `expectedCash = apertura + ventas efectivo + entradas − salidas`. Endpoints `POST/GET /shifts/:id/cash-movements`. POS: sección en CajaModal.
- **Arqueo por denominación** + **conteo ciego**: `CloseShift.breakdown` (líneas {denomination, count}) → `shifts.cash_count_breakdown`. POS `DenominationCounter` calcula el contado; "conteo ciego" oculta el esperado hasta revelar.

### Numeración de turnos
- `turnNumber` **resetea por caja** (cada caja nueva empieza en #1). `confirmPayment` cuenta los turnos ya asignados en ESE shift + 1.
- **Consistente en todas las apps**: POS (historial/banner/anular), web, recibo y KDS muestran el **turno** (con recibo como referencia contable). `receiptNumber` = id de caja/contable.

### Anulación
- **Solo pedidos `PAGADO` no iniciados** (backend rechaza EN_PREPARACION/LISTO). Columna `sales.void_reason` → se muestra en historial. Revierte stock y NO afecta caja (close + Z-report ya excluyen VOID). VoidModal lista solo PAGADO.
- **Cajero NO inicia pedidos** (solo el KDS): quitado "Iniciar" del cajero (historial + WebOrdersModal); el cajero solo marca "Listo". Quitado "Cambiar PIN" del topbar.

### POS layout
- `OpsSidebar`: Turnos + Historial apilados siempre visibles (≥lg) + campana `playReadyChime` al entrar un pedido nuevo a "Por llamar". Catálogo con grilla `auto-fill`, cards de altura uniforme, "Agotado" overlay; carrito ancho fluido.

### Disponibilidad / stock en vivo
- `GET /products/availability` (`@Public`) + `POST /products/:id/sold-out`. Reventa directa se invalida en stock 0; **preparados se invalidan si falta stock de un insumo** (`expandRecipe` sobre grafo global, `RecipesService.loadFullGraph`); combos por componentes. Campo `products.sold_out` ("86" manual). UI cajero (toggle + motivo "Sin Pan") y web ("Agotado").

### Bitácora admin
- `/bitacora` (Dueño): vista legible filtrable (Caja/Anulaciones/Cajón/Aprobaciones/Sesiones/Cocina) sobre `audit_log`. `GET /audit?action=` acepta CSV. `/audit` queda como "Auditoría completa".
- Nueva acción `KDS_ORDER_DELAYED` (log al marcar listo si la prep > 10 min). Login/logout de cocina vía `AUTH_LOGIN/LOGOUT`.

### IA (Anthropic Haiku primario + OpenAI fallback, on-demand)
- `LLMProvider.complete(system, user)` genérico + prompts puros en `@pos-tercos/domain`.
- `GET /shifts/:id/close-analysis` — explica el descuadre de una caja cerrada. `GET /reports/daily-ai-summary?date=` — resumen diario para el dueño. Admin: botón en detalle de caja + tarjeta en dashboard.

### KDS (Flutter)
- Modelo `KitchenOrderModel.turnNumber`; la card muestra **TURNO N** + badge de urgencia ("SIN INICIAR"/"DEMORADO").
- Re-alerta: PAGADO >3 min "no iniciado" y **EN_PREPARACION >10 min "aún no se ha finalizado"** (campana + voz TTS), re-recuerda cada 2 min.

---

## 7.v4 Inventario de producción (subproductos como stockables) — 2026-05-28

Cambio arquitectónico mayor: los subproductos pasan de ser "agrupadores de receta" a **stockables** con su propio inventario. Vender un producto preparado descuenta de sus **subproductos directos + insumos directos** (un nivel), NO se expande recursivo hasta los insumos profundos.

### Modelo

- `StockableType` extendida con `SUBPRODUCT`. `InventoryMovementType` gana `PRODUCTION`.
- `inventory_movements.subproduct_id` (xor con ingredient_id/product_id, CHECK polimórfico actualizado).
- `subproducts.threshold_min` para alertas "Falta producir".
- Tabla `inventory_movements` registra producciones: +N al subproducto y -X por cada insumo/sub-subproducto. Todos encadenados por `source_type='production'` y un `source_id` UUID común (la "tanda").
- Migrations: `20260528000000_subproduct_inventory` (ADD VALUE en enums) + `20260528010000_subproduct_inventory_use` (columna + CHECK + threshold). Partidas por límite de Postgres con enum-en-tx.

### Reglas duras

- ✅ **Producir N unidades** consume `N/yield × receta` (insumos + sub-subproductos). Vía `ProductionService.produce()`.
- ✅ **Validación de stock atómica**: chequeo y escritura van DENTRO de la transacción bajo SERIALIZABLE isolation, con reintento automático en conflict (40001) hasta 3 veces. Bloquea producciones concurrentes que dejarían stock negativo.
- ✅ **Venta valida stock antes de descontar**: `SalesService.confirmPayment` llama `assertStockSufficient` dentro de la tx — si faltara stock por desincronización del sold-out UI, falla con 409 antes de crear movements. Defensa-en-profundidad sobre el gate del POS.
- ✅ **Sub-subproductos**: si subproducto A usa subproducto B en su receta, producir A consume B de su propio stock (no expande hacia sus insumos). Producir B es operación separada.
- ✅ **Idempotency-key** en el movement +N del subproducto. Reintentos del cliente con la misma key devuelven la tanda previa.
- ✅ **`expandRecipeOneLevel`** en `@pos-tercos/domain` — nueva función pura que devuelve `{ ingredients: Map, subproducts: Map }` solo del primer nivel. La recursiva `expandRecipe` se preserva (la usa CogsService hasta que entre FIFO de subproductos).
- ❌ Cocinero NO puede producir desde el admin (no tiene acceso). ✅ SÍ produce desde la pantalla de producción del KDS Flutter (ruta `/production`, vía `GET /subproducts/production-status` + `POST /subproducts/:id/produce`, ambos `@KitchenAccess`).
- ❌ **Stock negativo no permitido**: producir o vender lo rechaza con 409 dentro de la tx.

### Endpoints nuevos

- `POST /subproducts/:id/produce` `@KitchenAccess` — body `{ quantityProduced, notes?, idempotencyKey? }` → devuelve `ProductionRun { runId, subproductId, quantityProduced, consumed: [{ entityType, entityId, name, quantityConsumed, unit }] }`.
- `GET /inventory/stock` extendido para incluir subproductos como Stockable. `GET /inventory/stock/:type/:id` acepta `subproduct`.
- `GET /inventory/movements?subproduct_id=...` filtra por subproducto.

### UI admin

- `/subproducts` lista con columna **Stock** + badge "Bajo" (umbral) + botón inline "Producir" (icon-only, Dueño/Admin).
- `/subproducts/[id]` panel a la derecha con stock actual, umbral, botón "Producir" grande, últimos 15 movimientos.
- `SubproductForm` con campo `thresholdMin`.
- `/inventory/movements` filtro "Subproducto" + opción "Producción" en Tipo.
- `/inventory/[type]/[id]/adjust` acepta `subproduct` (rama agregada).

### COGS — FIFO completo (cerrado en sesión 2)

- `CogsService.runLedger` ahora es un **orquestador cronológico** que procesa los 3 tipos de stockable (insumos + productos directos + subproductos) en una sola pasada por tiempo, manteniendo una cola FIFO por entidad.
- **Tandas de producción son atómicas en el orquestador**: el +N del subproducto se materializa como un lote con `unitCost = (suma de costos FIFO de los insumos consumidos) / cantidad_producida`. El lote queda disponible para vender en eventos posteriores.
- **Ventas de productos preparados** descuentan FIFO del subproducto Y de insumos directos en la misma sale. Los 3 costos se atribuyen a la venta y suman al COGS del período.
- **Sub-subproductos**: si subproducto A consume subproducto B, A se produce DESPUÉS de B → A toma el costo FIFO de B (que ya tiene lote). Si B no tiene stock al momento, el costo de A queda parcialmente desconocido (`unknownQty` propaga).
- **`getInventoryValuation`** incluye lotes de subproductos en `entityType='SUBPRODUCT'`.
- **`getProductMargins`** atribuye al producto el costo de sus insumos + subproductos directos (vía `expandRecipeOneLevel`).
- **No hay "Waste Cost" inflado**: los consumos PRODUCTION ya no se categorizan como mermas, se materializan en los lotes de los subproductos.

### ⚠️ Cold start (CRÍTICO al desplegar)

El día que se despliegue este cambio, **todos los subproductos arrancan en stock 0**. Cualquier producto que dependa de subproductos en su receta aparecerá como **"Sin {subproducto}"** en la disponibilidad hasta que el cocinero/dueño registre al menos una producción.

**Plan obligatorio el día del deploy:**
1. Antes de abrir el local, entrar a `/subproducts` y producir todas las tandas que ya hay listas en cocina (movement `INITIAL` no se usa para subproductos — se hace vía `Producir`).
2. Si el cocinero produjo y no registró: marcar como producido para que aparezcan disponibles.
3. **Si no se hace este paso**, el POS va a mostrar productos preparados como "Agotado" → bloqueo de ventas.

Esto NO afecta ingredientes (siguen con su stock histórico) ni productos directResale.

### Sesiones pendientes (post-este-cambio)

- ~~**Sesión 2 (FIFO subproductos)**~~ ✅ HECHA: `packages/domain/src/cost-fifo/run-ledger.ts` (`runLedgerFifo`, 13 tests) procesa subproductos como entidad con cola FIFO propia; las tandas de producción se materializan como lote con `unitCost = sum(insumos)/qty`; sub-subproductos propagan; PRODUCTION NO se cuenta como merma. La deuda del WASTE-mapping está cerrada. *(Nota: `production.service.ts` aún persiste `unit_cost: null` en el movement +N y tiene un comentario stale "entra en sesión próxima" — el costeo se deriva en el ledger, no de esa columna; corregir el comentario.)*
- ~~**Sesión 4 (KDS Flutter producción)**~~ ✅ HECHA: la pantalla de producción existe en `apps/kds-flutter` (`presentation/production/`, ruta `/production`, botón desde el board). Lista subproductos con stock + umbral y registra tandas. Consume `GET /subproducts/production-status` (`@KitchenAccess`, incluye `yield`) — NO `/inventory/stock` (admin-only desde el hardening de seguridad 2026-06-22).
- **Sesión 5 (POS/web menu pulido)**: micro-copy de "Sin {subproducto}" si necesita ajuste.

---

## 7.v5 Auditoría de calidad + mejoras (2026-06-09/10)

Sesión de auditoría completa + hardening. Verificado: typecheck 12/12, lint 0, domain 97/97, e2e 47/47.

### Refactors (sin cambio de comportamiento)

- **SalesService partido** (1.464 → 752 líneas): `sales-consumption.service.ts` (computeConsumptionSpecs + assertStockSufficient — **lógica de consumo ÚNICA online/offline**), `sales-offline.service.ts` (syncOffline), `sales-receipt.service.ts` (ESC/POS + cajón), `sales.mappers.ts` (toSaleDto/includeFull/buildReceiptData). El controller rutea a cada servicio; los módulos externos siguen inyectando `SalesService`.
- **Redondeo canónico** en `@pos-tercos/domain/common/money.ts`: `roundMoney` (2 dec, montos cobrados) y `roundCost` (4 dec, costos/FIFO). NO crear más helpers locales de redondeo.
- **Guarda de merma**: `grossQuantity()` en expand-recipe lanza `RecipeInvalidMermaError` si `mermaPct ∉ [0,1)` (defensa contra Decimal corrupto en DB; el Zod de entrada ya validaba).
- **Componentes admin <200 líneas**: PaymentActions, FinanceCockpit, ShiftSessionDetailView, InvoicePaymentActions, FixedCostsManager — partidos en subcomponentes hermanos.

### Tests

- Domain (Vitest): 97 tests. Nuevos: expandRecipe/expandRecipeOneLevel (18), computeProductCost/Combo (12), evaluateAvailability (16), grossQuantity (6). `state-shape.test.ts` reescrito al shape de turnos v2.
- E2E API (Jest, requiere Postgres): 47 tests en 6 suites. Nueva `consumption.e2e-spec.ts`: consumo con merma/subproducto, reventa, combos, **equivalencia exacta online vs syncOffline**, 409 por stock insuficiente, reverso de void, reporte inventory-usage. Regla: TODA suite e2e debe crear sus propios usuarios (no depender del seed) y llamar `cleanDb` en afterAll (la caja única bloquea a la suite siguiente si queda OPEN).

### Features y hardening nuevos

- **Reporte "Uso y mermas"**: `GET /reports/inventory-usage?from=&to=` (AdminAccess) + página `/reports/usage` + sidebar. Por stockable: consumo por ventas (neto de voids), producción in/out, compras, mermas WASTE, ajustes netos, % merma y **$ perdido** (merma + faltantes × lastUnitCost/conversionFactor; subproductos sin valorizar — su costo es FIFO).
- **Resumen diario al dueño**: `OwnerDigestService` (reports module), cron **00:00 hora local** — resume el día calendario que ACABA de terminar (`diaQueTermino`), aunque la caja siga abierta. Reusa `getDailyAiSummary` y sale por `OwnerNotificationService` (notificación del navegador primero, WhatsApp de respaldo). Trigger manual `POST /reports/admin/send-daily-digest` (Dueño) → resume el día EN CURSO. Audit `OWNER_DAILY_DIGEST_SENT`.
- **Validación de env al arranque**: `assertRequiredEnv()` en main.ts — `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` siempre; `WEB_ORDER_TOKEN_SECRET` en prod. Proceso muere temprano con mensaje claro.
- **SSE pantalla pública**: backoff exponencial 3s→60s con techo. NUNCA deja de reintentar (kiosko sin operador) — solo deja de martillar.
- **Sync offline POS**: `OfflineSale.attempts`; tras 3 fallos el drain automático salta la venta (rechazo permanente probable). El "Reintentar" de la bandeja usa `{ includeExhausted: true }`.

### B.4b — IMPLEMENTADA (2026-07-06, supersede el diferimiento)

La apertura de caja offline se implementó en §7.v13 (decisión del dueño). Este párrafo queda como historial del diferimiento original (2026-05-24).

---

## 7.v6 Pagos divididos (cuenta separada) — 2026-06-10

El cobro acepta **una cuenta dividida en 2..10 partes**, cada una con su método.

### Modelo
- **Tabla `sale_payments`** (migración `20260610150000_sale_payments` + backfill): fuente ÚNICA de verdad del método de pago. El cobro simple escribe 1 fila; el dividido N. CHECKs: `amount > 0`, `amount_received >= amount`.
- `sales.payment_method` queda como **resumen denormalizado**: el método si es único, **NULL si la cuenta se dividió** (el CHECK viejo `paid_at ⇒ method` se relajó a `sin pagar ⇒ sin método`).
- **Sin estado "medio pagado"**: la división se compone en el POS y `confirmPayment` la confirma ATÓMICA (todas las partes o ninguna). Validación server-side: suma exacta al total, comprobante verificado por parte digital, efectivo recibido ≥ parte.
- Wire: `ConfirmPayment` acepta `method+amountReceived` (simple) XOR `payments: SalePaymentInput[]`. `Sale.payments[]` en el DTO.

### Integraciones financieras (todas leen de sale_payments)
- **Caja** (`expectedCash`) y **close-analysis IA**: solo la porción CASH de cada venta.
- **Z-report / session detail `byMethod`**: por pago (una dividida aporta a varios métodos; count = pagos).
- **Reportes `byMethod`**: ídem.
- **Reconciliación CSV**: la unidad de match es el PAGO — una dividida con 2 transferencias matchea cada abono del banco por su parte. (De paso se corrigió un bug latente: solo miraba `status=PAGADO`, pero al reconciliar las ventas ya están ENTREGADO.)
- **Recibo ESC/POS**: sección "PAGOS (cuenta dividida)" con método/monto/vuelto por parte; el cajón abre si ALGUNA parte fue CASH.
- **Offline**: la venta offline sigue siendo de pago único y también escribe su fila en sale_payments al sincronizar. La UI oculta "Dividir cuenta" sin red.

### POS UI (`features/sales/components/split/` + `lib/split.ts` puro)
- Toggle "Dividir cuenta" en CheckoutModal (solo online) → 3 modos: **Partes iguales** (N con redondeo exacto: el remanente va a las primeras), **Por productos** (cada UNIDAD vendida se asigna a una persona; promos prorrateadas por unidad), **Montos libres** (la última parte autocompleta el resto).
- Cada persona: método + efectivo recibido con vuelto propio, o check de comprobante por transferencia. El botón Confirmar se habilita cuando todas las partes están cobradas y la suma cuadra.

E2E: `split-payments.e2e-spec.ts` (7 casos). Verificado: typecheck 12/12, lint 0, domain 122/122, e2e 70/70.

---

## 7.v7 Cajero pro — nav FUDO, arqueos, medios de pago configurables (2026-06-11)

- **Nav superior del POS** (estilo FUDO): pestañas con ícono — Vender `/`, Turnos `/turnos`, Historial `/historial` (con Anular), Caja `/caja` (Z vivo + movimientos + cierre), **Arqueos `/arqueos`** (historial de cierres con detalle expandible: vendido, por método, movimientos, arqueo digital, descuadre). + Pedidos web (modal con badge) + **acción rápida "Movimiento"** (entrada/salida de efectivo desde el topbar). La campana de "pedido listo" es GLOBAL (`ReadyChimeWatcher` en el layout). Eliminados OpsSidebar/CajaModal/TurnAction/DayHistoryAction.
- **Arqueo digital al cierre**: además del efectivo, el cajero arquea cada método digital contra lo que dice la app (`shifts.digital_count_breakdown` = [{method, expected, counted, difference}]). Descuadre digital ≥$5.000 → audit + alerta WhatsApp al dueño. Admin lo ve en el detalle de sesión.
- **Medios de pago configurables**: tabla `payment_method_settings` (catálogo = enum `PaymentMethod`, ahora con **CARD**). Defaults: SOLO `CASH` + `TRANSFER`. Admin los habilita en `/medios-pago` (AdminAccess). `GET /payment-methods` (habilitados, cajero) / `GET all` + `PUT` (admin, audit `PAYMENT_METHODS_UPDATED`). **El cobro rechaza métodos deshabilitados** (`assertPaymentParts`). POS: selector simple, cuenta dividida y arqueo digital usan la lista dinámica; offline cae a CASH+TRANSFER. Labels canónicos en `PAYMENT_METHOD_LABELS` (types). Nunca puede quedar 0 métodos activos.
- E2E: payment-methods (4 casos) + arqueo digital en split suite. 81/81.

---

## 7.v8 Cajero pro II — correcciones de mostrador, comanda, propinas (2026-06-11)

Cambios sobre §7.v7. Verificado: typecheck 12/12, lint 0, domain 122/122, e2e 91/91.

### Movimientos de caja con método
- `cash_movements.method` (PaymentMethod, default CASH): un egreso por transferencia ajusta el **arqueo digital** de su método, NO el cajón. `expectedCash` solo suma movimientos CASH. Esperado digital al cierre = ventas del método + movimientos IN−OUT.
- El registro vive en la pestaña **Caja** (no hay botón en topbar) con selector de método. Editar/eliminar movimientos SOLO con caja OPEN (`PATCH/DELETE /shifts/:id/cash-movements/:movementId`); cerrada = inmutable. Audit `CASH_MOVEMENT_UPDATED` (before/after) / `CASH_MOVEMENT_DELETED`.

### Badge "En caja" en vivo
- Incluye movimientos (entradas−salidas) y refresca al instante vía evento global `pos:caja-changed` (`features/shifts/lib/caja-events.ts` — `notifyCajaChanged()` se dispara en cobro, anulación, movimientos, ediciones).

### Propinas
- `shifts.tips_collected` (migración `20260611170000_shift_tips`): se ingresan al CERRAR el turno, bote APARTE (no suman a expectedCash). Visibles en arqueo POS + detalle sesión admin.
- Nómina (`GET /workers/period`): `tipsTotal` del período + `tipsShare` por empleado (proporcional a días trabajados, remanente a los primeros). Informativo — NO entra al total a pagar.

### Comanda + factura
- `renderComandaEscPos` en domain (`printer/render-comanda.ts`): ticket cocina 58mm sin precios.
- `GET /sales/:id/comanda-escpos` — permitido desde PENDIENTE_PAGO. Audit `COMANDA_PRINTED`.
- **Flujo POS**: al tocar **Cobrar** se CREA la venta (PENDIENTE_PAGO) + se imprime la comanda; al **Confirmar** se cobra + factura automática (best-effort); cerrar el modal sin pagar **cancela** la venta (`POST /sales/:id/cancel` ahora acepta COUNTER → CANCELADO_NO_PAGO).

### Edición de pedidos cobrados (SalesEditService)
- `PATCH /sales/:id/items`: editable en PAGADO/EN_PREPARACION/LISTO_DESPACHO con caja OPEN. **Regla de cocina**: si ≠ PAGADO, las líneas de preparación (no directResale) deben quedar idénticas — solo cambia reventa (bebidas). Recalcula precios/promos con `computeLine` (export de sales.service), ajusta stock por la DIFERENCIA de consumo, ajusta el pago único al nuevo total (cuenta dividida + total distinto → 400). Emite `order.status.changed` al KDS. Audit `SALE_ITEMS_EDITED`.
- `PATCH /sales/:id/payment`: reclasifica método/división del pago (suma exacta al total, solo métodos habilitados, caja OPEN). Audit `SALE_PAYMENT_CHANGED`. Para corregir descuadres.
- POS Historial: botones **Editar** (EditSaleModal con candados en líneas de preparación + agregar producto vía ProductPickerModal) y **Pago** (ChangePaymentModal). Al guardar edición se reimprime la comanda.

### Arqueo histórico (POS /arqueos)
- Detalle completo: apertura, ventas en efectivo, entradas−salidas, esperado, contado, descuadre, propinas + vendido por método + lista colapsable de ventas con su método + arqueo digital.

---

## 7.v9 Confiabilidad POS — sockets vivos, offline endurecido, tests (2026-06-11)

Bloque de hardening post-auditoría. Verificado: typecheck 12/12, lint 0, domain 122 + POS 26 (Vitest nuevo), e2e 93/93.

### Realtime
- `GET /auth/ws-token`: JWT fresco para el handshake WS (la cookie httpOnly no viaja cross-origin). `keepSocketAuthFresh` (apps/pos/src/lib/socket-auth.ts) refresca `socket.auth.token` en `reconnect_attempt` (throttle 5 min) y en `connect_error`/`auth.error` — una reconexión horas después ya no muere con token vencido. Aplica a `/ws/pos` y `/ws/kds`.
- Badge "Pedidos web" con punto de salud (verde = WS vivo; ámbar = caído con resync REST 12s).
- `usePolling` (apps/pos/src/lib/use-polling.ts): TODOS los pollers del POS pausan con pestaña oculta, refrescan al volver al frente y no solapan corridas. NO crear `setInterval` nuevos en el POS — usar este hook.

### Observabilidad
- `logError` (apps/pos/src/lib/client-log.ts): consola + ring buffer en localStorage (`window.__posLogs()` desde DevTools). Los catches best-effort (IndexedDB, print, sockets, payment-methods) DEBEN loguear por acá, no tragar.

### Offline (cierra los huecos de la auditoría)
- sync-engine: exclusión multi-pestaña con **Web Locks**, backoff exponencial 5s→5min por venta (`lastAttemptAt`), 5 intentos automáticos; OfflineProvider re-drena cada 30s mientras quede cola.
- Persistencia: si el navegador deniega `navigator.storage.persist()`, el banner offline lo avisa (cola en riesgo de purga) y queda en el logger.
- SW **v3**: warm-up de `/`, `/caja`, `/historial`, `/turnos`, `/arqueos` en install. Subir `CACHE_VERSION` al agregar rutas.
- Server `syncOffline`: rechaza `soldOfflineAt` >15 min en el futuro (audit `OFFLINE_SYNC_CLOCK_DRIFT`); audita drift de precio >1% vs catálogo (`OFFLINE_PRICE_DRIFT_DETECTED`) sin bloquear ("gana lo cobrado offline" sigue vigente).
- `openShift` sin red: cae a la apertura OFFLINE local (B.4b implementada en §7.v13).

### Sweep de cobros abandonados
- `StaleSalesSweepService`: cron 10 min cancela COUNTER `PENDIENTE_PAGO` >30 min (huérfanas del flujo "venta al abrir el cobro"); guard updateMany para no pisar un cobro en curso. Audit `STALE_SALES_SWEPT` + `POST /sales/admin/sweep-stale-pending` (Dueño). Los pedidos WEB pendientes NO se barren (los rechaza el cajero).

### Producción-readiness (2026-06-12)
- **Backup**: `.github/workflows/db-backup.yml` — pg_dump -Fc nocturno → R2 con verificación (`pg_restore --list`) y retención 30 días. Restore drill documentado en deploy.md §7. Secrets de GitHub pendientes de configurar al crear la DB de prod.
- **Alertas**: `ServerErrorAlertFilter` (APP_FILTER global, hereda BaseExceptionFilter) — 5xx inesperado → log con stack + WhatsApp al dueño (throttle 10 min por firma). `POST /client-logs` (Throttle 30/min) recibe los errores best-effort del POS (`logError` reporta con throttle local 10/min). Uptime externo: registrar `/healthz` en UptimeRobot (deploy.md §8).
- **Sesión muerta**: SessionKeeper → dos 401 consecutivos del refresh = redirect a /login.
- **Regla <200 líneas (mayormente cumplida)**: 3 componentes la exceden tras features posteriores y están pendientes de partir — `HistoryRow.tsx` (262), `CartPanel.tsx` (220), `EditSaleModal.tsx` (204). El resto del POS cumple. Helpers comunes en `apps/pos/src/lib/` (`errors.ts getErrorMessage`, `dates.ts startOfTodayIso`, `audio.ts getAudioContext`) y `features/shifts/lib/sale-statuses.ts` (`PAID_STATUSES`) — no re-duplicar.
- **Smoke navegador**: `apps/pos/e2e/smoke.spec.ts` (Playwright, chromium) — login→vender→cobrar→cerrar caja contra los dev servers corriendo (`pnpm -F @pos-tercos/pos test:e2e-ui`); setup/teardown por API maneja la caja única (reabre con dueño) y deja la caja OPEN al final. Es smoke LOCAL, no corre en CI.

### Tests POS (Vitest — `pnpm -F @pos-tercos/pos test`)
- 26 tests de lógica pura: `totals` (promos: pct/BOGO/ganador absoluto/ventana), `split` (partes iguales exactas, unidades prorrateadas, validación, vuelto), `denominations` (neto CASH-only, neto digital), `shift-summary` (cuenta dividida por método, exclusión de VOID/pendientes). Integrado a `pnpm test` (turbo).

---

## 7.v10 Eliminación de turnero + KDS (2026-06-27)

> **Decisión del dueño:** se eliminan por completo **el turnero** (llamado de turnos, pantalla de turno, campana, flash, SSE de estado) y **el KDS** (display de cocina). La app de cocina futura será **web** (no Flutter) y se construirá después; consumirá los endpoints de producción/biblia/inventario que **siguen vivos**. Verificado: typecheck 12/12, lint 0, unit (domain 135 + pos 39 + api 19).

### Nuevo ciclo de vida de la venta
- **COUNTER (mostrador): termina en `PAGADO`.** No hay estados de cocina. El recibo imprime el **# de recibo** (no "TU TURNO").
- **WEB_PICKUP:** `PENDIENTE_PAGO → PAGADO → LISTO_DESPACHO` (terminal). El cajero marca **"Marcar listo para retirar"** desde el modal de Pedidos web → `POST /sales/:id/mark-ready` (`SalesService.markWebReady`, TOCTOU-safe) → dispara el WhatsApp `pickup_ready`. **Listo = fin** para RECOGER.

> ⚠️ **`WEB_DELIVERY` agrega un paso más — ver §7.v21.** Para domicilios `LISTO_DESPACHO` significa "salió en la moto", NO el final: cierra con `ENTREGADO`.

### Eliminado
- **Backend:** módulos `apps/api/src/kds/` y `apps/api/src/public-display/` (borrados). En `app.module.ts` desregistrados. `SalesService`/`SalesEditService` ya no inyectan `KdsGateway`. Endpoints `/kds/*` y `/public-display/*` **no existen**. `KdsService.ready` reemplazado por `SalesService.markWebReady`. La asignación de `turnNumber` se quitó de `confirmPayment` + `syncOffline`.
- **Tipos:** `packages/types/src/kds.ts` y `public-display.ts` borrados. `turnNumber` quitado de `SaleSchema`, `ShiftSessionOrderSchema`, `PublicWebOrderSchema`. `ReceiptData`/`ComandaData` (domain) sin `turnNumber` (el ESC/POS imprime `PEDIDO #recibo`; offline imprime el provisional `OFF-N`).
- **App Flutter:** `apps/kds-flutter/` **borrada** (1.5G) + su job `flutter` en `.github/workflows/ci.yml`.
- **POS:** `features/turn/` borrado (TurnPanel, ReadyChimeWatcher, ManualCallSection, ready-chime), ruta `/turnos` y su tab en `PosNav`. `useKdsLiveRefresh` + `sales/api/kitchen.ts` borrados (usaban `/ws/kds`). El historial muestra `#recibo` (no "Turno N").
- **TV (public-display app):** capa de turno borrada (`useDisplayStream`, `TurnBadgeCircular`, `WhiteFlashOverlay`, `useTurnChime`, `useStreamWatchdog`, `server.ts`, CSS `.turn-*`). El SSE `/public-display/stream` ya no se consume.

### Conservado (NO tocar pensando que es del turnero)
- **TV sigue viva** mostrando **productos + publicidad + música**: `BrollStage` (carrusel B-roll), `useBrollConfig` (consulta `/api/display/broll` cada 5 min), `useAmbientMusic`, kiosk guards, wake lock. El módulo `apps/api/src/display/` (B-roll/música configurable por el dueño en `/turnero` admin) queda intacto.
- **Pedidos web** (`/ws/pos` `PosGateway`, `features/web-orders`) siguen vivos. Única acción de cocina del cajero: "Marcar listo".
- Rol `COCINERO` + `@KitchenAccess` + endpoints de producción (`/subproducts/:id/produce`, `/subproducts/production-status`) + biblia (`/recipe-book`) + inventario **siguen vivos** para la futura app web de cocina.
- **DB sin migración:** columnas `sales.turn_number`/`ready_at`/`called_at` + enums `EN_PREPARACION`/`LISTO_DESPACHO`/`ENTREGADO` quedan **dormidos** (git es el archivo; cero riesgo de migración). El audit action `KDS_ORDER_DELAYED` se conserva para leer histórico (nunca se emite de nuevo).

### Tests e2e ajustados
- `sales-edit.e2e-spec.ts` + `cogs.e2e-spec.ts`: el estado se fuerza vía `prisma.sale.update({status})` (antes lo manejaban los endpoints `/kds/*` borrados). `sales-concurrency.e2e-spec.ts`: la unicidad se valida sobre `receiptNumber` (no `turnNumber`). `auth-revocation.e2e-spec.ts`: el test de revocación WS apunta a `PosGateway` (el `KdsGateway` ya no existe).

---

## 7.v11 App de cocina (`apps/cocina`) — 2026-06-27

> La app de cocina que §7.v10 dejó pendiente, ahora **construida** (web, responsive). Reemplaza conceptualmente al KDS Flutter borrado, pero NO es un display de pedidos (hay comanda física impresa): es la herramienta del cocinero para recetas, producción e inventario. Verificado: typecheck 13/13, lint 0, e2e 165/165 (21 suites, +11 kitchen), 5 builds Next.

### Backend nuevo — módulo `kitchen` (`apps/api/src/kitchen/`, `@KitchenAccess`)
- `GET /kitchen/stock` — todos los stockables de cocina (insumo+subproducto+reventa), **cantidades sin costos** (`Stockable[]`, que no expone `lastUnitCost`). Reusa `InventoryService.listStockables`.
- `POST /kitchen/waste` — registra **merma** (movement WASTE negativo, motivo obligatorio) vía `InventoryService.createMovement`. El cocinero NUNCA hace ajustes arbitrarios ni recepción (eso entra por facturas en admin — decisión del dueño).
- `POST /kitchen/count` — **conteo físico ciego** (batch): reusa `StockCountsService.register` por ítem; devuelve `{counted, adjusted}` SIN revelar lo esperado.
- `GET/POST /kitchen/incidents` + `POST /kitchen/incidents/:id/resolve` (`@AdminAccess`) — bitácora de incidencias del cocinero para el dueño.
- `GET /kitchen/checklist?type=OPEN|CLOSE` + `POST /kitchen/checklist/complete` — checklist apertura/cierre (una rutina por `(type, día local)`). Ítems los administra el admin: `GET/POST /kitchen/checklist/items` + `PATCH /kitchen/checklist/items/:id` (`@AdminAccess`).
- Reusa lo existente: `/recipe-book` (biblia), `/subproducts/production-status` + `/produce` (producción), `/ingredients`.
- **DB nueva** (migración `20260627160000_kitchen_module`): tablas `kitchen_incidents`, `checklist_items`, `checklist_completions` + enums `KitchenIncidentCategory`, `ChecklistType`. FK a usuario relation-less (nombre resuelto en el service vía `UsersService.namesByIds`). Audit actions nuevos: `KITCHEN_INCIDENT_LOGGED/RESOLVED`, `KITCHEN_CHECKLIST_COMPLETED`, `CHECKLIST_ITEM_CREATED/UPDATED`. ⚠️ `cleanDb` (e2e) trunca las 3 tablas nuevas.

### App `apps/cocina` (Next.js 15, responsive, puerto 3006)
- Aislamiento de cookies `cocina_*` (middleware sanea `admin_*`/`pos_*`) + `X-Client-App: cocina`. El backend `auth.controller` ganó el 3er app `cocina` en `COOKIE_NAMES`/`resolveApp`. Gate de rol = `@KitchenAccess` (COCINERO/ADMIN_OPERATIVO/DUENO).
- Secciones: **Biblia** (`/biblia`, solo lectura), **Producción** (`/produccion`), **Inventario** (`/inventario`: stock + merma + conteo ciego), **Incidencias** (`/incidencias`), **Checklist** (`/checklist`). Home = launcher.
- Admin: ruta `/cocina` (incidencias + administrar ítems del checklist) + item en el sidebar (sección Operación).

### Decisiones cerradas (NO re-discutir)
- Biblia **solo lectura** (el admin cura recetas/pasos). Recepción de insumos **NO** la hace el cocinero (rompería FIFO/COGS). Stock visible al cocinero **sin costos**. Conteo **ciego** (la pantalla de conteo no pre-llena lo esperado; el cocinero igual ve stock en la pestaña Stock — aceptable para 1 cocinero). Extras incluidos: bitácora de incidencias + checklist. PEPS/caducidad de lotes quedó para fase 2.

> ⚠️ **Dos cosas de arriba ya no son exactas — ver §7.v34.** El **conteo del
> cocinero ya NO ajusta stock**: nace PENDING y lo aprueba el admin en
> `/inventory/counts` (`adjusted` vuelve 0 siempre). Y la **producción acepta
> foto de evidencia** (`evidenceKey`). El checklist tampoco funciona como se
> describe acá: se marca tarea por tarea con autoguardado.

---

## 7.v12 Bloque de ventas 2026-07 — cuentas abiertas, descuento manual, panel de pedidos (2026-07-05)

> Cierra los ajustes #1/#2/#3/#5b/#8 y TODOS los bugs de la auditoría 2026-07 (B1-B9) +
> la limitación FIFO de la reversa de cortesías. Doc de traspaso: `AUDITORIA-Y-AJUSTES-2026-07.md`.
> Verificado: typecheck 13/13, domain 151, POS 40, e2e 22 suites/177, lint limpio.
> Migración: `20260705100000_open_tabs_and_manual_discounts`.

### Cuentas abiertas (#3)
- `sales.is_open_tab` — venta COUNTER que vive en PENDIENTE_PAGO indefinidamente (cliente conocido). `CreateSale.openTab` exige `customerName`. **Exenta del sweep** de abandonadas.
- **Comanda incremental**: `sale_items.sent_to_kitchen_qty/_at`. `POST /sales/:id/send-to-kitchen` estampa lo pendiente y devuelve ambas variantes de comanda ESC/POS SOLO con lo nuevo (tanda 2+ rotulada "ADICIÓN"). `editItems` preserva lo enviado por huella de línea. Quitar una línea ya enviada NO imprime corrección (aviso de voz — limitación documentada).
- Cobro: mismo `confirm-payment`; si la caja original cerró, `resolvePaymentShift` re-cuelga la venta de la caja abierta del que cobra. Al pagar, la comanda solo lleva lo pendiente (`sendTabToKitchen`), no re-imprime.
- POS: input **Cliente** (#1) + botones **Descuento**/**Cuenta** en el carrito (`CartMetaControls`); **`OrdersPanel`** (#2, izquierda ≥lg): cuentas abiertas (Cobrar / Agregar-editar / A cocina con badge de pendientes / Cancelar) + últimos pedidos del día. Evento global `pos:orders-changed`.
- **#8**: la comanda de ANULACIÓN (render `cancelled`, número gigante) se dispara al anular una venta pagada (VoidModal) y al cancelar una cuenta abierta con tandas enviadas.

### Descuento manual (#5b)
- Por LÍNEA (`sale_items.manual_discount_kind/value`; el monto vive en `line_discount` con `appliedPromotionId=null`) y SOBRE EL TOTAL (`sales.order_discount_kind/value/amount`). FIJO y PORCENTAJE. CHECKs defensivos en DB.
- **EXCLUYENTE con promociones**: cualquier descuento manual desactiva el motor de promos para TODA la venta (server y POS espejan la regla vía `manualDiscountAmount` en `@pos-tercos/domain/common/manual-discount.ts` — puro, testeado).
- `discount_total = Σ line_discount + order_discount_amount` (CHECK `sales_total_coherent` intacto → recibos y reportes sin cambios).
- Sin aprobación pero: motivo obligatorio (`discount_reason`), audit `SALE_MANUAL_DISCOUNT`, alerta WhatsApp al dueño (kind `manual_discount`).
- Split "por productos" deshabilitado si hay descuento sobre el total; descuentos manuales NO disponibles offline (el payload de sync no los representa).

### Fixes de auditoría (B1-B9, todos cerrados)
- **B1**: `confirmPayment` re-lee items/total DENTRO de la tx SERIALIZABLE (edición concurrente → 400, nunca cobra snapshot stale).
- **B2**: `editItems` lee TODO dentro del closure de `runSaleTxWithRetry` (un retry recomputa deltas frescos; antes duplicaba ajustes de stock).
- **B3**: P2002 de `idempotency_key` → devuelve la venta ganadora (`isIdempotencyKeyConflict`).
- **B4**: la tx del cobro re-verifica que la caja destino siga OPEN.
- **B5**: `syncOffline` valida consistencia aritmética del payload (400 a la bandeja); método deshabilitado → audit `OFFLINE_SYNC_DISCREPANCY`.
- **B6**: venta offline de otro día → audit `OFFLINE_SYNC_DISCREPANCY {kind:'cross_day_shift'}` (no bloquea).
- **B8**: catches de auditoría offline loguean con `Logger.error` (ya no mudos).
- **B9**: `GET /sales` con from/to/limit inválidos → 400.

### FIFO — reversa de cortesía con base de costo real
- `runLedgerFifo` registra los draws de cada cortesía (`sourceType='cortesia'`) y los movimientos `cortesia_reversal` (delta>0) devuelven las unidades con su costo ORIGINAL (reverso FIFO, helper `returnDraws` compartido con el void de ventas) + netean `cortesia`/`cortesiaCostBySource`. Sin lotes fantasma (el faltante NO se re-inyecta — el replay cubre toda la historia). **Desde §7.v32 el faltante además se estima y deja deuda; anular la cortesía la cancela.**

### Auditoría §1.C completa (2026-07-05) — fixes posteriores
> Pasada de auditoría con 6 agentes (FIFO, reportes, dinero, inventario/crons, código muerto, frontends). Detalle completo en `AUDITORIA-Y-AJUSTES-2026-07.md §1.C`. Verificado: typecheck 13/13, domain 154, POS 40, e2e 22 suites/179, lint limpio. Lo clave:
- **`ShiftsService.close()` es tx SERIALIZABLE** + advisory lock + guard `WHERE OPEN` + retry — un cobro concurrente al cierre ya no descuadra el arqueo (SSI aborta a uno).
- **Void/reembolso con la caja de la venta CERRADA** registra la devolución como `cash_movements OUT` (por parte de pago, method-aware) en la caja ABIERTA actual; sin caja abierta se bloquea. (`resolveRefundMovementShift`/`createRefundMovements` en sales.service.)
- **Reconciliación CSV**: la ventana de `unmatched_sale` es por días CALENDARIO (antes toda venta de la tarde del último día del extracto escapaba del flag).
- **`getTopProducts`/`getProductMargins` prorratean `orderDiscountAmount`** (#5b) — revenue concilia con `sale.total`/P&G. `voidCount` del summary por `paidAt`.
- **FIFO**: tanda sin consumos → lote `unitCost=null` (nunca $0); batch malformado aplica sus consumos; sin lotes fantasma en reversa de cortesía.
- **Scan de sugerencias**: guard `scanning` compartido entre cron y endpoint manual (evita PENDING duplicadas).
- **Admin/cocina**: doble-submit arreglado en IngredientForm/SubproductForm (`submitting` cubre la red) + `portionSize > 0`; blob leak de SlideEditModal; errores visibles en IncidentsPanel/IncidenciasView/ChecklistItemsPanel; barrels de dashboard/kitchen-admin; borrados `pos/DayHistoryModal.tsx` y `cocina/lib/api-server.ts` (huérfanos).
- Decisiones aceptadas sin cambio (documentadas en el doc de auditoría): grossMargin no resta waste/cortesía (líneas separadas del P&G), margen por producto usa receta vigente (aproximación), byMethod.count = pagos, endpoints de trigger manual sin caller de UI se conservan.

### #13 Anti-abuso del pedido web (2026-07-06)
- `POST /web/orders`: máx **3 pedidos PENDIENTES por teléfono por día** (los pagados no cuentan) → 400 con mensaje claro.
- **Kill-switch** `business_config.web_orders_enabled` (migración `20260706100000_web_orders_toggle`): el dueño pausa/reactiva pedidos web desde `/finanzas/estado` (WebOrdersToggleCard) sin deploy. API → 503; `GET /web/menu` expone `webOrdersEnabled` y la web muestra banner + bloquea `/checkout`. El 503 deliberado NO alerta al dueño como error del sistema (ServerErrorAlertFilter ignora HttpException 5xx ≠ 500).

---

## 7.v13 Calidad 10/10 — snapshots FIFO, caja offline, tx helper único (2026-07-06)

> Cierra los 3 pendientes estructurales del informe de calidad (`INFORME-CALIDAD-2026-07.md`):
> B1 (ledger FIFO O(n) creciente), B.4b (apertura de caja offline — decisión del dueño:
> se REVIERTE el diferimiento) y C2 (5 copias del retry Serializable).
> Verificado: typecheck 13/13, domain 173, POS 40, web 9, api unit 19, e2e 25 suites/191, lint 0, builds 9/9.

### Snapshots mensuales del ledger FIFO (cierra B1)
- **Domain**: `runLedgerFifo(movements, seed?)` acepta una `LedgerSeed` (lotes restantes + waste/cortesías históricos + costo por cortesía, serializable) y devuelve `endingLots` + flag `needsFullReplay`. La detección de reversa que cruza el corte es por **under-return**: si una reversa no puede devolver toda su cantidad desde los draws de la ventana, el consumo original fue pre-corte (cubre también el caso parcial venta-editada-tras-el-corte). `buildLedgerSeed(fifo, cutoffIso)`. 6 tests de equivalencia matemática (replay completo === seed+incremental, con round-trip JSON).
- **API**: tabla `ledger_snapshots` (migración `20260706150000`, `cutoff_at` UNIQUE + payload JSONB). `CogsService.runLedger(rangeFrom?)` con caché por modo (incremental/full, TTL 60s): (1) valuación/lotes/cortesías usan SIEMPRE el incremental (el seed preserva agregados completos); (2) P&G/márgenes cuyo rango empiece ANTES del corte → replay completo; (3) `needsFullReplay` → fallback automático a replay completo (nunca dato incorrecto, solo más lento). Cron mensual **día 2, 4:30 AM** + `POST /reports/admin/ledger-snapshot` (Dueño). E2E `ledger-snapshot` (4 casos).
- Consecuencia: el replay habitual procesa SOLO el mes corriente — memoria y tiempo dejan de crecer con la historia. El deadline "antes del mes 9" quedó cerrado ANTES del lanzamiento.

### Apertura de caja OFFLINE (B.4b — implementada)
- **Server**: `POST /shifts/sync-offline-open` + columna `shifts.offline_local_id` UNIQUE (migración `20260706160000`). Idempotente por `localId`; `openedAt` se backdatea al momento real; si ya hay caja OPEN de hoy la **adopta** (caja única; fondo distinto queda en bitácora `openingCashMismatch`); caja OPEN de día anterior o caja del día ya cerrada → 409; reloj adelantado >15 min → 400. Si la apertura fue AYER (corte cruzó medianoche) la caja nace stale → el POS obliga al arqueo de ayer antes de operar (flujo honesto). E2E `shifts-offline-open` (5 casos).
- **POS**: `OpenShiftForm` sin conexión abre LOCAL (IndexedDB singleton `offlineShiftOpen`) y navega a vender (hard nav, el SW sirve la página cacheada); al recargar muestra el estado pendiente. El sync-engine drena la apertura **ANTES** que las ventas en cada drain (las ventas necesitan caja en el server); su fallo no bloquea las ventas. SW **v4**: warm-up de `/shift/open`; fuera `/turnos` (ruta muerta de §7.v10).

### Helper único de tx Serializable (cierra C2)
- `apps/api/src/common/tx.ts`: `isSerializationFailure` + `runWithSerializationRetry(work, maxAttempts=16)`. Reemplaza 5 copias divergentes (sales/shifts/stock-counts/production/workers-weekly). `SALE_TX_OPTS` (política de timeout del cobro) sigue en sales. NO volver a copiar el predicado — importar de `common/tx`.

---

## 7.v14 Día de NEGOCIO de la caja — corte 4 am (2026-07-09)

> Decisión del dueño: el local vende de madrugada. La CAJA ya no corta a medianoche —
> su "día" va de **4:00 am a 3:59 am** hora local (`BUSINESS_DAY_CUTOFF_HOUR = 4` en
> `@pos-tercos/domain/common/business-day.ts`: `startOfBusinessDay` / `businessDayWindow` /
> `sameBusinessDay`, puros + 12 tests). Verificado: domain 185, e2e 25 suites/208 (+3 del corte),
> POS 63, typecheck 13/13, lint 0.

### Qué cambió (solo la OPERACIÓN de la caja)
- **Guard stale** (`ShiftsService.startOfBusinessToday`): la caja abierta el jueves 5 pm sigue operable (vender, cobrar, movimientos) hasta las 3:59 am del viernes. A las 4:00 am pasa a stale → `StaleShiftGate` obliga el arqueo antes de seguir.
- **"Una caja por día"** (`open` + `syncOfflineOpen`): la ventana es el día de negocio. Cerrar a las 2 am y reabrir a las 3 am sigue bloqueado (mismo día de negocio); la caja del día siguiente abre normal desde las 4 am — cerrar de madrugada YA NO consume el cupo del día siguiente.
- **B6 offline** (`sales-offline.service`): el audit `cross_day_shift` compara día de negocio (venta 23:50 sincronizada 00:10 ya no alerta falso).
- **POS `startOfTodayIso`** (`apps/pos/src/lib/dates.ts`): las vistas operativas (historial, panel de pedidos, modal web) muestran "el día" desde el corte de las 4 am — a la 1 am el cajero sigue viendo la operación de la noche.

### Qué NO cambió (decisión explícita del dueño — NO "corregir")
- **La atribución contable de las ventas sigue en día CALENDARIO por `paidAt`**: lo vendido hasta las 23:59 es de ese día; lo cobrado a la 1 am cae al día siguiente en reportes/P&G/dashboard. El Z-report de la caja del jueves incluye la madrugada (agrupa por `shiftId`) — es esperable que Z-report ≠ reporte diario de ventas en noches que cruzan medianoche; no es un bug.
- Nómina/costos fijos/tesorería/promos (fecha-solo), checklist cocina, límite anti-abuso web (3/día por teléfono) y crons siguen en día calendario. El snapshot FIFO (día 2, 4:30 am) queda justo después del corte — alineado.

---

## 7.v15 Cuentas abiertas al cerrar caja — resolver antes de cerrar (2026-07-09)

> Decisión del dueño: una cuenta abierta (`isOpenTab` + PENDIENTE_PAGO) que quedó sin cobrar
> ensuciaba el reporte de la sesión cerrada (colgaba del `shiftId` de una caja muerta). Ahora
> el modal de cierre **pregunta** por cada cuenta abierta de esa caja antes de dejar cerrar.

### Comportamiento
- **POS `CloseShiftModal`**: si la caja tiene cuentas abiertas sin cobrar, muestra `OpenTabsResolver` (feature `sales`) y "Cerrar turno" queda deshabilitado hasta que no quede ninguna. Por cuenta, 3 acciones:
  - **Cobrar** → `CheckoutModal` normal (la plata entra a ESTA caja; el arqueo se recarga vía `loadArqueo`).
  - **Traspasar** → `POST /sales/:id/carry-over` suelta el `shiftId` (a NULL): sale del arqueo/reporte de la caja que se cierra, sigue PENDIENTE_PAGO y se cobra en la caja abierta cuando se pague (`resolvePaymentShift` la re-cuelga). Escape honesto para "el cliente sigue comiendo".
  - **Cancelar** → `POST /sales/:id/cancel` (CANCELADO_NO_PAGO); si ya fue a cocina, imprime comanda de anulación (#8).
- **Backend `SalesService.carryOverOpenTab`**: solo cuentas abiertas sin cobrar; guard condicionado (`updateMany` WHERE PENDIENTE_PAGO+isOpenTab) contra carrera con un cobro concurrente; idempotente; audit `SALE_CARRIED_OVER {fromShiftId}`. No toca stock (la cuenta abierta nunca descontó) ni el efectivo esperado (PENDIENTE_PAGO ya excluido).
- **El gate es solo de UI**: `close()` del backend sigue permisivo (admin/offline). Sin cambio de esquema.

### Verificado
- e2e `open-tabs-discounts` 13/13 (traspaso saca de la sesión + idempotencia + cobro re-cuelga + rechazo si no es cuenta abierta). POS 63, typecheck 13/13, lint 0.

> ⚠️ **Deuda de tests ajena a esto (feature de categorías en curso, sin commitear):** `products.create` ahora exige que la categoría exista (`ProductCategoriesService.resolveCanonicalName`) y `cleanDb` NO trunca `product_categories`. Los e2e que crean productos con categorías hardcodeadas **fallan en el `beforeAll`** contra una DB de test recién migrada hasta sembrar las categorías (ver `productCategory.createMany` agregado en `open-tabs-discounts`). Conviene centralizar ese seed en el bootstrap de e2e antes de commitear categorías.

---

## 7.v16 Medios de pago DINÁMICOS — el enum PaymentMethod deja de existir (2026-07-16)

> Decisión del dueño: poder **crear/editar/borrar** medios de pago desde el admin (no solo
> habilitar los del enum). Se retiran **Daviplata** y **QR Bancolombia**. Verificado:
> typecheck 13/13, lint 0, domain 190, POS 63, e2e payment-methods 9/9 + split 7/7 + live smoke.
> Migración: `20260716120000_dynamic_payment_methods`. **Supersede** §7.v7 ("catálogo = enum
> PaymentMethod") y la línea de §5 que lista el enum `PaymentMethod`.

### Qué cambió
- **`payment_method_settings` es la fuente de verdad de la IDENTIDAD del método.** El enum
  Prisma `PaymentMethod` **se eliminó**; `sale_payments.method`, `cash_movements.method` y
  `sales.payment_method` pasaron a **texto** (los valores históricos `DAVIPLATA`/`QR_BANCOLOMBIA`
  quedan legibles como texto). Columnas nuevas: `code` (PK, era `method`), `name` (label editable),
  `is_cash`, `requires_verification`, `reconciliation_source` (`NEQUI_CSV|BANCOLOMBIA_CSV|null`,
  CHECK), `is_system`. Built-ins tras la migración: **CASH** (Efectivo, sistema, efectivo, no
  borrable), **TRANSFER** (Transferencia, digital, recon Bancolombia), **CARD** (Tarjeta, digital,
  off), **NEQUI** (Nequi, digital, recon Nequi, off). Daviplata/QR **borrados del catálogo**.
- **Tipos** (`packages/types/src/sales.ts`): `PaymentMethod = string`; `PaymentMethodCodeSchema`
  (`z.string`); `PaymentMethodEnum` queda como alias deprecado (= string) para compat. Se ELIMINÓ
  el hardcode `DIGITAL_PAYMENT_METHODS` — la "digitalidad" (pide verificar comprobante) la define
  el flag `requiresVerification` **por método**, no el code. `PAYMENT_METHOD_LABELS` queda solo
  como **fallback** de built-ins + históricos; el label vivo sale del catálogo (`paymentMethodLabel`).
  Schemas nuevos: `CreatePaymentMethodSchema`, `UpdatePaymentMethodSchema`.
- **API** (`payment-methods` module): `GET /payment-methods` (habilitados, cajero) · `GET /all`
  (admin) · **`POST`** (crear custom: siempre digital, `code` = slug UPPER_SNAKE del nombre, único)
  · **`PATCH /:code`** (name/enabled/requiresVerification/reconciliationSource/sortOrder) ·
  **`DELETE /:code`** (rechaza `isSystem`; nunca deja 0 habilitados). Se eliminó el bulk `PUT`.
  El service expone `enabledSet`/`requiresVerificationSet`/`methodsForReconciliation(source)`;
  `SalesService.assertPaymentParts` y `ReconciliationService` leen del catálogo (ya no hardcodean).
- **UI**: admin `/medios-pago` con CRUD completo (agregar/editar/borrar/habilitar + verificación +
  reconciliación). Cobro POS/admin (selector, cuenta dividida, cambiar-pago, movimientos de caja,
  confirmar pago web) rinden el **nombre** del catálogo y derivan digital de `requiresVerification`.
  Offline: el POS cachea el catálogo habilitado (localStorage) y cae a CASH+TRANSFER.

### Regla dura (NO violar)
- `CASH` es **built-in de sistema**: no se borra (cajón + arqueo de efectivo + fallback offline
  dependen de él). Los métodos custom son **siempre digitales** (`isCash=false`).
- **Deuda menor documentada**: en arqueos/reportes históricos y en el recibo térmico (ESC/POS), un
  método custom se muestra por su **code** (ej. `RAPPI`); el nombre vivo solo se resuelve en el
  cobro. Built-ins (y Daviplata/QR históricos) muestran su label siempre.

---

## 7.v17 La nómina en efectivo deja de tocar el cajón (2026-07-16)

> Bug reportado por el dueño: pagó nómina desde tesorería (bolsillo **Efectivo**, con su
> `initialCash`) y el arqueo del turno mostró **"Salidas de efectivo −$765.000"** → `expectedCash`
> negativo (−$522.500) sobre una caja abierta con $100.000. Esa plata nunca salió del cajón.
> Verificado: typecheck 13/13, lint 0, e2e 27 suites/259 (+1 de regresión).

### Causa
`WorkersWeeklyService.payWeekDays` era el **único** gasto del sistema que escribía en
`cash_movements`: con `cashAmount > 0` exigía caja abierta y creaba un `OUT`/CASH colgado del
turno (`reason = "Nómina X · semana Y"`). Costos fijos, facturas y compromisos **nunca** lo
hicieron — pagan y listo, cada uno con su `cashAmount`/`bankAmount`. La nómina era el outlier.

El modal admite además defaulteaba a `EFECTIVO`, así que el camino al cajón se disparaba solo.

### Regla dura (NO violar)
- **Los movimientos de caja son inherentes a la CAJA**: solo se crean a mano desde el POS
  (`/caja`) o por la devolución cross-caja de un void (`sales.service.ts`). **Ningún módulo
  financiero (nómina, costos fijos, facturas, compromisos, tesorería) escribe `cash_movements`.**
- El bolsillo **Efectivo de tesorería ≠ el cajón del turno**. Tesorería es la plata del negocio
  (incluye el cajón como subconjunto); el arqueo es solo el cajón de ESE turno. Si el dueño
  físicamente sacó el efectivo del cajón, **registra la salida a mano** en el POS.
- Sigue vigente el contrato de `treasury.service.ts`: tesorería **NO lee `cash_movements`**
  (evita "dos verdades"). Ya descontaba la nómina vía `payroll_week_payments.cashAmount` — el
  movement del turno era un **segundo descuento contra un saldo distinto**.

### Cambios
- `payWeekDays`: fuera el gate de caja abierta y el `cashMovement.create`. Ya no necesita
  `ShiftsService` (ni `WorkersModule` importa `ShiftsModule`). Pagar en efectivo **sin caja
  abierta ahora funciona** (antes era 400).
- `voidWeekPayment`: fuera el `IN` compensatorio y su gate de caja. Anular = `status: VOIDED`
  (idempotente por claim `WHERE status='PAID'`); la plata vuelve al bolsillo por dejar de contar
  como gasto pagado.
- `payroll_week_payments.cash_movement_id`/`shift_id` quedan **legacy** (sin migración): no se
  escriben más; los abonos viejos conservan su rastro. Nadie fuera del service los leía.
- `PayWeekModal`: el aviso ámbar "sale de la caja abierta" pasa a explicar que sale del bolsillo
  de tesorería y que si la sacó del cajón registre además la salida en el POS.
- E2E `payroll-weekly`: caso "un abono EN EFECTIVO no toca la caja" (0 movimientos +
  `expectedCash` intacto + `cashMovementId` null + pago en efectivo con la caja cerrada).

---

## 7.v18 Reversa de merma + hardening de seguridad y mobile (2026-07-25)

> Sesión de auditoría completa (viabilidad prod + ciberseguridad + mobile).
> Verificado: typecheck 13/13, lint 0, unit 933, e2e 40 suites/354, builds 8/8,
> `pnpm audit --prod` sin vulnerabilidades, 5 tests de navegador (Playwright).

### La merma ahora se puede anular (única pérdida sin camino de vuelta)
- `inventory_movements` es insert-only: una merma mal tecleada ("10 kg" en vez
  de "1 kg") solo se corregía con un ajuste manual que devolvía la CANTIDAD,
  pero el costo seguía restando del neto del P&G **para siempre**.
- El movimiento compensatorio lleva `sourceType='waste_reversal'` + `sourceId`
  = id del movimiento de merma original (una merma no tiene entidad padre, a
  diferencia de una cortesía). `runLedgerFifo` lo trata como a
  `cortesia_reversal`: devuelve las unidades con su base de costo REAL y netea
  la pérdida en `waste`. Sin lotes fantasma si la merma sobre-consumió.
- `POST /inventory/movements/:id/reverse-waste` (`@AdminAccess`), motivo
  obligatorio, reversas **parciales acumulables** (nunca más de lo mermado),
  audit `INVENTORY_MOVEMENT_WASTE_REVERSED`. Botón "Anular" en la tabla de
  movimientos, oculto cuando ya se devolvió todo.
- ⚠️ El ledger tiene caché de 60s: tras anular, el P&G refleja el cambio
  cuando vence el TTL (staleness deliberada, ver `CogsService`).

### Seguridad
- **Next 15.5.19 → 15.5.21**: traía SSRF en `rewrites` y las 4 apps proxian
  `/api` con un rewrite. **bcrypt 5 → 6** (la v6 no usa `node-pre-gyp`, que
  arrastraba `brace-expansion` vulnerable; los hashes `$2b` existentes siguen
  validando). SCA de producción: 10 avisos → **0**.
- **Cadena de suministro**: GitHub Actions clavadas a commit SHA (un tag es
  movible y el workflow de backup tiene las credenciales de R2) +
  `minimumReleaseAge: 10080`, `blockExoticSubdeps`, `trustPolicy: no-downgrade`
  en `pnpm-workspace.yaml`.
- **CSP en admin, cocina y pantalla** (la web ya la tenía; el admin, donde vive
  la plata, era la única sin ella). El `connect-src` del admin incluye el
  origen del WS de pedidos web, que en prod es otro dominio — sin eso el
  socket muere en silencio. Verificada en Chromium sobre 11 pantallas.
- SSRF en el resolvedor de links de Maps: el allowlist solo cubría el primer
  salto; ahora se revalida el destino del redirect (16 tests).
- Log injection en `POST /client-logs` (se aplanan los caracteres de control).
- **Verificado y NO era problema** (documentado para no re-auditarlo): los 259
  endpoints están gateados por rol; `GET /ingredients|/products` anulan
  `lastUnitCost` para quien no es admin/dueño (`stripCostForRole`) — el
  cocinero NO ve costos; gitleaks sobre 345 commits: cero secretos reales.

### Mobile
- La barra de la caja se desbordaba 29px en 375px ("Cerrar sesión" cortado):
  abajo de `sm` el botón pasa a ícono y "Pedidos web" a "Web".
- El botón "Agregar" del menú medía **32px en teléfono y 36px en escritorio**
  (al revés de lo que pide un pulgar) → 44px en móvil, igual los chips de
  categoría. El pie de la web reserva el alto de la barra flotante + safe-area.
- Resultado: 0 pantallas con scroll horizontal en web, caja y cocina.

### Deuda conocida (no bloquea el lanzamiento)
- **Snapshot FIFO**: `needsFullReplay` se dispara cuando una anulación revierte
  una venta anterior al corte, y es **pegajoso todo el período** (una sola
  reversa que cruce el borde del mes ⇒ todos los reportes de ese mes replican
  la historia completa). No da datos incorrectos, solo más lento. Medido a
  escala real: 12 meses = 219k movimientos = **180 ms / ~200 MB de heap**. Lo
  que hay que vigilar hacia el año 2-3 es la MEMORIA (~18 MB por mes de
  historia), no el tiempo.
- **Deriva de redondeo FIFO**: acotada en **$0,48 por cada $1.000.000** movido
  (acumulación del `roundCost` de 4 decimales). Inmaterial en COP.
- El envío cuenta como ingreso (decisión del dueño 2026-07-17): el revenue de
  *top productos* difiere del de *resumen de ventas* exactamente por la suma de
  los envíos. Es esperado — pero si el pago al domiciliario no se registra como
  gasto, el neto queda inflado.

---

## 7.v19 El pedido al proveedor se abre en WhatsApp, no se envía solo (2026-07-27)

> Decisión del dueño: pedirle a un proveedor es una conversación, no una
> notificación. El sistema arma el mensaje; **lo manda la persona desde SU
> WhatsApp**. Antes salía por el número del gateway: el proveedor le contestaba
> a un número que nadie lee y el hilo quedaba partido en dos.

### Qué cambió
- **Domain** `whatsapp/supplier-order-link.ts` (puro, 8 tests): `buildSupplierOrderMessage`
  + `buildSupplierOrderLink` → `wa.me` con el texto ya escrito. Acepta N ítems
  (hoy la UI manda uno; la puerta queda abierta a agrupar varias sugerencias del
  mismo proveedor en un solo mensaje).
- **Mensaje enriquecido** (antes: "Hola! Quisiera hacer un pedido: • Pan: 3 paquete"):
  saludo al proveedor por su nombre + de parte de qué negocio + ítems con
  cantidad en unidad de COMPRA + **el día en que se quiere recibir**
  (`neededBy`, YYYY-MM-DD local; el label dice "hoy/mañana" cuando aplica) +
  nota + dirección de entrega y teléfono de contacto (de `business_config`) +
  cierre "¿Nos confirmas si lo tienes y a qué hora lo puedes despachar?".
- ❌ **El mensaje NO habla de precios** (decisión del dueño): ni el último que
  cobró, ni estimados, ni "cotízanos". Lo que cobra se negocia en el chat;
  sacar a relucir el precio viejo ancla la conversación en el peor lugar. El
  admin SÍ muestra el último precio en el selector de proveedor — es interno,
  no viaja en el mensaje.
- **API**: `POST /:id/send-to-supplier` (enviaba) → `POST /:id/supplier-order/preview`
  (read-only, arma texto+link) + `POST /:id/supplier-order` (marca ACCEPTED).
  `PurchaseSuggestionsService` ya no llama `whatsapp.sendText` para proveedores
  (sigue haciéndolo el resumen a los admins, que va a números propios).
- **Admin**: el diálogo muestra la **vista previa exacta** del mensaje (se
  rearma con 350 ms de retraso al cambiar proveedor/cantidad/nota) y el botón
  "Abrir WhatsApp". `window.open` va primero y sin `await` en el medio — con un
  `await` antes, el navegador lo bloquea como popup.
- La sugerencia se marca ACCEPTED al abrir el chat: el sistema no puede saber si
  la persona tocó enviar, y perseguirlo no vale la pena (siempre puede
  rechazarla o volver a pedir).
- Proveedor sin teléfono ya **no es un 400**: el link viene en null y la UI lo
  explica con el botón deshabilitado.

---

## 7.v20 El cierre arquea TODA la plata: cuenta obligatoria + descuadre total (2026-07-27)

> Reportado por el dueño mirando `/shifts`: un turno cerró con "+$1.000 de
> descuadre" en el cajón mientras $25.000 de transferencias quedaban **sin
> arquear** — y esa plata no entraba en ninguna novedad. El arqueo digital era
> opcional (§7.v7) y cada pata se medía por separado contra el umbral.

### Reglas duras (NO violar)
- **Arquear la cuenta es OBLIGATORIO para cerrar.** `ShiftsService.close`
  rechaza (400, nombrando los medios) si algún método NO-efectivo con
  movimiento en el turno quedó sin contar. Contar **0 sí es arquear**; dejar el
  campo vacío, no.
- **La lista de medios a arquear la manda el server.** `GET /shifts/:id/expected-cash`
  devuelve `digital[]` (`method`, `name` del catálogo, `expected`) desde la
  MISMA función que usa el cierre (`computeDigitalExpected`) → la caja nunca
  pide un medio que el cajero no vio. El cálculo con las ventas cargadas en el
  modal es solo respaldo si esa consulta falla (el listado del modal está
  paginado; con muchas ventas se quedaría corto).
- **La novedad se dispara por el descuadre TOTAL.** Además de las alertas por
  cajón y por método, si ninguna de las dos llegó al umbral pero
  `|efectivo + cuenta| >= $5.000` se registra `SHIFT_DISCREPANCY_DETECTED`
  con `metadata.kind='combined'` (+ WhatsApp al dueño). `SHIFT_CLOSED` ahora
  guarda también `digitalDifference`.

### UI
- Caja: el arqueo de cuenta muestra "falta contar" por medio, el botón
  "Cerrar turno" queda bloqueado con el detalle de lo que falta, y el widget de
  diferencia muestra el **descuadre total** (con el desglose efectivo · cuenta).
- Admin `/shifts`: la tabla muestra **Efectivo · Cuenta · Total** por turno
  (contado arriba, esperado y diferencia debajo). Los turnos viejos con medios
  sin arquear se marcan `sin arquear` y su total queda sin calcular — sumar lo
  que falta mostraría un faltante inventado.

Verificado: e2e 42 suites/376 (+1 suite `shift-discrepancy` + arqueo obligatorio
en `shifts`), unit admin 148, typecheck 12/12, lint 0.

---

## 7.v21 Domicilios encendidos: el reparto se cierra con ENTREGADO (2026-07-27)

> El dueño reportó que la web solo ofrecía "recoger". La causa NO era código
> faltante: `WEB_DELIVERY` estaba completo desde §7.v16 pero
> `business_config.delivery_enabled` nace en `false` y nadie lo había prendido
> (switch en admin → **Web del cliente** `/publicidad` → *Domicilios*).
> Verificado: typecheck 12/12, lint 0, unit api 121 + admin 148,
> e2e **42 suites / 384** (+8 en `web-delivery`), sin migración.

### El domicilio ya no muere en "despachado"
- `LISTO_DESPACHO` significaba dos cosas a la vez: en RECOGER es el final; en
  DOMICILIO era "salió en la moto" **y también** el final — o sea que "va en
  camino" y "el cliente ya comió" eran indistinguibles para siempre y el tiempo
  de reparto no se podía medir. El enum `ENTREGADO` existía pero estaba
  **dormido desde §7.v10**: ningún código lo escribía.
- `POST /sales/:id/mark-delivered` (`@CashierAccess`) → `SalesService.markWebDelivered`:
  **solo `WEB_DELIVERY` en `LISTO_DESPACHO`**, guard condicionado por status
  (dos toques concurrentes no duplican transición ni bitácora), `sale_status_log`
  + audit `SALE_STATUS_CHANGED {by:'mark-delivered'}`.
- **Sin WhatsApp**: el cliente ya tiene la comida en la mano; avisarle es ruido.
  Por eso no se agregó un 5º flag `notified_*`.
- Cajero: botón **"Marcar entregado"** en la tarjeta del pedido + filtros
  `Listos / en camino` y `Entregados` en el modal de Pedidos web.
- Ciclo final: RECOGER `…→ LISTO_DESPACHO` · DOMICILIO `…→ LISTO_DESPACHO → ENTREGADO`.

### Otros arreglos del mismo bloque
- **Copy**: `buildPaymentInstructions` (web-orders.controller) le decía "te
  avisamos cuando esté lista para **retirar**" a quien pidió a domicilio, en la
  pantalla donde está por transferir. Ahora bifurca por `deliveryAddress`
  ("…cuando salga hacia tu dirección"). El WhatsApp ya bifurcaba; esta pantalla
  se había quedado atrás.
- **Fallback mudo**: si `/web-hero/config` no responde o no valida, la web cae a
  `EMPTY_PUBLIC_BUSINESS_INFO` → `deliveryEnabled: false`. No cierra la tienda
  (`acceptingOrders: true` a propósito) pero **apaga los domicilios sin que se
  note**. Ahora `getHeroServer` loguea el motivo — si "desaparecieron los
  domicilios", la respuesta está en los logs y no en cazar el switch del admin.
- Voseo en la tarjeta *Domicilios* del admin ("Si repartís…" → "Si repartes…").

### Tope anti-abuso configurable (deuda de tests, no de producto)
- `WEB_ORDER_MAX_PER_IP_PER_DAY` ajusta el tope diario por IP (**default 25,
  sin cambio de comportamiento**; una env var basura cae al default). Existía un
  problema real de harness: toda la suite e2e pega desde `127.0.0.1`, así que
  los tests **compartían un solo presupuesto** y los últimos morían con 429 por
  vecindad. `setup-env.ts` lo sube para e2e y `web-delivery` reemplaza el
  **storage** del throttler (no el guard: `ThrottlerGuard` va como `APP_GUARD`,
  donde `overrideGuard` no llega, y pisar ese token se llevaría auth y roles).
- El anti-abuso **no quedó sin cobertura**: `web-order-daily-limit.guard.spec.ts`
  (6 tests unit) prueba tope, aislamiento por IP, reset de ventana, default y
  env var inválida.

### Pendientes conocidos (NO son bloqueantes del reparto)
- **La vitrina no anuncia el domicilio**: no hay ni una mención en home, hero,
  barra de estado ni footer — el cliente se entera recién en el checkout.
- **El pago al domiciliario no tiene campo propio**: el ingreso del envío está
  separado (`deliveryRevenue`/`foodRevenue` en el P&G, §7.v18) pero el egreso se
  registra a mano; si se olvida, el neto queda inflado por lo pagado al repartidor.

---

## 7.v22 El aviso al cliente lo manda el cajero, no el sistema (2026-07-27)

> El dueño reportó que al asignar el envío la caja decía "Avisado" sin que se
> notara ningún envío. Auditando aparecieron **tres capas de falsa confianza
> apiladas**. Verificado: typecheck 12/12, lint 0, domain 357, admin 156,
> e2e 44 suites / 398. Sin migración.

### Lo que estaba pasando
1. **No había proveedor configurado.** Sin `KAPSO_*` el factory cae al
   `MockWhatsAppAdapter`. **Ningún cliente recibió nunca un WhatsApp** — ni el
   del envío, ni instrucciones de pago, ni "pago confirmado", ni "listo".
2. **La base de datos registraba `sent`.** El mock devolvía `ok:true` y
   `NotificationService` escribía la fila igual. La tabla de auditoría mentía.
3. **El badge no miraba nada**: `const assigned = sale.deliveryFee > 0` — decía
   "Avisado" porque había un número en el campo del envío.

### Decisión del dueño: aviso MANUAL por wa.me
Como el pedido al proveedor (§7.v19): el sistema escribe el mensaje, **lo manda
la persona desde SU WhatsApp**. No necesita chip dedicado, ni número registrado
en Meta, ni templates aprobados — y el cliente responde en el hilo de siempre.

- `WhatsAppProvider.delivers?: boolean`. El mock lo declara `false` y
  `notify()` **sale sin tocar nada**: ni marca el flag ni escribe la fila. El
  pedido queda "sin avisar", que es la verdad.
- `POST /sales/:id/whatsapp/:stage[?force=true]` → `NotificationService.buildManualLink`:
  arma el `wa.me` con **el mismo texto** que enviaría el automático
  (`buildNotificationMessage` — una sola fuente para que no cambie la voz el
  día que se encienda Kapso), marca el flag y registra `status:'manual'`
  (distinto de `sent`: el histórico dice quién avisó). Sin `force`, reavisar da
  400.
- **`Sale.notified`** en el DTO (`{paymentInstructions, paymentReceived,
  readyForPickup, canceled}`): la caja ya puede distinguir avisado de sin avisar.
- Botón en los 4 momentos + el inicial de RECOGER, elegido por
  `whatsappStageFor(sale)` (puro, 8 tests). Un domicilio **sin envío cotizado no
  ofrece avisar**: el total no es real todavía.
- `window.open('', '_blank')` **antes** del `await` y luego `location.href` — con
  un await en el medio el navegador lo bloquea (piedra ya conocida de §7.v19).

### El mensaje del envío ahora muestra el desglose
`Total: $45.000 ($38.000 del pedido + $7.000 de domicilio)`. Antes decía solo el
total y "ya incluye el domicilio" — al cliente le acaba de subir el número que
vio en la web y ese es justo el dato que va a querer discutir.

### Tests: dos premisas, dos suites (NO mezclar)
- `whatsapp-manual.e2e-spec.ts` — **sin** proveedor (el mock real): verifica que
  no se envía Y que no se finge.
- `web-delivery` / `web-orders` / `whatsapp-retry` — usan
  `withDeliveringWhatsApp()` (helper en `test/helpers/`): prueban el camino
  AUTOMÁTICO, que sigue vivo para cuando exista Kapso.

---

## 7.v23 La dirección manda: Google Places + candado real de zona (2026-07-27)

> Verificado: typecheck 12/12, lint 0, e2e 44 suites / 398 (+14 de
> `web-address`). Sin migración.

### El bug de fondo: se medía la cosa equivocada
Había dos datos que no se hablaban: `deliveryAddress` (texto libre, a dónde va la
comida) y `customerLat/Lng` (**GPS del navegador**, dónde está el teléfono). El
radio validaba **el GPS**. Quien pedía desde el trabajo para su casa se medía
desde el trabajo; quien estaba parado en la puerta del local podía escribir una
dirección a 20 km y pasaba.

### Ahora
- **Puerto `AddressProvider`** en domain (`suggest` / `resolve`), con
  `GoogleAddressAdapter` (Places New, sesgado a `regionCode:'co'` + radio del
  local) y `StubAddressAdapter` determinístico para dev/tests sin llave ni
  cuota (una dirección con "lejos" cae a ~50 km).
- **La llave NUNCA va al navegador**: el autocompletado pasa por
  `GET /web/address/suggest` (40/min por IP) y `POST /web/address/resolve`
  (20/min). Es un endpoint público y cada búsqueda cuesta plata.
- **Coordenadas FIRMADAS (`addressToken`, HMAC, TTL 1h)**: el server resuelve,
  firma `{formatted, lat, lng, exp}` y el navegador solo transporta el sobre.
  Sin esto el candado sería decorativo — bastaría editar el lat/lng del body. Y
  evita pagar una segunda resolución al crear el pedido.
- **Candado real**: con `ordersRespectRadius` activo, un domicilio **sin token
  válido se rechaza** ("elige tu dirección de la lista"), y fuera del radio
  también. El GPS ya no participa de la decisión (sí se guarda: abre el mapa).
- Web: `AddressAutocomplete` (debounce 350 ms, session token de Google para no
  pagar cada tecla) reemplaza el input libre y el `LocationCheck` por GPS.
  Torre/apto/portería quedan en campo aparte — **no se geocodifican** y son lo
  que el repartidor necesita.
- Google devuelve precisión variable; se expone (`exact|interpolated|approximate`)
  y la web avisa "ubicación aproximada". A 3 km de radio esa diferencia decide.

### Config vigente (dev)
`delivery_enabled=true`, `orders_respect_radius=true`, `order_radius_km=3`.
**En prod hay que replicarlo desde admin → Web del cliente → Domicilios** (son
datos, no código) y setear `GOOGLE_MAPS_API_KEY`; sin la llave corre el stub, que
inventa direcciones.

### Decisiones tomadas (NO revertir sin preguntar)
- **Bloquear, no avisar** (decisión del dueño 2026-07-27): revierte
  "el radio es un filtro, no un candado" (§7.v13 / 2026-07-16). Aquello tenía
  sentido cuando dependía de un permiso de GPS que se puede negar; con la
  dirección verificada, ya no.
- **Línea recta** (haversine), no distancia de manejo: no se agrega otra API
  paga. A 3 km el error de recorrido pesa — si empieza a rechazar gente que sí
  se alcanza, subir el número antes que cambiar el método.

### Pendiente conocido
`WEB_ORDER_MAX_PER_IP_PER_DAY` (§7.v21) y el throttle de direcciones son **por
IP y en memoria**: siguen atados al invariante `numReplicas:1`.

---

## 7.v24 El domicilio NO es ingreso: es plata de un tercero (2026-07-27)

> **REVIERTE la decisión de §7.v18 / 2026-07-17** ("el envío cuenta como
> ingreso"). El dueño lo vio en `/reports/sales` y lo llamó "un gran error": el
> cobro del domicilio **no se lo queda el negocio**, se lo lleva el repartidor.
> Contarlo como ingreso inflaba ventas, ticket promedio y —peor— el margen
> bruto, porque el envío no consume inventario (COGS 0).
> Verificado: typecheck 12/12, lint 0, unit todo verde, e2e 44 suites / 399.
> Sin migración.

### La regla (NO volver a invertirla sin decirlo acá)
- **`revenue` = lo que se queda el negocio.** En `sales-summary`, heatmap, P&G y
  estado financiero: `Σ(total) − Σ(deliveryFee)`.
- **`deliveryCollected` = plata de terceros** recaudada. Se reporta —hay que
  arquearla y hay que pagarla— pero NUNCA se suma a los ingresos. Reemplaza a
  `deliveryRevenue`; `foodRevenue` **se eliminó** (era idéntico al nuevo
  `revenue`, dos nombres para lo mismo).
- **`byMethod` SÍ incluye el envío**: es la plata que físicamente entró por cada
  medio, y es contra eso que se arquea y se concilia con el banco. De ahí la
  identidad `Σ byMethod = revenue + deliveryCollected`, que la UI explica en
  vez de esconder (si no, "por método de pago" parece no cuadrar).
- **Caja y arqueo no cambian**: el efectivo del domicilio está en el cajón. Si
  el dueño le paga al repartidor, eso es una **salida de efectivo** registrada a
  mano en el POS (§7.v17: ningún módulo financiero escribe `cash_movements`).

### Efecto colateral bueno
La deuda de §7.v18 ("el revenue de *top productos* difiere del de *resumen de
ventas* exactamente por la suma de los envíos") **queda cerrada**: ahora los dos
excluyen el envío y coinciden. Hay un invariante que lo fija en
`math-invariants`.

### Otros arreglos del mismo bloque
- **`WEB_DELIVERY` crudo en pantalla**: los dos mapas de etiquetas de
  `reports-sales` tenían solo COUNTER y WEB_PICKUP, así que el dueño leía el
  nombre del enum. Ahora hay **`SALE_TYPE_LABELS` / `saleTypeLabel()` en
  `packages/types`** (misma solución que `SALE_STATUS_LABELS`): una sola fuente,
  imposible olvidar un tipo nuevo en una app.
- **El detalle del pedido dice cuánto es domicilio** (modal del cajero y fila
  expandida del reporte), con el "queda en el negocio" al lado. Antes el salto
  entre subtotal y total no tenía explicación.
- **Recibo del pedido web**: `ConfirmWebPaymentModal` mandaba la comanda a
  cocina pero **no imprimía la factura** (el mostrador sí). Se agregó, con el
  mismo best-effort.
- **Pedidos web en el panel de Vender**: `OrdersPanel` consultaba
  `type: 'COUNTER'`, así que un pedido web cobrado no aparecía en "Últimos
  pedidos" aunque sí estuviera en Historial.
- **Envío + aviso en un solo toque**: `DeliveryFeeField` guarda la tarifa y abre
  WhatsApp en la misma acción (antes eran dos botones seguidos para una sola
  idea). `whatsappStageFor` devuelve null para domicilio sin cobrar — ese aviso
  lo dispara el campo del envío.
- Copy: "N pedido llevan más de 10 min sin completarse" → concordancia y
  "sin **cobrarse**" (el contador solo mira `PENDIENTE_PAGO`, no cocina).

---

## 7.v25 La web del cliente deja de contar el progreso del pedido (2026-07-27)

> Decisión del dueño: el avance del pedido lo marca el cajero a mano y en la
> práctica no siempre ocurre. Una barra "Recibido → Preparando → Listo" que
> nunca avanza es peor que no tenerla: promete algo que no va a pasar.
> Verificado: typecheck 12/12, lint 0, unit todo verde, e2e 44 suites / 399.

### La web muestra TRES desenlaces, no ocho estados
| Desenlace | Cuándo | Qué ve el cliente |
|---|---|---|
| Esperando tu pago | `PENDIENTE_PAGO` | Cómo pagar + botón de WhatsApp (lo único accionable) |
| Pago confirmado | `PAGADO` y cualquier avance posterior | Su número de pedido; el resto llega por WhatsApp |
| Cancelado | `CANCELADO_*` / `VOID` | Que no se completó |

- **Borrado** `StatusTimeline` (las 3 pastillas de progreso) y el "Tiempo
  estimado: listo en ~20 min" — nada respaldaba esa promesa.
- `PAGADO` pasa a ser **terminal para la web**: el poller deja de consultar ahí
  (antes seguía hasta `LISTO_DESPACHO`, gastando requests para redibujar lo
  mismo) y el banner de "pedido en curso" se limpia. `isTerminalStatus` quedó
  como **fuente única** — el poller tenía su propia copia y se habían
  desincronizado.
- El **domicilio va antes del total** en el detalle: puesto después, el total se
  leía como si le faltara sumar algo.

### Lo que NO se tocó
Los botones del cajero (**Marcar listo · Marcar despachado · Marcar entregado**)
y los mensajes de WhatsApp **siguen existiendo**. El canal de avance es WhatsApp,
no la página.

> ⚠️ **Consecuencia operativa**: si el cajero no usa esos botones, los pedidos se
> quedan en `PAGADO` para siempre — se acumulan en "Por preparar" del modal de
> Pedidos web y ningún domicilio llega nunca a `ENTREGADO` (§7.v21), así que el
> tiempo de reparto no se puede medir. El cliente igual no se entera: la web ya
> no promete ese avance.

---

## 7.v26 Cerrado = no se arma pedido · el chat se abre solo (2026-07-27)

> Dos ajustes del dueño sobre la web del cliente. Verificado: typecheck 12/12,
> lint 0, unit todo verde, e2e 45 suites / 412.

### Con el local cerrado no se puede hacer crecer el pedido
Antes solo se bloqueaba el checkout: el cliente armaba todo y chocaba al final.
La regla ahora es una: **cerrado ⇒ el pedido no crece.**

| Acción | Cerrado |
|---|---|
| Ver el menú y los precios | ✅ |
| Tocar un producto (abrir el picker) | ❌ |
| Sumar cantidad en el carrito | ❌ |
| Quitar / vaciar | ✅ |
| Ir a pagar | ❌ |

- El card dice **"Cerrado"**, NO "Agotado": el producto existe y mañana se
  vende igual — reusar el cartel de agotado mentiría sobre el motivo.
- El menú se sigue leyendo a propósito (quien mira a las 3 pm es el cliente de
  las 5) y el carrito **no se borra**.
- Todo sale de `acceptingOrders` (kill-switch + horario, resueltos en el
  server): la web no recalcula nada.
- ⚠️ Depende del switch **"Fuera de horario, no aceptar pedidos web"**. En dev
  quedó prendido; **en prod hay que prenderlo desde admin** (es dato, no código).

### El chat de WhatsApp se abre al confirmar, sin botón extra
El botón "Enviar mi pedido por WhatsApp" de la pantalla de seguimiento era un
paso que —observación del dueño— la mayoría no iba a dar; y sin ese mensaje el
pedido quedaba esperando a que el cajero se acordara de escribir.

- **El motivo técnico que lo justificaba ya no existía**: se puso para que el
  cliente escribiera primero y se abriera la ventana de 24 h de la Cloud API.
  Desde §7.v22 los avisos salen del WhatsApp **personal** del cajero — no hay
  ventana ni templates que respetar.
- Ahora `CheckoutForm` abre el chat **dentro del gesto de confirmar**
  (`window.open('', '_blank')` ANTES del `await`, luego `location.href` — la
  misma piedra del pop-up de §7.v19).
- `SendOrderByWhatsApp` **queda** como respaldo, en tono secundario y al final:
  cubre pop-up bloqueado, pestaña cerrada o volver al link horas después.
- Beneficio operativo: el mensaje entrante le llega al cajero **a su teléfono**,
  que es una señal más fuerte que un badge en el POS.

---

## 7.v27 El domicilio en el cierre de caja: contado pero marcado (2026-07-27)

> El dueño reportó que el cierre "tiene en cuenta el valor del domicilio".
> Verificado contra los datos: el **efectivo esperado NO lo incluía** (sus dos
> domicilios se pagaron por transferencia). Lo que sí lo incluía eran las
> **líneas de ventas** del reporte — inconsistencia con §7.v24, que dejó los
> reportes netos pero no tocó el Z del turno.
> Verificado: typecheck 12/12, lint 0, unit 165 admin, e2e 45 suites / 412.

### La regla (NO invertirla sin leer esto)
Un domicilio pagado **en efectivo** deja esa plata **físicamente en el cajón**.
Por eso `expectedCash` la sigue esperando: si no lo hiciera, cada domicilio en
efectivo produciría un **sobrante fantasma** en el arqueo. La plata se descuenta
cuando se le paga al repartidor, registrando una **salida de efectivo** (§7.v17:
los movimientos de caja se hacen a mano en el POS).

| Cifra | Domicilio | Por qué |
|---|---|---|
| `totalSales` (vendido) | **excluido** | No es ingreso del negocio |
| `byMethod` / `cashSalesTotal` | **incluido** | Es la plata que entró; se arquea contra esto |
| `expectedCash` | **incluido** | Está en el cajón |

De ahí la identidad `Σ byMethod = totalSales + deliveryCollected`.

### Lo que se agregó
- `deliveryCollected` y **`deliveryCashCollected`** en `ShiftSummary`. El
  segundo es la parte que entró en efectivo (prorrateada por la porción CASH en
  cuentas divididas): el Z-report avisa en ámbar **"de lo esperado, $X son
  domicilios cobrados en efectivo: son del repartidor"**, para que el cajero
  sepa cuánto de lo que cuenta se va a ir.
- El pie del Z pasó de "Total ventas del turno" a **"Vendido en el turno"**
  neto, más "· más $X de domicilios (no son ingreso)".
- 7 tests nuevos en `shift-summary.test.ts`, incluido el prorrateo de cuenta
  dividida y el caso "domicilio por transferencia no ensucia el efectivo".

### Bug de fondo encontrado
`ShiftZReport.tsx` declaraba **su propia copia** de `interface ShiftSummary` con
4 campos. Por eso agregar datos al resumen no llegaba al reporte. Ahora importa
el tipo real — un tipo duplicado por componente es una desincronización
esperando a que alguien agregue un campo.

### Barrido posterior: 3 pantallas más contaban el envío como ingreso
§7.v24 neteó el resumen de ventas y el P&G, pero **quedaron tres sumando
`total` bruto**. Encontradas revisando todos los `_sum: { total }` y `+= s.total`
del backend:

1. **Dashboard de inicio** (`getDashboardSummary`): ingresos del día **y** el
   comparativo de la semana pasada. Se netean los DOS lados — netear solo hoy
   habría inventado una caída en el WoW%.
2. **Estado financiero** (`finance-summary`): `revenue` del mes y, con él, el
   `netCash` (ingresos − pagado).
3. **Resumen diario del dueño (IA)**: mezclaba las dos escalas —
   `digitalRevenue = totals.revenue (NETO) − cashRevenue (BRUTO)`—, así que con
   un domicilio en efectivo salía **negativo**. Ahora lo digital se suma de su
   propio lado.

**Correctos, verificados y NO tocados:** la conciliación bancaria (matchea
`sale_payments.amount`, que es lo que llegó al banco), `byMethod`,
`cashSalesTotal` y `expectedCash`. Tesorería sigue en bruto a propósito: mide
plata en bolsillos reales, y el envío por transferencia **sí** entró a la cuenta
(la deuda ahí es que el pago al domiciliario no se registra en ningún lado).

Invariante nuevo en `math-invariants`: *"ninguna pantalla de ingresos cuenta el
envío, y lo cobrado sí"* — recorre resumen, dashboard y byMethod en un solo caso.

### Aviso del efectivo (corregido tras aclaración del dueño)
El efectivo de un domicilio **se le paga directo al domiciliario: no entra al
cajón**. Por eso, si aparece un domicilio registrado como cobrado en efectivo,
el Z avisa que el esperado lo está contando de más — en vez de sugerir
registrar una salida que no corresponde a esta operación.

---

## 7.v28 El domicilio sale del arqueo y pasa a ser UN dato de decisión (2026-07-27)

> Regla del dueño, sin excepciones: *"ese dinero no es del negocio ni se cuenta
> para cierres de caja, arqueos, ventas"*. Y un único dato que sí quiere:
> **cuánto se llevan los domiciliarios**, para saber cuándo conviene contratar.
> Verificado: typecheck 12/12, lint 0, unit 165 admin, e2e 45 suites / 414.

### Fuera del efectivo esperado
`computeExpectedCash` ahora **resta el envío** de la porción cobrada en efectivo
(prorrateado en cuentas divididas). Razón operativa: **el efectivo del domicilio
se le paga DIRECTO al domiciliario y nunca entra al cajón** — el repartidor solo
devuelve lo de la comida. Antes se esperaba y cada domicilio en efectivo habría
marcado un faltante inventado.

Invariante nuevo: *"un domicilio cobrado en efectivo NO sube el efectivo
esperado"* (paga 13.000, el cajón espera 5.000).

### El dato: `DeliverySpendCard` en /finanzas/estado
Total del mes + cantidad + promedio por entrega, con la comparación explícita
contra lo que costaría un repartidor propio. **Tarjeta aparte, NO dentro del
P&G** — y se quitó de ahí la línea que había: no es venta (el negocio no se
queda el peso) ni gasto propio (lo paga el cliente), así que dentro del P&G
volvía a mezclarse con la plata del negocio.

### Único lugar donde el envío SIGUE contando (y por qué)
El **arqueo digital**. Un domicilio pagado por transferencia **sí entró a la
cuenta**: si el esperado lo excluyera, el cajero contaría el banco y vería un
sobrante en cada domicilio — con alerta de descuadre al dueño (§7.v20) cada vez.
El arqueo digital no es una cifra de ventas: es "cuánto hay en la cuenta".

### Segunda pasada: el envío desaparece de TODA la caja
El historial de arqueos llamaba **"Ingresos"** a la suma de `byMethod`, y
`ShiftSessionSummary.totalRevenue` venía bruto. Al mostrarlo separado el dueño
fue claro: **es ruido**. Los domiciliarios cobran **en el momento**, no por días
— no hay nada que conciliar ni que entregar después, así que verlo en un arqueo
no aporta.

- `totalRevenue` (sesión) pasa a **neto**; `ShiftSessionOrder` lleva su
  `deliveryFee` y el resumen expone `deliveryCashCollected` (uso INTERNO: netear
  la fila de efectivo).
- `ArqueoDetail`: **"Ingresos" → "Cobrado"**, la fila de efectivo va neta y
  **no hay línea de domicilios**. Ídem el Z de cierre y el detalle de `/shifts`.
- **Reporte de ventas: `byMethod` también va NETO** (prorrateado por método).
  Antes sumaba más que "Ingresos" y hacía falta un párrafo explicándolo; ahora
  cuadra exacto y no hay nada que explicar. Invariante:
  `Σ byMethod === totals.revenue`.

**El envío se ve en UN solo lugar: la tarjeta "Domicilios del mes"**
(Finanzas → Estado). Total, cantidad y promedio, para decidir cuándo conviene
contratar un repartidor propio.

### Mapa final del envío
| Dónde | ¿Aparece el envío? |
|---|---|
| Ventas, ingresos, P&G, dashboard, estado financiero, `byMethod` | **No** |
| Cierre de caja, arqueo del cajón, historial de arqueos, detalle de sesión | **No** |
| Arqueo digital y conciliación bancaria | **Sí, en el número** (el banco lo recibió) pero **sin línea propia** |
| Tarjeta "Domicilios del mes" (Finanzas) | **El único lugar donde se muestra** |

⚠️ Si un domicilio se paga por transferencia y al repartidor se le da efectivo
del cajón, esa salida hay que registrarla en Caja como cualquier otra — si no,
el arqueo marca faltante. El sistema ya lo soporta; no hay automatismo.

---

## 7.v30 El envío NUNCA está en el arqueo, en ningún medio (2026-07-28)

> Aclaración final del dueño: **"entran pero salen al momento… no hay un cierre
> de caja donde no se hayan pagado todos los domicilios"**. Al repartidor se le
> paga al entregar, siempre. Entonces al cerrar esa plata YA SALIÓ, de cualquier
> medio — y el arqueo no debe esperarla.
> Verificado: typecheck 12/12, lint 0, unit 165 admin, e2e 45 suites / 416.

### La regla, ahora sin excepciones
`expectedCash` **y** `computeDigitalExpected` restan el envío, prorrateado por
la parte que pagó cada medio. Ídem `ShiftSessionSummary.byMethod`, que es de
donde leen el historial de arqueos y el detalle de `/shifts`.

Consecuencia buscada: **ningún total de caja incluye el domicilio** — ni el
esperado en efectivo, ni el de cuenta, ni el total del turno, ni en el admin.
Invariante: en el detalle de sesión, `Σ byMethod === totalRevenue`.

### Se descartó el registro manual de pago al domiciliario
Una versión intermedia agregó `POST /sales/:id/delivery-payout` + un vínculo
`cash_movements.sale_id` para registrar a mano "le pagué al repartidor". **Se
revirtió entero** (código y migración, nunca se commiteó): si el pago es
automático y garantizado en cada entrega, pedirle al cajero que lo registre es
un paso que nunca va a fallar de forma útil — solo ruido. Se deja anotado para
no reinventarlo.

⚠️ El corolario que hay que aceptar: el sistema **asume** que todo domicilio se
pagó. Si alguna vez no fuera así, el arqueo mostraría un sobrante por ese monto.
Es el trade-off elegido a cambio de que la caja quede limpia.

### Dónde vive el dato
Solo en la tarjeta **"Domicilios del mes"** (Finanzas → Estado): total, cantidad
y promedio, para decidir cuándo conviene un repartidor propio.

---

## 7.v31 Auditoría de estabilidad: el arqueo del cliente y la merma doble (2026-07-28)

> Auditoría cíclica pedida por el dueño (estabilidad, fugas, arquitectura,
> seguridad). Los gates ya estaban verdes al empezar: los dos bugs salieron de
> leer la lógica, no de los tests. Verificado: typecheck 12/12, lint 0,
> unit 1.079, e2e 45 suites / 417, builds 8/8.

### El badge "En caja" mostraba de más el domicilio cobrado en efectivo
`computeShiftSummary` (admin) seguía en la semántica **bruta** de §7.v27
mientras el server ya iba **neto** (§7.v30). No es un caso de borde: el badge
del topbar y `CajaPanel` usan SIEMPRE el cálculo del cliente —sin respaldo del
server—, así que en cualquier turno con un domicilio en efectivo el cajero veía
un número y contaba otro. El Z-report además no cuadraba consigo mismo
(apertura + ventas en efectivo + entradas − salidas ≠ esperado), porque el
"esperado" sí venía del server.

- La fórmula del prorrateo estaba escrita a mano en **5 lugares**. Ahora vive
  una sola vez en `packages/domain/src/finance/delivery-netting.ts`
  (`netOfDeliveryFee` / `deliveryFeeShareOfPayment`, 11 tests) y la importan
  `computeExpectedCash`, `computeDigitalExpected`, el resumen de sesión, el
  reporte de ventas y el admin. **Si cambia la regla del envío, se cambia ahí.**
- Los tests del admin afirmaban el comportamiento viejo — se corrigieron al
  invariante real: `Σ byMethod === totalSales`.

### Doble clic en "Anular merma" devolvía el doble de stock
`InventoryService.reverseWaste` leía "lo ya devuelto" y escribía la reversa
**fuera de transacción**. Dos requests leían ambas `alreadyReturned = 0`, las
dos pasaban el tope y el insumo volvía al doble. Y como `inventory_movements`
es insert-only, ese fantasma **no se borra**: solo se compensa a mano.

Ahora va en tx `Serializable` + `runWithSerializationRetry` (el patrón ya
establecido en ventas/cierre/producción). Test de regresión en
`waste-reversal.e2e-spec.ts`, **verificado que falla sin el fix** (2 de 6
requests entraban). ⚠️ Con solo 2 requests en paralelo la carrera no se
reproduce — el test manda 6.

### Promesas sueltas: ahora las atrapa el linter
Se activaron `no-floating-promises` y `no-misused-promises` (con tipos, vía
`projectService`) en las 5 apps. **Había cero violaciones de floating**: no
limpió nada, congela la disciplina que ya existía para que no se pierda.

- `checksVoidReturn: { attributes: false }` es obligatorio: sin eso marca 88
  `onClick={async () => …}` perfectamente sanos y la regla termina apagada.
- Solo sobre `src/` — `next.config.ts`/`vitest.config.ts`/`prisma/seed.ts` están
  fuera del tsconfig de la app y el parser con tipos los rechaza.
- Se arreglaron los 4 sitios reales (`setInterval`/`setTimeout` con callback
  async, `forEach` sobre promesas en el service worker de dev).

### Dos huecos de tooling que llevaban tiempo abiertos
- **`apps/cocina` nunca tuvo reglas de hooks.** El glob del linter decía
  `apps/{admin,pos,web,public-display}`: `pos` ya no existe (se fusionó en
  `admin`) y `cocina` (§7.v11) nunca se agregó. Corregido — y al agregar una
  app nueva hay que agregarla ahí o queda sin linter en silencio.
- **`caja-events` movido a `admin/src/lib/`.** `sales` lo importaba por ruta
  profunda para esquivar un ciclo REAL (`caja-shifts` ya importa el barril de
  `sales`). Un bus de eventos es transversal, no propiedad de un feature. De
  paso: dos `vi.mock` apuntaban a `features/shifts/lib/caja-events` —que no
  existe, es `caja-shifts`— y llevaban tiempo siendo inertes.

### Deuda reportada y NO corregida (decisión: no refactorizar a ciegas)
- **42 componentes >200 líneas** (la regla de §3 dice <200) y **11 imports
  cross-feature** que saltan el `index.ts`. Son de mantenibilidad, no de
  estabilidad; partirlos sin supervisión es más riesgo que beneficio.
- Cobertura API: **77,7% statements / 62,5% branches**. Lo más flojo con lógica
  real es `subproducts/production.service.ts` (**20%**), que es justo el camino
  concurrente de producción — candidato #1 a más e2e.
- Verificado y sin novedad (para no re-auditarlo): SQL siempre parametrizado,
  cero `dangerouslySetInnerHTML`/`eval`, cookies `httpOnly`+`sameSite:lax`,
  CORS con allowlist obligatoria en prod, todos los `setInterval` con cleanup,
  cachés en memoria acotadas (`prune`), y todos los `void this.x(...)` van a
  services que envuelven su cuerpo en try/catch (no hay unhandled rejection que
  tumbe el proceso en Node 20).

---

## 7.v32 Lo que se regala o se tira SIEMPRE tiene un costo (2026-07-30)

> El dueño vio una cortesía de hamburguesa costeada en **$3.425** cuando el
> producto vale **$4.925** de insumos, y lo llamó por su nombre: *"nunca se
> asume en cero porque es un gran error, debe darle un valor"*.
> Verificado: domain 376, api unit 121, admin 172, **e2e 45 suites / 419**,
> typecheck 12/12, lint 0, más verificación visual de las dos pantallas. Sin
> migración.

### Qué pasaba
La hamburguesa consume, a un nivel, 1 Pan + 1 Pollo sazonado. El Pan estaba en
**−8 unidades** (25 compradas, 33 consumidas), así que FIFO no tenía lote del
cual sacar su costo. La cortesía cargó solo el subproducto ($3.425) y el pan
sumó **$0** — el número se veía exacto y estaba incompleto.

La causa era una asimetría deliberada del ledger: **la venta estimaba su
faltante al último precio conocido y dejaba una DEUDA** que la próxima compra
corrige a costo real, pero **merma y cortesía no estimaban nada**: su faltante
quedaba en `unknownQty`, que en el P&G suma cero. Regalar o tirar un insumo que
no estaba cargado salía gratis.

### La regla (NO volver a invertirla)
- **Los CUATRO consumos estiman igual**: venta, cortesía, merma y **producción**.
  El faltante se valora al último precio conocido del replay y, si el stockable
  nunca tuvo entrada, al respaldo del catálogo (`fallbackUnitCost`).
- **Sin ningún precio con qué estimar sí queda `unknownQty`** — ahí es
  desconocido de verdad, y eso es distinto de cero.
- **Todo faltante crea DEUDA** (`Debt.kind: 'sale' | 'cortesia' | 'waste' |
  'production'`), así que la próxima compra lo corrige al costo REAL por
  diferencia. Antes solo la venta lo hacía; como los otros tres no dejaban
  deuda, sus unidades fantasma tampoco se descontaban de la compra siguiente y
  la valuación quedaba por encima del stock real de la DB. Esto lo cierra.
- **La producción es la excepción parcial**: estima igual (si no, el subproducto
  nace barato y ese descuento se arrastra a TODO lo que se venda con él) y su
  deuda se salda para sacar las unidades fantasma del inventario, pero el lote
  producido **NO se re-costea**: pudo venderse hace meses y reabrir esa cadena no
  es viable. La diferencia contra el estimado queda sin registrar — limitación
  acotada al caso de producir sin haber cargado la compra.
- **La corrección se imputa a la fecha del CONSUMO**, no a la de la factura: si
  cayera en el mes de la compra, el mes que regaló el producto quedaría
  subestimado para siempre (los reportes filtran `waste`/`cortesia` por fecha).
- **Anular una cortesía o una merma cancela su deuda**, o una compra posterior
  saldaría la deuda de algo que ya no existe.

### Dónde
Todo en `packages/domain/src/cost-fifo/run-ledger.ts`: `registerShortfall`
(único lugar donde nace una deuda), `attributeToLoss` (netea en la línea de
merma o cortesía) y el saldo dentro de `addLot`, que ahora despacha según
`kind`. `Debt.saleId` pasó a `Debt.consumerId` — un snapshot viejo se hidrata
al shape nuevo, no hay que regenerarlo.

Las historias aleatorias de `test-support/ledger-histories.ts` ahora generan
mermas, cortesías **y tandas de producción** sin stock: las leyes de propiedad
(conservación de unidades, nada valuado en $0, equivalencia snapshot vs replay
completo) cubren el camino nuevo.

### La UI dice cuándo el número es estimado
Un estimado presentado como exacto es el mismo problema que el $0: el dueño lee
una cifra cerrada. El ledger ahora declara **cuánto** de cada pérdida es
estimado (`LossEntry.estimatedCost`, que vuelve a 0 solo cuando la factura salda
la deuda) y eso viaja hasta la pantalla:

- **Solicitudes de cortesía**: "aprox." junto al total del mes + aviso con el
  monto estimado, y `· estimado` en la fila de cada cortesía
  (`CortesiaGivenSummary.estimatedCost`, `CortesiaRequest.fifoCostEstimated`).
- **Estado financiero**: aviso bajo las líneas de Cortesías y de Merma
  (`cortesiasCostEstimated` / `wasteCostEstimated`), con el mismo tono que el
  aviso de COGS estimado que ya existía.
- `partial` (no había NINGÚN precio con qué estimar) ahora dice "está
  subestimado", que es distinto de "es aproximado".

De paso, `CortesiasPanel` declaraba **su propia copia** del resumen del mes con
3 campos: por eso agregar datos al backend no llegaba a la pantalla. Ahora
importa `CortesiaGivenSummary`. Es el mismo error que `ShiftZReport` en §7.v31 —
un tipo duplicado por componente se desincroniza siempre.

⚠️ El ledger cachea 60s: después de subir la factura que salda una deuda, el
P&G refleja el costo real cuando vence el TTL.

---

## 7.v32 La cortesía es un pedido del día: va en el historial (2026-07-30)

> El dueño regaló una hamburguesa y en el historial del día solo apareció el
> pedido cobrado. La cortesía **sí** estaba registrada (`cortesia_requests`,
> stock descontado, notificación al dueño) pero vivía únicamente en una pestaña
> aparte que leía `/cortesias/mine` — las de otro usuario no se veían y el chip
> no traía contador, así que en la práctica era invisible.
> Verificado: typecheck 12/12, lint 0, unit admin 172 (+10), e2e cortesías 9/9.
> Sin migración.

### La regla
- **Un pedido regalado es un pedido**: la cocina lo preparó y el negocio no lo
  cobró. Va en la MISMA lista que las ventas del día, ordenado por hora,
  rotulado `CORTESÍA` y con el valor **tachado** + "regalado · no se cobró" (es
  pérdida, no un pedido más que entró plata). El motivo se muestra siempre —es
  lo que el cajero necesita para explicarlo— y las `REVERSED` se ven "no cuenta".
- **Los filtros por estado son de VENTA** (Pend. pago / Pagados / Listos /
  Anulados): una cortesía no se cobra ni se anula, así que solo sale en «Todos»
  y en su propia pestaña. El contador de «Todos» sí la cuenta.
- **El historial del día no filtra por cajero** — tampoco el de cortesías.
  Nuevo `GET /cortesias/day?from=` (`@CashierAccess`, todas las del día de
  negocio, `from` inválido → 400). `/cortesias/mine` queda para el watcher de
  novedades, que sí es personal.
- Si la lectura de cortesías falla, el historial de ventas se muestra igual (un
  regalo no puede tumbar la pantalla operativa); el fallo va al `logError`.

### Detalle
- **Las dos listas del día llevan cortesías**: el historial (`DayHistoryPanel`)
  y «Últimos pedidos» del panel de Vender (`RecentOrdersSection`, extraído de
  `OrdersPanel` — que quedó en 240 líneas).
- **Se toca y se ve, igual que un pedido cobrado**: `CortesiaDetailModal`
  (qué salió · motivo · quién la dio · valor regalado) se abre desde las dos
  listas. Una fila que no responde al tap cuando todas las de al lado sí,
  se lee como que la app está rota.
- **Aparece al instante, sin recargar**: regalar el pedido emite
  `notifyOrdersChanged()` (el mismo bus que cobrar/anular/editar) y el
  historial **se suscribió** a ese evento — antes solo pooleaba cada 8s, así
  que cualquier cambio hecho en otra vista tardaba o exigía recargar.
- `mergeDayEntries`/`entryMatchesFilter` (`features/sales/lib/day-entries.ts`,
  puros) hacen la unión; `CortesiaHistoryRow` (feature `caja-cortesias`) rinde
  la fila del historial. Se **borró** `CortesiasList`: su scope "mías" era el
  bug y su "Marcar visto" ya lo cubre el `CortesiaNotifier` (toast).

---

## 7.v33 Ningún mensaje de WhatsApp depende de un emoji (2026-08-24)

> El dueño mostró un pedido que le llegó con `�` donde iban los iconos y sin el
> comentario que el cliente había escrito. Verificado: typecheck 12/12, lint 0,
> domain 388, api unit 121, admin 177, web 22, types 168.
> Migración: `20260824120000_payment_accounts` (**sin aplicar**: Docker abajo).
> ⚠️ e2e NO corridos en la sesión (el daemon de Docker no levantó); las suites
> que tocan estos textos afirman subcadenas que sobreviven al cambio.

### La nota del cliente nunca llegaba al chat
`buildWebOrderLink` acepta `notes` desde siempre, pero el campo se cortaba en dos
puntos: `PublicWebOrderSchema` no lo exponía y **ninguno** de los dos que arman el
link lo pasaba (`CheckoutForm`, `SendOrderByWhatsApp`). El cliente escribía "sin
cebolla" en el checkout, se guardaba en la venta y nadie lo veía. Ahora viaja en
el DTO público (y en la proyección del panel del cajero, `saleToPublicWebOrder`).

### Sin emoji, en ningún mensaje (regla dura)
Todos los pictogramas que usábamos están **fuera del plano básico de Unicode**
(4 bytes: 🛵 🙌 👋 📅 📍 …). El código y el `encodeURIComponent` estaban bien —se
verificó byte a byte en fuente y en `dist`— pero en el teléfono del dueño llegaban
como `�`. Los únicos de 3 bytes que sobrevivían eran `✅` y `⚠`, o sea casi
ninguno: elegir "emoji seguros" no era una salida.

- La jerarquía la da la **negrita de WhatsApp** (`*texto*`) y el salto de línea.
  En los mensajes al cliente van en negrita el `#pedido` y el total — los dos
  datos que vuelve a buscar cuando reabre el chat.
- En el pedido al proveedor, los iconos que rotulaban cada bloque pasaron a ser
  etiquetas escritas (`Lo necesitamos:`, `Nota:`, `Entrega en:`, `Contacto:`).
- ⚠️ Al quitar un emoji hay que mirar la puntuación: `va en camino 🛵 Lo llevamos
  a:` quedaba como frase corrida.
- Un test de propiedad en `owner-alerts.test.ts` recorre las alertas y falla si
  reaparece un codepoint > U+FFFF.

### Los datos de pago salen del admin y el número se copia de un toque
Decisión del dueño: **sin QR** — el número de cuenta, fácil de copiar. Un link
`wa.me` solo transporta texto (no hay forma de adjuntar una imagen), así que un
QR habría exigido encender Kapso o adjuntarlo a mano en cada pedido.

- `buildPaymentAccountsText` (domain, puro, 4 tests) imprime cada cuenta como
  **rótulo / número solo en su línea / a nombre de**. El número va sin rótulo
  pegado, sin `:` y **sin negrita** (los asteriscos de WhatsApp se cuelan en el
  portapapeles de algunos clientes): así el cliente lo toca dos veces y lo copia
  entero, en vez de arrastrar la selección con el dedo y perder un dígito.
- **`business_config.payment_accounts`** (`[{label, value, note}]`, migración
  `20260824120000_payment_accounts`): el dueño las edita en admin → Web del
  cliente → **Datos de pago**. Antes vivían en `PAYMENT_INSTRUCTIONS_NEQUI` /
  `_TRANSFER`, o sea que cambiar de cuenta exigía entrar a Railway y reiniciar.
  Las env vars quedan de **respaldo** si la lista está vacía o la config no
  responde — un pedido sin a dónde pagar es peor que un dato viejo.
- El MISMO texto alimenta el WhatsApp y la pantalla de seguimiento del pedido
  (`web-orders.controller`): si dijeran cuentas distintas, el cliente no sabría
  a cuál transferir.
- ⚠️ El aviso con el costo del domicilio **ya existía**: es el stage
  `payment_instructions`, y en domicilio lo dispara el botón *"Cobrar por
  WhatsApp"* del campo de envío (§7.v24) — no sale al crear el pedido porque
  ahí el total todavía no es real.

### Las 14 alertas al dueño se leen como el mismo remitente
`buildOwnerAlert({businessName, title, body})` (domain) es la **única** forma de
armar una alerta: `[Negocio] *Título*` + línea en blanco + cuerpo. Llegan mezcladas
con los chats personales del dueño; con cada una empezando distinto tenía que
abrirlas para saber si eran del negocio. `businessName()`
(`apps/api/src/common/business-name.ts`) reemplaza las 13 copias de
`process.env.BUSINESS_NAME ?? 'Tercos'`.

Además: un **reembolso** ya no se lee igual que una anulación (`kind: 'refund'`);
la **cortesía** dice quién la dio y cuánto costó (antes era una línea suelta sin
cajero ni valor); el descuadre digital muestra el **nombre** del medio del catálogo
(`Transferencia`) y no el code (`TRANSFER`); y de los mensajes salieron el `Shift:`
en inglés, el id truncado, la ruta `/shifts/<uuid>` y el `p. m..` con doble punto
— al dueño no le sirven y no puede tocarlos. El faltante ahora trae su signo.

---

## 7.v34 El dueño ve lo que hace la cocina (2026-08-24)

> Pedido del dueño: conectar con el trabajo del cocinero — historial de checklist
> por trabajador (qué cumplió y qué no), producción de cada uno, y merma e
> incidencias **con foto**. Verificado: e2e 46 suites / 449, domain 390, admin
> 184, api unit 123, lint 0, typecheck 12/12, build de admin OK.
> Migración: `20260824170000_kitchen_owner_visibility`.

### Lo que era imposible antes (3 fallas de MODELO, no de UI)
1. **El checklist no podía decir qué NO se cumplió.** La rutina solo se guardaba
   completa y con un único autor, así que un día a medias era indistinguible de
   un día en que nadie abrió la app.
2. **Merma e incidencias no tenían foto.** La columna `evidence_key` existía en
   `inventory_movements` pero solo la usaba producción.
3. **`evidenceUrl` estaba atada a producción** (`/subproducts/production/:sourceId/evidence`):
   una merma no tiene `sourceId`, así que su foto no habría tenido cómo servirse.

Y la **Bitácora ignoraba la cocina entera**: su grupo "Cocina" solo tenía el
muerto `KDS_ORDER_DELAYED`.

### Decisiones del dueño (NO re-discutir)
- **Checklist con marca por tarea y autoguardado** (`checklist_marks`): cada
  casilla se guarda al tocarla, con autor y hora. Es lo único que responde
  "quién hizo qué" y "qué faltó".
- **Foto OBLIGATORIA en merma, opcional en incidencia**: en una merma siempre hay
  algo físico que fotografiar; una incidencia puede ser "se fue la luz" y exigir
  foto haría que no se reporte.
- **Las vistas viven en un hub `/cocina` con pestañas**, no en entradas sueltas
  del sidebar ni dentro de Reportes.

### Reglas duras nuevas
- **La foto se sirve por el DUEÑO DEL DATO, nunca por key suelta**:
  `GET /inventory/movements/:id/evidence` y `GET /kitchen/incidents/:id/evidence`.
  Un endpoint que devuelva cualquier key deja el bucket a mano de quien la adivine.
  `POST /kitchen/evidence` sube y devuelve la key; subir y registrar son dos pasos
  para que un reintento del registro (idempotente) no re-suba megas.
- **La cocina achica la foto antes de subir** (1600 px / JPEG 0.8, ~300 KB):
  sin eso R2 se llena con mermas diarias. Si el navegador no puede decodificar
  (HEIC), sube el original — mejor pesado que no poder registrar.
- **`ChecklistDay` es el shape ÚNICO** de una rutina, para hoy y para el
  histórico. `ChecklistToday` se eliminó: dos tipos para lo mismo ya se
  desincronizaron en §7.v31 y §7.v32.
- **Volver a marcar una tarea no cambia el autor** (interesa quién la hizo).
  **Desmarcar después de cerrar reabre la rutina** — si no, el día diría
  "cerrada" con una tarea pendiente.
- **Qué tareas se esperaban un día viejo**: las creadas ese día o antes, activas
  o marcadas ese día. Una tarea desactivada que nunca se marcó queda FUERA: no
  guardamos cuándo se desactivó y contarla inventaría un incumplimiento.
- **Días previos a la migración** se leen desde `checklist_completions.done_item_ids`
  y vienen con `legacy: true`, sin autor por tarea. La UI lo dice, no inventa.
- **La merma del cocinero AHORA se audita** (`KitchenInventoryService`): el log de
  movimientos vive en el controller de inventario, por el que la cocina no pasa,
  así que la merma del admin quedaba en la bitácora y la del cocinero no.

### FIFO: el costo de la merma se indexa por movimiento
`LedgerFifo.wasteCostByMovement` (espeja `cortesiaCostBySource`): la merma se
atribuye a `m.id` y su anulación netea ESE movimiento vía `sourceId`. Se hizo así
—en vez de estimar aparte con `lastUnitCost`— para que el costo de una merma sea
**el mismo número** en el hub y en el P&G. **NO viaja en el seed** a propósito
(son muchas más filas que las cortesías): cubre la ventana replayada, y pedir un
rango anterior al corte ya cae en replay completo por la regla 2 de `CogsService`.

### API nueva (todo `@AdminAccess` salvo lo de la app de cocina)
- `POST /kitchen/evidence` `@KitchenAccess` · `POST /kitchen/checklist/mark` `@KitchenAccess`
- `GET /kitchen/checklist/history?from&to` · `GET /kitchen/productions?from&to&user_id`
  · `GET /kitchen/waste?from&to&user_id` · `GET /kitchen/activity?from&to`
- `GET /inventory/movements/:id/evidence` · `GET /kitchen/incidents/:id/evidence`
- `POST /kitchen/checklist/complete` ya **NO** lleva `doneItemIds` (el server
  tiene las marcas; mandarlas otra vez solo habilita que discrepen).

**La producción se lista por TANDA**, agrupada por `source_id`, acotando primero
los encabezados: limitar sobre el total partiría una tanda al medio (entrada
dentro del tope, consumos afuera).

### UI
- Admin `/cocina`: pestañas **Resumen · Producción · Merma · Checklist ·
  Incidencias · Tareas**, con rango y trabajador en la URL (SSR). Las opciones
  del filtro por persona salen de **quien realmente trabajó** en el rango —
  `/workers/users` filtra por `payType != null` y se saltaría a un cocinero sin
  nómina configurada.
- Un día **sin tareas configuradas no cuenta como rutina incumplida**.
- Cocina: cámara en merma (obligatoria) e incidencias (opcional), con galería
  como respaldo si el permiso de cámara está denegado; checklist con
  autoguardado y reversión si el guardado falla.
- Bitácora: grupo **Cocina** vivo (producción, merma, anulación de merma,
  checklist, incidencias, conteos, tareas). `describeEvent` lee `afterJson` **y**
  `metadata` — los movimientos de inventario auditan en `after` y sin eso media
  cocina salía sin detalle.

### Deuda conocida
- **58 de 133 acciones de auditoría no tienen etiqueta** en `/audit` y se
  muestran con el código crudo (`TREASURY_TRANSFER_CREATED`, …). Las 10 de cocina
  quedaron cubiertas; el resto es deuda vieja de otros dominios y viola §3
  ("nada de nombres de excepción, códigos…").
- `parseDateRange`/`parseLocalDate` se movieron de `reports.controller.ts` a
  `common/local-dates.ts` (su casa documentada) — no volver a duplicarlos.

---

## 7.v35 Sugerencias de compra: llevaban meses muertas (2026-08-25)

> El dueño reportó que "Revisar ahora" desbordaba la pantalla, que no se
> generaban sugerencias y que la IA fallaba. Verificado: typecheck 12/12,
> lint 0, domain 401, admin 198, api unit 123, **e2e 46 suites / 450**,
> más verificación en navegador de las 3 pantallas y del PDF.
> Migración: `20260825120000_purchase_suggestion_units`.

### El escaneo llevaba caído desde §7.v4 y nadie se enteró
`purchase_suggestions` solo acepta **insumo o producto** (CHECK
`chk_purchase_sugg_polymorphic`), pero desde que los subproductos pasaron a ser
stockables con `thresholdMin` propio, el escaneo los recorría igual. Un solo
subproducto bajo mínimo —"Pollo sazonado", −12 de 20— reventaba el `create` y
se llevaba por delante **el escaneo entero**: ni las sugerencias que venían
después, ni la marca de vencidas (que corre al final del bucle). El cron
horario venía fallando cada hora, en silencio, y el botón devolvía 500.

- **Los subproductos se saltan a propósito**: no se compran, se **producen**.
  Su faltante se atiende en Producción, no con un pedido a un proveedor.
- **Un ítem que falla ya no tumba la corrida**: cada registro va en su propio
  try/catch y el resultado reporta `failedCount`. Un escaneo "sin novedad" y
  uno que falló en 3 insumos se veían exactamente igual.

### La cantidad sugerida apuntaba al DOBLE del mínimo
Regla vieja: reponer hasta `2 × mínimo`. Con 21 panes de 30 pedía **4
paquetes**; con 2.500 g de pollo de 3.000, **4 kg**. Regla del dueño: cubrir
**exactamente el faltante**. Ahora con 21 de 30 pide 1 paquete.

- `computeSuggestedPurchase` (`packages/domain/src/purchasing/`, puro, 7 tests)
  es la **única** fuente del cálculo: lo usa el escaneo y lo usa la pantalla
  para explicarlo. Una regla así copiada en los dos lados se separa siempre.
- El faltante se mide en unidad de **stock** (gramos, unidades) y se redondea
  **hacia arriba** a unidad de **compra**: no se compran medios paquetes, y
  quedarse corto dejaría el insumo bajo mínimo apenas llegue el pedido. Ley
  probada: la compra sugerida SIEMPRE alcanza el mínimo.
- ⚠️ Consecuencia aceptada: comprar lo justo deja el inventario **en** el
  mínimo, así que la sugerencia vuelve a aparecer antes que con la regla vieja.
  Es lo pedido; quien compra puede subir la cantidad en el diálogo.

### "2.500 / 3.000" no decía de qué
La sugerencia guardaba la unidad de COMPRA pero no la de **inventario** ni el
factor de conversión, así que la pantalla mostraba números sin unidad y no
podía decir si 4 kg alcanzaban. Columnas nuevas `unit_stock` +
`conversion_factor` (nullable: las sugerencias viejas no lo tienen y no se
puede inventar — caen a la unidad de compra con factor 1).

`CoverageExplainer` lo dice en palabras, en la ficha y en el diálogo del
pedido, recalculándose con la cantidad que quien compra escriba a mano:
*"Hoy tienes −28 unidad (estás debiendo) y el mínimo es 20 unidad. Faltan 48
unidad. Se compra por paquete, y cada paquete trae 12 unidad. Comprando 4
paquete (48 unidad) quedas en 20 unidad: justo el mínimo."*

### El encabezado se partía letra por letra
La columna de acciones de `PageHeader` es `shrink-0`, así que su contenido
define cuánto espacio queda para el título. `RunActionsBar` metía ahí el
mensaje de resultado sin ancho máximo y el título quedaba en una letra por
línea. El mensaje ahora va **acotado** (`max-w-xs`) y debajo de los botones.
De paso: **una acción a la vez** — antes el verde de una acción convivía con
el rojo de otra porque el error no limpiaba el mensaje anterior.

### El resumen por WhatsApp decía que había enviado
`sendSummaryToAdmins` llamaba `sendText` sin mirar `delivers`: con el mock de
dev devolvía `ok:true` y la pantalla afirmaba "Enviado a 2 destinatarios" sin
que saliera un solo mensaje. Mismo patrón que se cerró en §7.v22 — ahora sale
temprano y reporta `skipped · no hay WhatsApp conectado en el servidor`.

### La IA fallaba sin decir por qué
`evaluateAllPending` se tragaba la excepción y devolvía "3 fallaron". El motivo
casi siempre es el mismo para todas y es accionable (no hay llave, se acabó el
saldo, no hay conexión): ahora viaja en `errors[]`, traducido a español por
`describeEvalFailure`. **La llave y el modelo del código están bien**
(`claude-haiku-4-5`, verificado contra la API real); si falla en producción es
`ANTHROPIC_API_KEY` en Railway.

### Segunda pasada de auditoría (mismo día): 15 defectos más

- **Resolver una sugerencia no servía de nada.** El dedupe del escaneo solo
  miraba las abiertas, así que aceptar ("ya se lo pedí al proveedor") o
  rechazar ("no lo voy a comprar") duraba hasta el escaneo siguiente: el stock
  seguía bajo —obvio, el pedido no ha llegado— y la volvía a crear. Ahora hay
  ventana de re-pregunta: **48 h tras aceptar** (a esa altura llegó, y el stock
  subió, o el proveedor incumplió) y **24 h tras rechazar** (la razón para no
  comprar suele vencerse). Con test de regresión para los dos casos.
- **Resolver no era atómico**: dos personas a la vez dejaban un ACEPTADA *y* un
  RECHAZADA en la bitácora para la misma sugerencia. Ahora es claim
  condicionado por estado (`updateMany` + `count === 1`), como el resto del
  repo.
- **El prompt del LLM mentía**: decía "refill a 2× threshold" cuando la regla
  ya era cubrir el faltante, y le pasaba `'unidad receta'` fija en vez de la
  unidad real, así que el modelo no podía distinguir 2.500 g de 2.500 kg ni
  cruzarlo con el histórico de compras. Además el prompt tenía "threshold" cinco
  veces y esa palabra se colaba al análisis que se muestra en pantalla.
- **El PDF le mostraba al proveedor lo que nos cobró su competencia.**
  `estUnitCost` sale de la última factura, sea de quien sea, y el papel se le
  entrega a quien le estás comprando — justo lo que §7.v19 prohíbe en el
  mensaje. El costo pasó a ser **opcional y apagado por defecto**, con el aviso
  de que es interno.
- **Un escaneo omitido se reportaba como exitoso**: al tocar "Revisar ahora"
  mientras corría el automático, el guard devolvía todo en cero y la pantalla
  pintaba en verde "0 revisados · 0 nuevas". Ahora el resultado lleva `skipped`
  y lo dice.
- **La pantalla llamaba "hoy" a una foto vieja.** Las existencias son del
  momento de la detección; entre medias se vendió y se produjo. Decía "Hoy
  tienes 2.500 g" sobre un dato de hace horas, justo donde se decide cuánto
  pedir. Ahora dice "Al detectarla había…", muestra la fecha de la toma y avisa
  cuando ya pasaron horas.
- **Tras pedir por WhatsApp la pantalla seguía en "Pendiente"** (`useState`
  ignora el prop que trae `router.refresh`), así que dejaba rechazar lo ya
  aceptado y volver a mandar el mismo pedido. Ahora toma la sugerencia que
  devuelve el endpoint.
- **El chat podía decir una cantidad y el registro otra**: la vista previa se
  rearma con 350 ms de retraso y el botón abría el link viejo con el valor
  nuevo. Ahora no se puede abrir mientras el texto se recalcula.
- **El precio del proveedor estaba rotulado con la unidad equivocada**:
  `lastUnitPrice` es por la unidad de la FACTURA, no por la de compra — una
  arroba a $200.000 se leía "$200.000 / kg". Se quitó el rótulo.
- **Errores en inglés con estado interno y UUID en pantalla**: `Suggestion
  already resolved (status=ACCEPTED)`, `Suggestion 8f3a-… not found`.
  Traducidos, y el detalle pasa por `getErrorMessage` como el resto.
- **`API 500` llegaba a la pantalla**: `mensajeDeError` no reconocía como
  técnico el texto de respaldo de `ApiError`. Regla agregada, con test.
- La **evaluación en lote** hacía N llamadas al modelo en serie dentro de una
  request (60 pendientes = minutos, el navegador cortaba y quien mirara volvía
  a tocar el botón mientras el servidor seguía gastando). Tope de 25 por
  corrida, **diciendo** cuántas quedaron. Y un fallo de negocio ya no se le
  achaca a la IA.
- El **resumen por WhatsApp** no tenía tope: con muchas sugerencias abiertas el
  mensaje se pasa del largo máximo y falla entero. Se acota a 40 líneas y dice
  cuántas quedaron fuera; el total sigue sumando todas.
- **"No hay sugerencias abiertas" se decía cuando sí las había** y lo que
  faltaba era a quién avisarle (ningún dueño o admin activo con teléfono).
- **`?limit=-3`** llegaba a Prisma como paginación hacia atrás y devolvía las 3
  más VIEJAS, sin error. Y un filtro de estado inexistente devolvía lista vacía,
  indistinguible de "no hay nada pendiente".
- **"Stock se repuso (auto-stale)"** también se escribía cuando el insumo se
  había desactivado o le habían puesto el mínimo en 0. Nota corregida: afirmar
  que se repuso falseaba el historial.

### El error de IA que reportó el dueño era de ENTORNO, no de código
`ANTHROPIC_API_KEY` **no está configurada en Railway** (ni en qa ni en
production). Por eso fallaban las dos cosas: la extracción de facturas y la
evaluación de sugerencias. La llave del `.env` local se probó contra la API real
y funciona; `claude-haiku-4-5` es el modelo correcto y **no existe un "Haiku 5"**
(el listado de la API lo confirma: Opus 5, Sonnet 5, Fable 5 y Haiku 4.5).

> **Actualizado 2026-09-11:** la API ahora lista también **Claude Fable 5.1**
> (`claude-fable-5-1`). Sigue sin existir un "Haiku 5", así que el adapter de
> facturas y sugerencias NO cambia: `ANTHROPIC_MODEL` manda y su default sigue
> siendo `claude-haiku-4-5` (es el barato con vision, que es lo que ese camino
> necesita). Fable 5.1 es para trabajar EN el repo, no para que lo llame el POS.

⚠️ El `.env` llega al proceso **solo como efecto colateral de importar
`@prisma/client`** — no hay carga explícita de variables en `main.ts`. En
Railway no importa (las inyecta la plataforma), pero explica por qué "está en
el .env" y "el proceso la ve" no son lo mismo.

De paso, el mensaje que llegaba a la pantalla era `No LLM provider configured.
Set ANTHROPIC_API_KEY or OPENAI_API_KEY` — inglés y nombres de variables de
entorno, contra §3. Ahora hay un traductor único
(`adapters/llm/llm-failure.ts`) que usan facturas y sugerencias; el texto crudo
va al log, que es donde sirve.

### PDF de la orden de compra
`renderPurchaseOrderHtml` (domain, puro, 4 tests) → el navegador ofrece
"Guardar como PDF". **Sin librería de PDF**: el navegador ya lo hace y jsPDF o
puppeteer serían cientos de KB (o un binario) por un documento de una página.
Es el mismo camino del recibo del POS.

- El documento lo arma el **servidor** junto al mensaje de WhatsApp: la
  dirección y el teléfono del negocio viven en la configuración, y armarlos por
  separado terminaría diciendo dos cosas distintas.
- Lleva la equivalencia ("4 paquete = 48 unidad") y rotula el costo como **de
  referencia interna, no un precio acordado** — el mensaje al proveedor sigue
  sin hablar de precios (§7.v19).
- **Imprimir NO resuelve la sugerencia**: sacar el papel no es haber pedido.
- ⚠️ `window.open` va **sin `noopener`**: con esa bandera devuelve `null` y la
  pestaña abre en blanco. Acá no hace falta — el contenido lo generamos
  nosotros.


## 7.v36 Biblia de capacitación: la guía vive dentro del admin (2026-08-25)

> Pedido del dueño: una guía de la plataforma que explique **cada módulo** y el
> paso a paso de cada procedimiento, visible para todos los usuarios.
> Verificado: typecheck 12/12, lint 0, unit admin 208 (+10), build del admin OK,
> anclas y buscador probados en navegador. Sin migración, sin backend.

### Qué es
`/guia` en `apps/admin` — **12 capítulos, 80 temas**. Cubre las 5 pantallas
(caja, gestión, cocina, web del cliente, TV), todos los módulos y un capítulo
final de **reglas de oro** con las decisiones de fondo que explican por qué los
números son como son (domicilio fuera de todo total, nada cuesta cero,
insert-only, día de negocio a las 4 am, avisos manuales por WhatsApp).

Cada tema trae: a quién le sirve (Caja/Cocina/Dueño), **dónde está en la app**,
el paso a paso y —cuando no es evidente— **por qué** es así. Los avisos se
distinguen a propósito: `Regla` (romperla descuadra los números), `Ojo` (cuesta
plata o deja rastro imborrable) y `Dato`.

### Decisiones (NO re-discutir)
- **Todos ven todo.** El item del menú NO lleva `onlyDueno`/`onlyOperativo`: un
  operativo lee el capítulo de finanzas aunque no entre a esa pantalla. Sirve
  para entrenar a alguien que va a rotar de puesto.
- **El contenido es DATO TIPADO en el repo** (`features/guia/content/*.ts`), no
  filas en la base: se versiona con git, se revisa en el PR y no se
  desincroniza en silencio. Nadie lo edita desde la app. El `switch` del
  renderer es exhaustivo — agregar un tipo de bloque rompe la compilación hasta
  cubrirlo.
- **Los `id` de sección son la URL** (`/guia/<cap>#<id>`). Cambiarlos rompe los
  enlaces que la gente guardó.

### Dos cosas que hubo que arreglar para que sirviera
- **Las anclas no saltaban**: el contenedor con scroll es el `main` del shell
  (no el documento) y la página llega en streaming, así que cuando el navegador
  intenta el salto la sección todavía no existe — y no reintenta. Un resultado
  del buscador aterrizaba al principio del capítulo, con la sección **5.574 px
  más abajo**. Lo cierra `HashScroller` (reintenta por frames hasta que monta).
  El offset bajo la barra lo pone `scroll-mt-24` en cada sección.
- **El buscador ordenaba mal**: con AND puro, "cerrar caja" ponía primero
  secciones que mencionan las dos palabras de pasada y dejaba *Cerrar el turno*
  en sexto lugar. `searchSections` (puro, 10 tests) pesa **dónde** cae cada
  palabra: título > resumen > cuerpo, con premio a la frase completa.

### Deuda conocida — CERRADA en §7.v37
- El cocinero no podía abrirla (`ADMIN_ALLOWED_ROLES` no lo incluye). Se cerró
  moviendo el contenido a `packages/guia` y montando `/guia` también en
  `apps/cocina`, filtrado por audiencia.

## 7.v37 La cocina se usa con el pulgar: guía propia y UI de celular (2026-08-25)

> Dos pedidos del dueño en modo ensayo: la guía en la app del cocinero, y que la
> cocina sea cómoda de verdad. **El dispositivo es CELULAR** (dato del dueño),
> no tableta. Verificado en Chromium a 390×844: typecheck 13/13, lint 0,
> unit 11/11 paquetes (cocina 43, +11), e2e 46 suites/472. Sin migración.

### El contenido de la guía se mudó a `packages/guia`
No es del admin ni de la cocina: el admin muestra los 12 capítulos y la cocina
filtra los que le tocan al cocinero (**10 temas de 80**, en 4 capítulos). El
modelo de contenido ya declaraba `audience` por sección, así que `chaptersFor`
poda cada capítulo y la guía de cocina queda al día sola cuando el contenido
crece. Ponerlo en `domain` (lógica pura) o en `ui` (componentes) lo habría
escondido donde nadie lo busca.

### Cinco arreglos de UI, medidos y no opinados
Auditoría con Playwright a 390 px contando cada control por debajo de 44 px
(el mínimo que §7.v18 ya había fijado para web y caja — **a cocina solo le
habían revisado el desbordamiento, nunca los toques**): de 7 a 17 controles
chicos por pantalla a **cero**.

1. **La nav medía 20 px.** Bug real, no preferencia: `CocinaNav` usa
   `h-full items-stretch` y el contenedor móvil no tenía altura, así que cada
   pestaña colapsaba al alto del ícono.
2. **La nav pasa ABAJO en celular** (`CocinaTabBar`, 56 px, con safe-area).
   En 844 px de alto el pulgar no llega arriba sin recolocar la mano, y en la
   cocina se navega con una mano. En `sm+` sigue arriba.
3. **Las pestañas ahora dicen su nombre.** Eran cinco íconos sin etiqueta
   (`hidden md:inline`) justo en el único dispositivo que se usa.
4. **Marcar un ítem del checklist tenía 17 px de área** (la etiqueta del
   `Checkbox`), para la acción que más se repite en la app. Ahora la fila entera
   es el botón, 56 px, con la marca a 28 px.
5. **Stock negativo se veía igual que "Bajo"** (ámbar), y decía "−28 porc.",
   que no significa nada. Ahora es "Sin cuadrar" en rojo, sin porciones, y con
   el consejo que corresponde: a un insumo le falta la COMPRA, a un subproducto
   le falta registrar la PRODUCCIÓN. `stock-state.ts` es puro y tiene 11 tests.

### Regla que queda
- **44 px es el piso de toque en cocina**, como en web y caja. El único control
  por debajo es el `input[type=file]` de la foto, que es `sr-only` a propósito
  (se toca el botón "Tomar foto").
- El `Input` compartido mide 40 px: en cocina los buscadores lo suben a 44 con
  `className="h-11"` en vez de tocar `packages/ui`, que usan las cinco apps.

## 7.v37 Lista de faltantes: la hoja con la que se sale a comprar (2026-08-26)

> Pedido del dueño: además de las sugerencias automáticas, poder armar A MANO
> el pedido —viendo existencias y mínimos—, que la IA revise si las cantidades
> alcanzan, y sacar el PDF. Verificado: typecheck 12/12, lint 0, domain 419,
> types 168, ui 138, admin 208, api unit 126, **e2e 47 suites / 484**,
> 8 builds, más verificación en navegador del flujo completo y del PDF.
> Migración: `20260826040000_purchase_lists`.

### Por qué un módulo aparte y no una variante de las sugerencias
Una sugerencia es UN ítem que el sistema detectó solo; una lista es un
DOCUMENTO con varios ítems que arma una persona y se lleva al mercado. Meterlas
en la misma tabla obligaba a inventar un estado por renglón y a partir el PDF
en pedazos. Comparten lo que de verdad es común: `computeSuggestedPurchase`
(cuánto falta) y el renderizador de la orden al proveedor.

### Decisiones del dueño (NO re-discutir)
- **Se guarda con historial**: quién la armó, cuándo, qué pidió y en qué quedó.
  Repetir el pedido de la semana pasada es la mitad del valor.
- **Admin y dueño solamente**: muestra costos y total, que no van a roles
  operativos. Verificado con un test: el cocinero recibe 403.
- **Dos papeles**: el general (interno, con costos, existencias y mínimo) y uno
  por proveedor (solo lo suyo, **sin precios**).
- **La IA revisa UNA cosa**: si las cantidades alcanzan o se va a quedar corto.
  De precios y proveedores ya opina la evaluación de las sugerencias.

### Reglas duras
- **La lista nace llena.** El botón principal la crea con todo lo que está bajo
  el mínimo y la cantidad que hace falta; quien compra ajusta. Teclear desde
  cero es donde se olvidan cosas.
- **Un ítem no se repite en una lista**: índice único en la DB, y agregar dos
  veces el mismo insumo ACTUALIZA la cantidad en vez de crear otro renglón.
  Dos renglones del mismo pan hacen comprar el doble sin que nadie lo note.
- **Los subproductos no entran**: se producen, no se compran (la misma razón
  por la que reventaban el escaneo de sugerencias, §7.v35).
- **Snapshot de unidades y existencias** en cada renglón: el papel tiene que
  seguir diciendo lo mismo dentro de un mes, aunque el insumo cambie de unidad
  o de umbral.
- **El total suma SOLO lo que tiene costo conocido** y reporta aparte cuántos
  quedaron fuera. Rellenar los desconocidos con 0 daría un total que se lee
  como completo y es menor al que se va a pagar.
- **El papel del proveedor NO lleva precios** (§7.v19). Y no es solo la regla:
  `lastUnitCost` sale de la ÚLTIMA factura, sea de quien sea, así que
  imprimirlo puede entregarle a un proveedor el precio de su competencia.
- **Cerrada = pedida**: deja de editarse y queda como historial. El cierre es
  un claim condicionado por estado — dos personas cerrando a la vez no
  duplican bitácora.

### Qué hace útil la revisión con IA
El dato que la vuelve algo más que aritmética es el **consumo real de los
últimos 30 días**, que sale de los movimientos de inventario (solo los deltas
negativos: una compra no es consumo). Con eso responde cosas como *"Pan va a
quedar en 1.160 unidades, muy por encima del mínimo de 20 y del consumo mensual
de 52: estás comprando de más"*. Sin ese dato solo podría repetir la cuenta del
mínimo, que la pantalla ya muestra.

### La pantalla dice en cuánto queda el inventario
Cada renglón muestra existencias, mínimo, cuánto comprar y **en cuánto queda si
compras eso** — recalculado con lo TECLEADO, no con lo guardado, y en rojo si
no alcanza el mínimo. Elegir una cantidad sin ver el efecto es teclear a ciegas.

### Superficie
- **API** `purchase-lists` (`@AdminAccess`): CRUD de listas e ítems,
  `GET /candidates` (catálogo comprable con faltante), `/document` y
  `/document/supplier`, `/suppliers`, `/review`, `/close`.
- **Domain**: `renderShortageListHtml` (papel interno, agrupa por proveedor
  cuando hay más de uno) + `doc-shared.ts` con los estilos y helpers que
  comparte con la orden al proveedor — dos hojas de estilo se separan al primer
  retoque.
- **Admin**: `/purchase-lists` y `/purchase-lists/[id]`, sidebar en Compras.


## 7.v38 La guía enseña a HACER, no solo a entender (2026-08-28)

> El dueño probó la guía y fue claro: explica qué es cada cosa, pero no lleva de
> la mano por un flujo ni dice dónde aterriza cada número. Ejemplos suyos: crear
> un producto y su merma, registrar producción, registrar una merma, registrar un
> costo fijo. Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes (domain
> 434, +10), **e2e 49 suites / 509** (+6), 0 controles <44 px en celular.

### Flujos paso a paso (30), con "dónde se ve"
Sección nueva junto a los 12 capítulos, que se conservan: los capítulos explican
QUÉ y POR QUÉ; los flujos, CÓMO y DÓNDE. Cada flujo trae **cuándo se hace**
(el disparador real), **antes de empezar**, el paso a paso, **dónde se ve el
resultado** —varias pantallas, qué significa cada número y cuánto tarda en
aparecer—, lo que sale mal, y preguntas con nombre propio.

`FlowSighting` es la pieza que faltaba: una merma aparece en **seis** pantallas
con números distintos, y nadie sabía por qué. Ahora cada una dice qué muestra y
qué significa.

### Asistente de IA con base en la propia guía
`POST /guia/preguntar` (`@KitchenOrCashierAccess`, 20/min por usuario, 200 no
201). Responde SOLO con el contenido de la guía; si le preguntan cuánto se
vendió, dice dónde mirarlo en vez de inventar cifras.

- **La base de conocimiento se arma del MISMO contenido que lee la pantalla**
  (`buildGuiaKnowledgeBase`): si cambia un paso, el asistente responde distinto
  sin que nadie toque el prompt. Un texto aparte para la IA se habría
  desincronizado a la primera edición.
- **Recuperación por relevancia**: mandarla entera son ~23k tokens por pregunta
  (caro y ruidoso). Se manda el índice completo —barato, y evita el falso "no
  está en la guía"— más el texto de lo que más se parece: **~5,2k tokens**.
  El scoring pesa DÓNDE cae cada término (título 12 · resumen 5 · cuerpo 1, con
  techo) y hace match por raíz de 4 letras. Sin pesos, "cómo cierro la caja"
  traía el flujo de vender, que menciona "caja" de pasada. 10 tests.
- **Sin llave configurada responde 503 explicando que la guía escrita tiene la
  respuesta.** No inventa ni finge. El e2e cubre los dos caminos.
- El cocinero recibe solo SUS flujos como contexto (`audience`), lo que además
  abarata su pregunta.

### El contenido se mudó a `packages/domain/src/guia`
Revierte parte de §7.v37 por una razón nueva: el asistente corre en el API, y
`packages/guia` es source-only (lo transpilan los Next), así que Nest no puede
importarlo. `domain` sí compila a `dist`. Es dato puro sin IO. `packages/guia`
conserva los renderizadores y re-exporta el contenido, así que las apps no
cambiaron un solo import.

### Gotcha reencontrado
Un `nest start --watch` **de dos días** tenía el puerto 3001 y servía un `dist`
viejo: la ruta nueva daba 404 con el módulo correctamente mapeado en el log.
Ya estaba en la memoria de §7.v18 y volvió a pasar — si el API "responde cosas
viejas" en dev, buscar zombis ANTES de dudar del código.

## 7.v39 La guía cubre TODA la app: 30 flujos por perfil (2026-08-28)

> "8 son muy pocos, solo te di ejemplos": auditoría de las ~140 mutaciones del
> API para sacar los flujos reales de cada perfil. Verificado: typecheck 13/13,
> lint 0, unit 12/12 (domain 475), **e2e 51 suites / 544**, 0 controles <44 px.

**30 flujos** agrupados por área (`FlowArea`, porque 30 tarjetas sueltas no se
navegan): 9 de caja, 4 de cocina, 3 de inventario, 2 de compras, 4 de catálogo,
5 de dinero, 2 de configuración, 1 de control. Por perfil: **caja 9 · cocina 5 ·
dueño 25**.

### Tres correcciones de fondo al asistente
1. **La recuperación se degradó con 30 flujos** (10/17 acertaba el primero, y en
   un caso el correcto no llegaba). Causa: un término genérico en un título
   pesaba igual que uno distintivo. Se agregó **IDF** —un término que está en
   media guía vale casi cero— más raíz de palabra con mínimo de 4 caracteres
   (sin él, "arriendo" se recortaba a "arr" y no encontraba "arriendos").
   Resultado: **19/19 llegan**, 15/19 primero.
2. **El modelo respondía en VOSEO** ("escribís, marcás, guardás"), que viola la
   regla de copy del repo. El prompt ahora lo prohíbe con ejemplos concretos —un
   modelo sigue un ejemplo mucho mejor que una regla— y `tieneVoseo()` (puro,
   6 tests) lo verifica. Detectarlo por terminación NO sirve: "más" y "después"
   acaban igual, y **el futuro en tuteo también** ("marcarás", "podrás"). Se
   distingue por la raíz: el futuro conserva el infinitivo, el voseo lo recorta.
3. **Una respuesta vacía del proveedor se devolvía como respuesta buena**,
   dejando un recuadro en blanco. Ahora es un fallo honesto (503).

### El e2e del asistente ya NO llama al modelo real
Cada test tardaba 2,4–3,4 s, peligrosamente cerca del timeout de 5 s de jest.
Al pasarse, la suite abortaba sin correr su `cleanDb` y **arrastraba a 30 suites
siguientes** con errores que no tenían nada que ver (404 al crear ventas, 409 de
caja abierta). Se mockea `LLMService`: 8 tests en 75 ms, sin red y sin cobrar.
Lo que se verifica es el CONTRATO —validación, roles, prompt con la guía dentro,
proveedor caído—; la calidad de la recuperación se mide en `domain`.

⚠️ **Correr varias veces el e2e en paralelo corrompe la base de test**: el
`cleanDb` de una borra los usuarios de otra a mitad de vuelo y aparecen 401 y
409 sin relación con el cambio. Antes de dudar del código, `pkill -f "jest
--config"` y correr UNA vez.

## 7.v40 Auditoría de la guía: 3 bugs que introduje y no daban error (2026-08-28)

> Auditoría adversarial de §7.v38/v39 pedida por el dueño. Ninguno de los tres
> hallazgos rompía nada: por eso ninguno había salido en typecheck, lint ni en
> 545 tests. Verificado: 13/13, lint 0, unit 12/12, e2e 51/545, builds 8/8.

### 1. El manual interno viajaba al navegador del CLIENTE (el grave)
`packages/domain` compila a **CommonJS**, que no se puede podar. Al colgar la
guía del barril principal (`export * from './guia'`), sus ~250 KB entraban en
el bundle de CUALQUIER app que importara algo de `domain` — y `apps/web` importa
`buildWebOrderLink` para el checkout. Resultado: quien abría **tercos.co**
descargaba el manual de operación, con "PIN de aprobación", anomalías, cómo se
cierra la caja y cuánto cuesta una cortesía.

Se expone por **subruta** (`@pos-tercos/domain/guia`), fuera del barril. Como el
API compila con `moduleResolution: node` —que no entiende el mapa `exports`—
hace falta además el stub `packages/domain/guia/package.json`, que resuelve por
ruta física. **Bundle del cliente: 522 KB → 325 KB (−38 %)**, y sin rastro de la
guía ni en cliente ni en servidor. Admin y cocina la conservan, que sí la usan.

> Regla que queda: **`domain` es CJS. Todo lo que se cuelgue de su barril entra
> al bundle de las cinco apps.** Lo pesado va por subruta.

### 2. Diez de veinticinco íconos no existían
Caían al genérico en silencio: diez tarjetas con el ícono equivocado. Falla
invisible para el compilador porque `chapterIcon` tiene fallback a propósito.
Test nuevo: todo icono declarado en el contenido tiene que estar en el mapa.

### 3. El 404 de cocina salía en inglés
"This page could not be found" — el default de Next. Se destapó verificando que
un cocinero no pueda abrir un flujo que no le toca (el 404 es correcto; el texto
no). §3.5 ya lo había corregido en `apps/web` y quedó pendiente en las otras dos.
Ahora admin y cocina tienen el suyo, con el mismo tono.

### Lo que se auditó y estaba bien
Integridad del contenido (30 ids únicos, kebab-case, `seeAlso` sin enlaces
rotos, todos con pasos y con "dónde se ve"), aislamiento por audiencia (el
cocinero no recibe flujos ajenos ni en la pantalla ni en el contexto de la IA),
el reintento anti-voseo no puede entrar en bucle (el segundo intento se devuelve
tal cual), guards y throttle del endpoint, y 7 rutas en celular sin
desbordamiento, sin controles <44 px y sin errores de consola.

## 7.v41 Simulación financiera aleatoria: la operación probada contra una contabilidad sombra (2026-08-28)

> Las suites existentes prueban escenarios ESCRITOS A MANO: alguien pensó un
> caso, lo montó y verificó el número — eso encuentra lo que se sospecha. Esta
> ataca lo que nadie pensó: genera operaciones al azar y exige que todos los
> reportes cuadren contra una contabilidad independiente.
> Verificado: 21.000 operaciones sobre 65 semillas, e2e 53 suites, typecheck
> 13/13, lint 0.

### Qué es
`apps/api/test/simulacion-financiera.e2e-spec.ts` + `test/simulation/`. Arma un
negocio completo por HTTP y dispara operaciones elegidas por peso, como un día
real:

**Caja:** venta de mostrador · domicilio con envío · descuento manual por línea
y sobre el total (fijo y %) · promoción automática · cuenta dividida en 2-3
partes · cuenta abierta (crear ahora, cobrar después) · edición de un pedido ya
cobrado · anulación · reembolso · movimientos de caja · cierre con arqueo de
efectivo y de cada medio digital.
**Web del cliente:** pedido para RECOGER y a DOMICILIO desde `POST /web/orders`
(sin sesión, con token firmado), cobro del cajero, marcar listo y marcar
entregado.
**Catálogo:** productos de reventa, preparados con receta y merma, combos,
**tamaños** (con receta propia aditiva) y **extras** (con su `recipeDelta`).
**Inventario:** producción de subproductos · merma y su anulación · cortesía y
su reversa · conteo físico con faltante · compra por factura con flete.

### La regla que la hace útil
**El modelo sombra está escrito desde esta especificación, nunca copiado de
`src/`.** Si reusara `expandRecipeOneLevel`, `runLedgerFifo` o
`applyPromotion`, un error en esas funciones se reflejaría idéntico en el
"esperado" y el test pasaría celebrando el bug. La receta se expande a mano, la
cola FIFO se reimplementa en veinte líneas y el motor de promociones vive
aparte en `test/simulation/promos.ts`.

### Las 19 leyes
Ingreso igual en P&G, resumen de ventas y suma de ventas · el envío no es
ingreso pero sí plata recaudada · lo cobrado por método suma el ingreso · el
COGS es el costo FIFO real lote por lote · merma, cortesía y reembolso cuestan
lo que costó el lote que salió · las unidades en stock son las que dejó la
operación · el inventario vale lo que costó lo que queda · **conservación del
valor: lo comprado = lo consumido + lo que queda** · el efectivo esperado cuadra
· ninguna venta tiene líneas que no sumen su total · el flete se resta aparte y
no encarece ningún lote · lo regalado es exactamente lo que dice el descuento ·
repetir con la misma clave no duplica · el cierre da descuadre 0 · una cuenta
abierta no aporta un peso hasta cobrarse · el pedido web recorre su ciclo
(recoger termina en listo, domicilio cierra en entregado) · el tamaño y los
extras cobran de más y descuentan de más · los cuatro tipos de promoción se
aplican y ninguna línea mezcla promoción con descuento manual · **el faltante
detectado al contar sale del inventario y no aparece en ninguna línea del P&G**.

### Hallazgo abierto: el faltante de conteo no está en el P&G (L19)
Un conteo físico que encuentra menos de lo que dice el sistema genera un ajuste
manual negativo, y el ledger lo trata como corrección, no como pérdida ("sale
del libro y listo", `run-ledger.ts`). El valor se va del inventario y **no entra
ni al costo de lo vendido, ni a la merma, ni a las cortesías**: el margen bruto
queda alto por exactamente esa plata. Solo se ve en el historial de conteos, y
en el reporte de uso y mermas aparece NETO (una reposición manual lo compensa y
puede esconderlo). L19 lo documenta y lo mide; si se decide que un faltante de
conteo sí es pérdida a reportar, ese caso es el que hay que cambiar.

### Reproducir un fallo
El mensaje trae la semilla. La corrida entera se deriva de ella:
```bash
SIM_SEED=404 SIM_OPS=400 pnpm -F @pos-tercos/api test:e2e -- --testPathPattern simulacion-financiera
```
`SIM_SEED` acepta varias separadas por coma. CI corre 5 semillas × 120
operaciones; el nightly, 40 × 400.

### Tres tolerancias que son decisiones, no laxitud
- **Deriva FIFO**: `roundCost` trabaja a 4 decimales. La auditoría de 2026-07-25
  acotó la deriva en **$0,48 por millón**; el test ahora la EXIGE — si la
  supera, dejó de ser redondeo.
- **Efectivo esperado, ±1 peso**: prorratear el envío entre las partes de una
  cuenta dividida produce totales que caen justo en medio peso, y ahí dos sumas
  de coma flotante equivalentes redondean a lados distintos.
- **Unidades de stock**: la tolerancia se deriva de CUÁNTOS movimientos tuvo el
  item (cada `delta` se guarda con 4 decimales), no de un épsilon inventado.

### La trampa del arnés que costó encontrar (arreglada para las 53 suites)
Con ~10.000 peticiones por corrida aparecían fallos imposibles: un **404 vacío
en una ruta que existe** y un **401 cuyo cuerpo era el error de autenticación de
otra API**. La causa no era la app: `app.init()` deja el servidor sin escuchar,
y entonces **supertest levanta y cierra un socket POR PETICIÓN**; a esa escala
el sistema recicla puertos en TIME_WAIT y alguna petición aterriza en otro
proceso que escuche en la máquina. `bootstrapApp` ahora abre **un** socket para
toda la suite. Las tres suites de concurrencia que ya hacían su propio
`app.listen(0)` para esquivar el mismo problema quedaron simplificadas.

⚠️ **Dos corridas de e2e a la vez corrompen la base de test** (el `cleanDb` de
una borra los usuarios de la otra) y **editar el spec mientras corre** hace que
jest levante un archivo a medio escribir. Los dos síntomas son 401/404 sin
relación con el cambio.

## 7.v42 Vender sin stock: el costo se estima y la factura lo corrige (2026-08-28)

> `apps/api/test/venta-forzada-costo.e2e-spec.ts`. `force-available.e2e-spec.ts`
> ya probaba la MECÁNICA (que se pueda cobrar y que el inventario quede en
> negativo); faltaba probar por la API lo que le importa al dueño: **cuánto
> costó** ese plato que se vendió sin tener el insumo cargado.

Los cuatro casos, con las cuentas a la vista:
1. **Sin ninguna compra previa no se inventa un costo**: queda como
   `cogsUnknownQty`, y el COGS no suma. Decir $0 sería afirmar que el insumo era
   gratis; decir "no sé" es distinto.
2. **Con un precio conocido el faltante se ESTIMA** al último precio y se
   declara estimado (`cogsEstimatedQty > 0`) — un estimado presentado como
   exacto es el mismo problema que el $0.
3. **La factura posterior corrige al costo REAL**, por la diferencia y sin
   contar doble: 200 g estimados a $30 que costaron $50 suben el COGS $4.000, y
   `cogsEstimatedQty` vuelve a 0.
4. **La valuación no cuenta las unidades que todavía se deben**: entran 500 g,
   200 tapan el descubierto, el inventario vale 300 g — no 500.

⚠️ Al escribir estos casos la primera cuenta salió mal y la app tenía razón: la
compra intermedia ya había saldado el primer descubierto, así que la deuda viva
era de 200 g y no de 100. Las deudas se saldan con la PRIMERA entrada que llega.

## 7.v43 El faltante de conteo pasa a ser una pérdida con nombre (2026-08-28)

> Lo encontró la simulación (§7.v41 L19): un conteo físico que halla menos de lo
> que dicen los libros generaba un ajuste negativo que el ledger trataba como
> corrección — "sale del libro y listo". El valor se iba del inventario y **no
> entraba a ninguna línea del P&G**, así que el margen bruto quedaba alto por
> exactamente esa plata. En las corridas medidas, ese faltante invisible era del
> **mismo orden que la merma declarada** ($3.413 contra $2.259): una se
> reportaba y la otra no, y la que no se reportaba es la que nadie declaró.
> Verificado: domain 489, e2e 55 suites / 674, typecheck 13/13, lint 0.

### La regla
- **`sourceType='stock_count'` ⇒ es pérdida.** Sale en su propia línea
  (`shrinkageCost`), baja el neto y entra al margen de contribución (escala con
  el movimiento del local, igual que la merma).
- **Ajuste manual suelto (sin `sourceType`) ⇒ NO es pérdida.** Ese lo teclea un
  admin para corregir un dato mal cargado; contarlo como pérdida cobraría dos
  veces el mismo insumo. El sistema YA distinguía los dos casos — solo no lo
  aprovechaba.
- **Línea propia, no dentro de la merma**: la merma alguien la declaró, el
  faltante apareció solo al contar. Verlas separadas es el dato; si el faltante
  pesa como la merma, hay algo que revisar en porciones y bodega (la pantalla lo
  dice explícitamente cuando pasa).
- **Se estima como todo lo demás** (§7.v32): faltar sobre inventario ya en
  negativo no lo hace gratis, y la factura posterior corrige al costo real.
- **Viaja en el snapshot**: sin eso, un P&G que arranque antes del corte perdía
  la pérdida y el margen volvía a inflarse.

### Dónde
`run-ledger.ts` (balde `shrinkage` + `shrinkageCostBySource` + `DebtKind`
`'faltante'`), `PnlReport.shrinkageCost`, `MonthlyStatement`, `computeBreakEven`
y la línea en Finanzas → Estado. Las historias aleatorias del nightly ahora
emiten faltantes Y correcciones sueltas; las correcciones van detrás de
`includeCorrections` (apagado por defecto) porque rompen la conservación del
valor **a propósito** y dejarían las leyes midiendo un fenómeno que no es error.

El reporte de uso y mermas **separa** las dos columnas: el faltante sale solo
de los conteos (`sourceType='stock_count'`) y el ajuste tecleado a mano va
aparte, así que una reposición manual positiva ya NO puede tapar un faltante
dejando el neto en cero. Rastro completo: el historial de conteos.

### Auditoría del propio cambio: tres huecos que abrió reportar el faltante
Reportar una pérdida nueva no es solo sumar una línea. Al auditar el cambio
aparecieron tres consecuencias, las tres cerradas:

1. **La línea estaba en Finanzas pero NO en la pantalla de Costos**, que muestra
   la merma. El dueño veía media pérdida según qué pantalla abriera.
2. **Un conteo mal hecho dejaba la pérdida para siempre.** La merma y la
   cortesía ya tenían camino de vuelta (§7.v18); el faltante nacía sin él, y
   además el stock volvía SIN costo (10 unidades valuadas como 4). Ahora un
   conteo que encuentra de más deshace los faltantes pendientes de ese item a su
   costo original, y **netea en el mes en que se declaró la pérdida**, no en el
   de la corrección. Lo que sobre es una sobra de verdad y entra sin costo
   —inventarle un precio sería peor que declararlo desconocido—.
   ⚠️ El pool de faltantes pendientes **viaja en el snapshot**, como las deudas:
   sin eso, una corrección posterior al corte no sabía a qué costo devolver
   (lo detectó la LEY 6 de las historias aleatorias, no una revisión a ojo).
3. **El reporte de uso ESTIMABA el faltante** al último precio de compra, porque
   "el ledger no le atribuye costo a un ajuste". Ese comentario quedó obsoleto:
   ahora lee el costo REAL del ledger, igual que la merma. Si no, había dos
   números para la misma pérdida según la pantalla — justo lo que esta tanda de
   trabajo existe para impedir. Hay una ley que fija que coincidan.

### Una cuarta cosa que salió del mismo hilo: la cota de deriva no miraba los movimientos
La ley del faltante empezó a fallar por $0,062 sobre $1.983 — deriva de
redondeo, pero mayor de lo que la cota admitía. La causa: las cantidades se
guardan con **4 decimales** y una receta con merma da gramos periódicos
(100 / 0,9 = 111,111…), así que cada movimiento redondea un poco contra un
oráculo de precisión infinita. Sobre cientos de movimientos eso corre los bordes
de los lotes y el costo FIFO se separa por milésimas.

La cota (`derivaMaxima`) solo miraba el VOLUMEN, así que en una línea chica el
piso de $0,05 se quedaba corto. Ahora suma un término por movimiento
(`DERIVA_POR_MOVIMIENTO = 1e-3`), que es lo que corresponde al origen del error.
Sigue siendo mucho menos que el error más chico que importa: un conteo entero
mal atribuido vale decenas de pesos, no centésimas.

## 7.v44 Dos costuras de dinero que no tenían una sola prueba (2026-08-28)

### Conciliación bancaria — `conciliacion-bancaria.e2e-spec.ts` (10 casos)
El parser del CSV tenía tests; **el emparejamiento no tenía ninguno**, ni unit
ni e2e — y es el que levanta la bandera de fraude. Empareja de forma golosa por
monto con ventana de ±24 h, así que un orden equivocado empareja el abono que no
era y deja limpia una venta que no lo está.

Cubre: emparejado exacto · plata en el banco que el POS no registró
(`unmatched_csv`) · venta cobrada por transferencia que nunca llegó
(`unmatched_sale`) · cuenta dividida en dos abonos (la unidad de match es el
PAGO, no la venta) · un mismo pago no empareja dos abonos (si no, un cobro
duplicado pasaría desapercibido) · la ventana de ±24 h · el efectivo no
participa · la venta de la NOCHE del último día del extracto sí se revisa
(regresión de §1.C) · cada fuente solo empareja SUS métodos · un CSV vacío se
rechaza en vez de devolver un reporte en ceros, que se leería como "todo cuadra".

### Tesorería — `tesoreria-conservacion.e2e-spec.ts` (10 casos)
Es la pantalla donde se lee "cuánta plata tengo" y arma el saldo sumando SIETE
fuentes. Cada una tenía su suite; la identidad completa no la verificaba nadie:

    saldo = inicial + cobrado − pagado + traspasos + ajustes

Cubre: el ancla · cobro en efectivo y transferencia a su bolsillo · cuenta
dividida repartida · **el domicilio no entra a ningún bolsillo** (§7.v30) ·
traspaso que no cambia el total · factura pagada mixta (con comprobante, como en
la app) · ajuste manual · anulación de un movimiento · la ley de reconstrucción
de cada bolsillo · un compromiso pendiente no baja el saldo pero sí lo proyectado.

## 7.v46 Devengado contra pagado: las dos vistas de la misma plata (2026-08-28)

> `apps/api/test/devengado-vs-pagado.e2e-spec.ts` (5 leyes). El negocio lleva
> DOS libros sobre los mismos gastos y los dos son correctos: el **estado de
> resultados** cuenta lo DEVENGADO (la nómina y los costos fijos del mes pesan
> aunque no se hayan pagado — responde "¿este mes gané o perdí?") y **Finanzas
> más tesorería** cuentan la CAJA (lo que salió del bolsillo y lo que se debe —
> responde "¿con cuánta plata cuento?"). Cada módulo tenía su suite; que los dos
> se muevan de forma coherente no lo verificaba nadie.

Las leyes: trabajar sin cobrar YA pesa en el resultado y aparece como pendiente
· pagar NO cambia el resultado del mes trabajado pero sí la caja **del mes en
que se paga** · lo devengado de una semana = lo abonado + lo que falta · un
costo fijo recurrente pesa UNA vez en el mes, se pague cuando se pague · anular
un pago devuelve la plata al bolsillo y la deuda a pendiente **sin tocar el
resultado** (anular el PAGO no borra el trabajo).

La separación temporal es el punto: el trabajo puede ser de mayo y la plata
salir en agosto. Si el pago volviera a restar del resultado, mayo cargaría dos
veces el mismo sueldo; si la caja lo pusiera en mayo, agosto se leería con más
plata de la que tiene.

⚠️ `pending.payroll` es el pendiente de TODAS las semanas sin saldar, no el de
una: la identidad por semana vive en `netOwed = paidTotal + remaining`.

## 7.v45 Un test que se caía todas las noches después de las 7 (2026-08-28)

`merma-produccion.e2e-spec.ts` calculaba "hoy" con `toISOString().slice(0,10)`,
que es UTC: en Bogotá, a partir de las 19:00, devuelve el día SIGUIENTE. La
suite pedía el P&G de mañana, no encontraba nada y fallaba — justo en la franja
en la que este negocio vende. Pasaba toda la tarde y se caía de noche.

El repo ya tenía `hoyLocal()` en `test/helpers/local-day.ts` con ese comentario
exacto; esa suite no lo usaba. Corregido. **Ninguna otra suite tiene el patrón**
(en `cogs` y `payroll-weekly` aparece dentro de comentarios y de un caso que
prueba justamente el comportamiento local correcto).

## 7.v46 Auditoría de la tanda antes de desplegar: el segundo muerto y la pantalla que negaba la pérdida (2026-08-29)

> Auditoría completa de los ajustes pendientes (§7.v41–v45) antes de llevarlos a
> QA y producción. Los gates ya estaban verdes: los tres hallazgos salieron de
> leer el código y de correr la suite nueva en aislamiento, no de un test rojo.
> Verificado: typecheck 13/13, lint 0, unit 1.303, e2e 56 suites / 681.
> Sin migración.

### 1. La pantalla de uso le decía al dueño que el faltante no cuesta
§7.v43 hizo que el faltante de conteo fuera una pérdida real: se valoriza al
costo del lote que salió y **baja el resultado del mes**. El backend quedó
correcto y la pantalla de *Uso y mermas* se quedó con el texto viejo, que
afirmaba dos cosas ahora falsas: que la cifra «es aproximada (se estima al
último precio de compra)» y que **«no entra al estado financiero»**.

Es exactamente la falla que esta tanda de trabajo existe para cerrar: dos
pantallas diciendo cosas distintas sobre la misma plata, y la que el dueño abre
para investigar una pérdida era la que la negaba.

- La leyenda ahora explica las tres columnas por lo que son: **merma** (alguien
  la declaró), **faltante** (apareció al contar) y **ajustes** (corrección de un
  dato mal cargado — esos sí no cuestan). Y dice que las dos primeras son costo
  real y bajan el resultado.
- La tilde de aproximado (`~`) se muestra **solo cuando de verdad se estimó**.
  Para eso hizo falta un dato que no existía: `InventoryUsageRow.shortageCostEstimated`,
  espejo de `wasteCostEstimated`. Sin él la fila daba por exacto un número que
  el estado financiero ya declaraba provisional.
- «sin costo» pasó a **«sin valorizar»**: el motivo ya no es que falte una
  factura de referencia, es que el costeo todavía no puede ponerle precio.

### 2. Un ítem sin faltante figuraba como «sin poder valorizar»
Cuando un conteo encuentra DE MÁS, el ledger netea la devolución en el mes en
que se declaró la pérdida, así que ese conteo no tiene costo propio. El reporte
leía esa ausencia como «no lo sé» y contaba la fila entre las no valorizadas,
aunque en el período no hubiera faltado nada. Sin faltante neto la respuesta es
**$0**, que no es lo mismo que desconocido. Regresión en `stock-counts`
(verificada: falla con la lógica anterior).

### 3. El segundo del día en que las promociones no existen
La simulación financiera (§7.v41) falla al azar si la corrida cruza el último
segundo del día local. No es un problema de plata:

Una promo «todo el día» se guarda `00:00:00 → 23:59:59` y el motor evalúa la
ventana como **[inicio, fin)**, así que a las 23:59:59 no aplica. Y no se puede
escribir mejor: `parseTimeToSeconds` solo acepta horas `00–23`, o sea que
**ninguna ventana puede cubrir los 86.400 segundos del día**. En el local es un
segundo de madrugada sin descuento —inofensivo, y cambiar la comparación
rompería el ramo de cruce de medianoche—; para la contabilidad sombra, que
asume esas promos siempre vigentes, era un descuadre de dinero que no era de
dinero.

- La simulación **espera a que pase la medianoche** si arranca una operación en
  los últimos dos segundos del día (`evitarElSegundoSinPromos`). El margen es de
  dos segundos porque la promo se evalúa en el SERVIDOR.
- Y su rango de reportes dejó de ser `hoy..hoy`: va **desde el día en que
  arrancó la semilla** hasta el actual. Una corrida que empieza a las 23:59
  termina al día siguiente, y con el rango pegado a «hoy» las ventas de antes de
  medianoche se caían del reporte.
- El agujero queda **fijado con un test** en `apply-promotions.test.ts`: es
  invisible hasta que algo lo cruza, y el que lo cruzó tardó en confesar por qué.

### 4. El hallazgo que solo apareció probando en QA con datos reales
Con las tres correcciones arriba desplegadas, un conteo que encuentra DE MÁS
seguía rompiendo la pantalla: no tiene costo propio —su devolución se atribuye
al conteo que DECLARÓ la pérdida, o sea al mes en que se perdió— y el reporte
leía esa ausencia como «no lo sé» **para el ítem entero**, borrando el costo
correcto de los demás conteos del período. En QA: el P&G cobraba $6.500 y la
pantalla decía «sin valorizar».

Solo un faltante **declarado** (`delta < 0`) sin costo es de verdad un
«todavía no lo sé». La regresión compara el total del reporte contra la línea
del P&G, que es el invariante que importa (los dos números tienen que ser el
mismo). Ninguna suite lo cubría porque ninguna tenía, en un mismo período, el
conteo que pierde, el que corrige y uno nuevo que vuelve a perder.

⚠️ La rama de trabajo se llamaba `test/**`, que **no está en los triggers de
push del CI** (`main`, `refactor/**`, `chore/**`, `feat/**`, `fix/**`): sus seis
commits nunca corrieron en CI. El PR sí lo dispara, pero conviene nombrar las
ramas con un prefijo cubierto.

## 7.v47 La factura se puede guardar antes de confirmar, y anular después (2026-08-29)

> Pedido del dueño: poder editar o eliminar una factura, pero de verdad — que
> se ajuste lo pagado, las existencias, el gramaje y todo lo que implica, sin
> dejar ruido ni descuadres. Y con una condición dura: **no comprometer lo que
> hoy funciona**. Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes
> (domain 506, admin 213, api 133), **e2e 59 suites / 732**, builds 8/8,
> simulación 20 semillas × 400 operaciones (420 leyes) y 20.000 historias
> aleatorias del motor. Migración: `20260829120000_invoice_void`.

### Lo que había antes (y por qué el pedido no era trivial)
Una factura nace CONFIRMADA: `POST /invoices/manual` y `from-photo` crean y
confirman en el mismo request (*"único endpoint que persiste. Sin draft
intermedio"*). Confirmar escribe en **seis** lugares, y solo dos se deshacen
solos releyendo la fila: los `inventory_movements` (insert-only, §4.4) y los
lotes FIFO derivados de ellos no se pueden editar.

Auditoría previa de la superficie: **siete** consultas leen facturas desde
fuera del módulo y **seis filtran positivamente por `CONFIRMED`** (tesorería,
P&G, estado financiero ×2, reporte de compras, sugerencias). La única que no
miraba el estado era la suma de pagos de Tesorería — cerrada abajo.

### 1) Guardar como borrador (riesgo casi nulo)
Botón **"Guardar para revisar"** en el modal: la factura queda
`PENDING_REVIEW`, editable y borrable **sin límite de tiempo**, y no toca
inventario, costos, proveedores ni ningún reporte. Se confirma después con el
mismo `POST /invoices/:id/confirm` de siempre — **ese camino no cambió**.

- **Valida LO MISMO que confirmar**, reusando `InvoicesService.assertPayloadConfirmable`
  y no una copia: un borrador siempre tiene que poder confirmarse tal como
  quedó. Dos validaciones para el mismo contenido se separan con el tiempo.
- **No crea el proveedor**: un borrador que se borra no debe dejar un proveedor
  suelto en el catálogo. El NIT viaja en la extracción y el confirm lo upserta.
- **El pago no viaja**: se declara al confirmar. Registrar plata contra algo que
  todavía puede borrarse dejaría un pago sin factura.
- **`baseFactor` se persiste** en la extracción guardada (`ExtractedInvoiceItem`
  + el normalizador único). Sin eso, al reanudar volvía la conversión sugerida
  y al confirmar entraba **otra cantidad de mercancía** — el daño silencioso
  que describe `conversionSospechosa`.
- La extracción guardada pasa a ser **lo revisado**, no lo que leyó la IA (el
  modal inicializa sus campos desde ahí); los avisos de la IA se conservan.
- Aviso en `/invoices` cuando hay borradores sin confirmar: uno olvidado es
  mercancía que llegó y que el sistema no tiene.
- Endpoints: `POST /invoices/draft` · `PUT /invoices/:id/draft` (AdminAccess).

### 2) Anular una factura confirmada
`POST /invoices/:id/void` — **solo Dueño, con PIN, dentro de 3 días** desde que
se confirmó. Estado nuevo `VOIDED` (las seis consultas la excluyen solas).

**Cómo queda exacto**: por cada movimiento que creó la factura se escribe uno
compensatorio **con la fecha del original** y `sourceId` apuntando a él. En el
replay llega pegado a su lote, antes de que nadie lo consumiera, así que todo
lo posterior se recalcula como si la compra nunca hubiera existido: las ventas
que ya se habían comido esa mercancía pasan a ser **faltantes estimados con su
deuda**, que la factura corregida salda al costo real (§7.v32). Nada se borra
ni se edita — la factura queda con sello, motivo y autor.

**Reglas duras (NO invertir sin leer esto)**
- **Una factura pagada no se anula directo**: primero se deshace el pago (Dueño
  + PIN, camino que ya existía), y así nadie tiene que adivinar a qué bolsillo
  vuelve la plata. Además, al anular se limpia `payment_status` a NULL: lo
  exige el CHECK `chk_invoice_payment_only_when_confirmed` y **hace imposible
  por construcción** que una anulada se cuele en la suma de pagos de Tesorería,
  que era la única consulta que no miraba el estado.
- **La anulación borra los cortes del motor posteriores a esa fecha.** Como la
  reversa nace con fecha vieja, un corte posterior quedó calculado sin ella y
  el error sería permanente y silencioso (el replay incremental solo carga
  movimientos ≥ corte). Borrarlos hace que los reportes caigan a replay
  completo —correcto siempre, ~180 ms— hasta que el cron del día 2 los
  reconstruya. **Es a prueba de fallos: el peor caso es más lento, nunca mal.**
- **Idempotencia por movimiento** (`idempotencyKey = invoice-void:<id>`) + claim
  condicionado por estado + tx `Serializable`: tres anulaciones simultáneas
  devuelven la mercancía UNA vez.
- **`lastUnitCost` y `supplier_products` se recalculan** contra las facturas que
  siguen vivas. Si era la única compra quedan **sin dato**, no en cero: cero
  significaría "es gratis". El último costo se deriva del movimiento (que ya
  tiene el costo por unidad de inventario) × el factor del insumo, para no
  re-adivinar la conversión de esa compra.
- **La caché del ledger es de 60 s**: tras anular, el P&G refleja el cambio
  cuando vence (misma staleness deliberada que la reversa de merma, §7.v18).
- Pasados los 3 días el camino sigue siendo el **ajuste manual de inventario**.

**La UI muestra el impacto ANTES de decidir** (`GET /invoices/:id/void-preview`):
qué insumo baja, en cuánto queda y —en rojo— **cuáles quedan en negativo**,
porque esos son los que la caja va a dejar de vender (`assertStockSufficient`
rechaza el cobro). Es la consecuencia que más se siente el mismo día y sin ese
aviso anular se siente inofensivo.

### El motor de costos: una rama nueva y dos bugs que encontró el azar
`runLedgerFifo` entiende `sourceType='invoice_reversal'`: **quita del inventario
EL lote de esa compra**, no las unidades más viejas de la cola. La diferencia no
es cosmética — un consumo FIFO normal se comería el lote anterior y descontaría
un costo que no es el de la compra que se deshace.

Dos cosas aparecieron corriendo historias aleatorias, no leyendo el código:
1. **Si la compra había saldado deudas** (llegó mercancía a un inventario en
   negativo), el lote no quedó en la cola: anularla obliga a **devolver la deuda
   y desatribuirle el costo** al consumo que la debía. Sin eso la anulación se
   comía lotes ajenos y el COGS quedaba mal — lo delató la simulación
   financiera, con 121k de diferencia.
2. **Un lote SIN costo conocido también salda deudas**, y ese saldo no se estaba
   registrando: anularlo perdía las unidades y el inventario del reporte se
   separaba del de la base. Lo delató la LEY 1 sobre 20.000 historias.

### Cómo se demostró que no se rompió nada
**Prueba de oro** (`ledger-golden`): congela el resultado exacto del replay
sobre **300 historias aleatorias**, generada con el código ANTERIOR al cambio y
commiteada primero. La rama nueva reacciona a un `sourceType` que no existe en
ninguna fila previa, así que para toda la historia ya existente el motor tiene
que dar lo mismo hasta el último decimal — y lo da. Para regenerarla a
propósito: `LEDGER_GOLDEN_UPDATE=1`.

Además: 12 casos de escenario de la reversa (varios comparan contra una historia
gemela **sin** la compra), 23 e2e de anulación, 19 del borrador, la operación
`facturaAnulada` en la simulación financiera —cuya contabilidad sombra **no
registra nada**, que ES la ley— y `includeVoidedPurchases` en las historias
aleatorias del motor, así que las 11 leyes matemáticas ahora también cubren el
camino nuevo.

### Auditoría del propio cambio: 6 correcciones
Pasada adversarial después de implementarlo. Ninguna de las seis daba error ni
salía en los tests — todas salieron de releer el código contra el resto del repo:
1. **La foto se podía borrar mientras se guardaba el borrador**: el diálogo era
   cerrable durante el guardado y cerrar dispara `discardPhoto`. Ventana chica,
   pero el borrador quedaba apuntando a una foto que ya no existe.
2. **La cola vacía se borraba en vez de quedar en cero.** El consumo normal
   (`consumeFifo`) deja el arreglo vacío; mi remoción borraba la clave, así que
   el stockable desaparecía de `remaining` en vez de figurar en cero. Una
   diferencia de forma según CÓMO se vació la cola es lo que después confunde a
   un reporte.
3. **El recálculo del último costo miraba solo los 30 movimientos más
   recientes**: si esos 30 eran todos de facturas anuladas, el ítem quedaba sin
   último costo teniendo compras buenas más atrás. Ahora se parte de las
   facturas VIVAS (`sourceId` es texto suelto, así que la unión va en dos
   consultas a propósito).
4. **Las 3 acciones nuevas no tenían etiqueta en la bitácora** y se habrían
   mostrado con el código crudo (`INVOICE_VOIDED`), contra §3.
5. **El borrador con foto no verificaba que la foto existiera**, a diferencia de
   confirmar.
6. Faltaba el caso e2e que más importa: **anular una factura cuya mercancía ya
   se consumió** — la pérdida queda estimada con deuda, y la factura corregida
   la salda al costo real (verificado punta a punta contra el P&G).

Verificado además: sin deriva de schema en `invoices` (las dos que reporta
`migrate diff` son preexistentes y están documentadas), `test-support` no sale
del barril de `domain` (no viaja al bundle del cliente), la web y la cocina no
leen facturas, y la ficha de una anulada no ofrece acciones de pago
(`InvoicePaymentSection`/`InvoicePaymentActions` ya filtran por CONFIRMED).

### Deuda conocida
- El generador de historias emite la anulación pegada a su compra, que es como
  la escribe la app. El camino defensivo para una reversa suelta existe (consume
  por FIFO normal) pero solo está cubierto por un test de escenario.
- **La caché del ledger es de 60 s**: tras anular, el P&G refleja el cambio
  cuando vence. Es la misma staleness deliberada de la reversa de merma
  (§7.v18); invalidarla exigiría que `InvoicesModule` importara `ReportsModule`.
- En `/inventory/movements` la reversa se ve como "Compra" con delta negativo.
  El tipo `PURCHASE` es deliberado —así el reporte de uso la NETEA contra lo
  comprado en vez de contarla como ajuste— pero la etiqueta se lee rara; lo
  explica la nota del movimiento.
- Los 3 días se cuentan como **72 horas** desde `confirmedAt`, no como días
  calendario.

## 7.v48 La impresora solo obedece a la caja (2026-08-29)

> Auditoría de seguridad. El hallazgo que importaba no estaba en la API —que
> salió limpia en 15 de los 20 puntos revisados— sino en el print-agent.
> Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes (print-agent 82,
> +13), **e2e 60 suites / 741**, 8 builds, y la matriz HTTP del agent ejercitada
> contra el servidor real. Sin migración.

### Cualquier página que abriera el cajero abría el cajón monedero
Tres decisiones se combinaban mal: `secretOk` devuelve `true` cuando no hay
secreto configurado (y el `.env` que se instala en el mostrador no lo tiene),
`Access-Control-Allow-Origin: *` con `Allow-Private-Network: true` invita a
cualquier origen, y `/drawer-open` ejecuta `kickDrawer` **aunque el body no
valide**. Un anuncio, un link de WhatsApp o un QR escaneado en la tablet del POS
hacían `POST http://127.0.0.1:9120/drawer-open` y el cajón se abría. Con
`enctype="text/plain"` ni siquiera hay preflight: las cabeceras CORS no
participan y el request ejecuta igual.

**El secreto compartido no podía ser la solución**: el navegador le pega al
agent directo (`features/sales/api/print.ts`) y meterlo ahí lo publicaría en el
bundle; además configurarlo mueve el `listen` a `0.0.0.0` (toda la LAN).

### La regla
- **La barrera es el header `Origin`**, que lo pone el navegador y una página no
  puede falsificar. Se aplica **solo a los POST** (imprimir y abrir el cajón):
  `GET /health` y `/printers` quedan abiertos, no tienen efecto físico y
  romperlos dejaría al mostrador sin diagnóstico.
- **Sin `Origin` pasa**: es la API (adapter escpos), `curl` o el chequeo de
  vida. Una página web NO puede omitirlo en un POST, así que no abre nada.
- **Cualquier `localhost`/`127.0.0.1`, en cualquier puerto, pasa** — todo
  desarrollo cubierto sin configurar nada.
- **Los dominios del negocio van EN EL CÓDIGO** (`ORIGENES_DEL_NEGOCIO` en
  `auth.ts`), no en una variable: si dependieran de la config, olvidarla en la
  PC del mostrador dejaría la caja sin imprimir.
- `PRINT_AGENT_ALLOWED_ORIGINS` **suma**, nunca reemplaza: una variable mal
  escrita no puede dejar a nadie sin imprimir.
- `Access-Control-Allow-Origin` hace **eco del origen concreto** (+ `Vary`), ya
  no `*`. `Allow-Private-Network` se conserva: sin él Chrome bloquea el salto
  de HTTPS a localhost y la impresión falla muda.

⚠️ **Válvula de escape**: `PRINT_AGENT_ALLOW_ANY_ORIGIN=1` vuelve al
comportamiento viejo. Es para desatascar el mostrador en el momento, no para
dejarla puesta — el arranque la grita en el log. Y si el agent rechaza algo
legítimo, **el log dice qué origen fue y qué poner** en el `.env`.

### Lo que se sube ya no se cree lo que dice llamarse
`detectImageMimeLoose` tenía un "último recurso": si los magic bytes no
matcheaban nada pero el navegador declaraba `image/*` y la extensión estaba en
la tabla, aceptaba el archivo. Los dos datos los escribe quien sube, así que
bastaba llamar `x.png` a un ejecutable para alojarlo en el bucket del negocio.
Se eliminó: **el tipo lo deciden siempre los magic bytes**. "Permisivo" es por
la LISTA de formatos (BMP, TIFF, HEIC, AVIF), no por el criterio — y esos cuatro
ya se detectaban por sus bytes más arriba, así que la rama no cubría ningún caso
legítimo. Los 6 sitios que la llaman perdieron dos parámetros.

### Dependencias: 25 → 1
`pnpm audit --prod` ya daba **cero** y sigue en cero; lo de arriba era todo de
desarrollo, y se arregló igual porque corre en la máquina donde están los `.env`
con las llaves de producción. Se fue la crítica (`vitest <3.2.6`, lectura de
archivos con `--ui`) y las 17 altas.

**Regla nueva para los overrides** (`package.json` → `pnpm.overrides`, que es la
fuente REAL — los de `pnpm-workspace.yaml` se ignoran): el rango va **por
major** y el reemplazo se **ancla con caret**. Un `">=1.1.18"` suelto deja que
la resolución salte de major y `minimatch@3` termina con `brace-expansion` 5.x,
que tiene otra API. Se probó y se revirtió.

Queda **1 aviso LOW a propósito**: esbuild, lectura de archivos del dev server
de vite **en Windows**, y aquí se trabaja en macOS. Forzarlo arrastraba **vite 8
(un major)** a la cadena de tests y dejaba el árbol con tres esbuild.

### No re-auditar: lo que se revisó y estaba bien
Cero secretos en los 345+ commits (ni un `.env` en todo el historial); las 12
`NEXT_PUBLIC_*` son URLs y el nombre del negocio; los 8 `$queryRaw` de
producción son plantillas etiquetadas; cero `dangerouslySetInnerHTML`/`eval`/
`innerHTML` y los tres renderizadores de HTML escapan interpolación por
interpolación; ningún token en `localStorage`; los 15 `@Public` son legítimos y
los 9 endpoints sin rol son lecturas de catálogo con `stripCostForRole`; el
pedido web **no acepta precios**; los esquemas de Zod descartan claves
desconocidas (sin asignación masiva); el open-redirect del login ya estaba
tapado; y los 5xx nunca devuelven la traza.


## 7.v49 Un error 500 ahora le avisa a alguien (2026-08-29)

> El filtro global lleva desde 2026-06-12 detectando cada 5xx inesperado y
> armando una alerta al dueño… que **nunca salió**: el envío pasa por
> `OwnerNotificationService` → `WHATSAPP_PROVIDER`, y sin Kapso ni OpenWA el
> adapter es el mock, que declara `delivers:false` y no manda nada (§7.v22).
> Como el dueño decidió no usar WhatsApp automático, la alerta no tenía a dónde
> ir. Resultado: **un bug que revienta un endpoint pero no tumba el proceso era
> invisible** — `healthz` en verde, UptimeRobot en verde, y el error muriendo en
> el log de Railway.
> Verificado: typecheck 13/13, lint 0, api unit 143 (+6), e2e alertas 3/3 +
> `whatsapp-manual` 10/10. Sin migración.

### La decisión: Issue de GitHub, no un servicio de observabilidad
Sentry gratis existía, pero pedía una cuenta externa y su SDK suma peso al
bundle del navegador — el mismo que en §7.v40 bajó de 522 a 325 KB. El backup
nocturno **ya avisa abriendo un Issue** y ese correo el dueño lo reconoce. Se
reusa ese camino: cero servicios, cero dependencias, cero bundle.

### Reglas
- **Solo los avisos TÉCNICOS cambian de canal.** `TECHNICAL_KINDS` =
  `server_error` + `multi_instance`. Las alertas de NEGOCIO (descuadre,
  cortesía, anulación, descuento manual) siguen su camino de siempre: a un
  repositorio no van, y a quien le importan es al dueño, no a quien programa.
- **Dedupe por firma**, que es la que el filtro ya normalizaba (`POST
  /sales/:id/confirm-payment :: <mensaje>`): el mismo error comenta el Issue
  abierto en vez de abrir otro. Sin eso un bug en un endpoint caliente inunda el
  repo y el aviso deja de significar algo. **Hay que cerrar el Issue al
  arreglarlo** o el próximo caso se cuelga del hilo viejo.
- **El dedupe NO puede depender de la lista de GitHub, y se probó contra la API
  real**: dos envíos en el mismo segundo abrieron DOS Issues — la lista tarda un
  par de segundos en reflejar uno recién creado. En prod el filtro espacia 10
  min la misma firma, pero su contador vive en memoria y un redeploy lo borra.
  El adapter recuerda 30 min lo que él mismo abrió (`recent`), así que la
  ventana queda cerrada sin pedirle nada más a la API.
- **Tampoco puede depender de la ETIQUETA**: GitHub la descarta en silencio si
  al token le falta permiso. Si no aparece nada entre los etiquetados, se
  repasan todos los Issues abiertos por título antes de crear uno nuevo; y si el
  Issue nace sin etiqueta, queda un warning con la causa.
- **El motivo real de GitHub viaja al log** (`Resource not accessible by
  personal access token`, `Not Found`): con solo el código HTTP, un token sin
  permiso y un repo mal escrito se ven igual.
- **El stack NO viaja al Issue** (un repositorio no es un log): va la ruta y el
  mensaje. Y las credenciales embebidas en URLs se tapan antes de publicar
  (`redactSecrets`) — un `P1001` de Prisma puede traer el DSN entero, y este es
  el único punto del camino donde un secreto sale del servidor.
- **Todo-o-nada en la config**, igual que `KAPSO_*`: con una sola de
  `ALERT_GITHUB_REPO`/`ALERT_GITHUB_TOKEN` el boot falla. Con ninguna arranca y
  lo grita en el log. Nunca se finge el envío (`NoopAlertAdapter` declara
  `delivers:false`).
- **`POST /healthz/alert-drill` (Dueño)**: dispara un aviso REAL y devuelve a
  dónde fue. Una alarma que nadie probó es una alarma que no se sabe si suena —
  es exactamente cómo el WhatsApp estuvo mudo meses. El simulacro semestral de
  `BIBLIA-OPERACION-INFRA.md` §5.2 ahora tiene un tercer paso.

### Dónde
`packages/domain/src/alerts/alert-channel.ts` (interfaz, exportada del barril
como **`export type`** — un `export *` metería un require en el bundle de las
cinco apps, §7.v40) · `apps/api/src/adapters/alerts/` (adapter de GitHub +
noop + módulo `@Global` con factory lazy) · el ruteo en
`OwnerNotificationService.reportTechnical`. El filtro global **no se tocó**:
sigue llamando `ownerNotifications.alert('server_error', …)`.

### La validación previa al despliegue encontró 4 fallas propias
Verificar en un navegador de verdad no era ceremonia: **ninguna de estas cuatro
salía en typecheck, lint ni en los 765 e2e**, y las cuatro habrían llegado a
producción.

1. **El permiso se daba por denegado sin preguntar.** `suscribirDispositivo`
   cortaba temprano con `if (Notification.permission === 'denied')`, razonando
   que un denegado previo no vuelve a preguntar. Es falso: hay navegadores donde
   `permission` arranca en `denied` y aun así `requestPermission()` CONCEDE. Con
   el atajo, esos dispositivos quedaban bloqueados para siempre sin haber
   preguntado una vez. Ahora se pregunta siempre y se decide por la respuesta.
2. **`navigator.serviceWorker.ready` colgaba la pantalla para siempre.** Ese
   `await` espera un worker que controle la PÁGINA ACTUAL, y el de avisos tiene
   su propio ámbito (`/sw-avisos/`), así que nunca la controla: la promesa
   quedaba pendiente y el interruptor girando sin explicación. Se reemplazó por
   esperar a que ESE registro quede activo, con tope.
3. **El error del navegador llegaba crudo y en inglés** ("Registration failed -
   permission denied"), contra la regla de copy de §3. Ahora
   `explicarFalloDeSuscripcion` traduce por `err.name` a algo accionable.
4. **`subscribe()` puede no resolver NUNCA** (red mala, firewall que bloquea
   FCM, incógnito). Tiene tope de 15 s: colgar el interruptor en silencio es el
   peor desenlace posible para algo cuyo único trabajo es avisar.

También quedó cerrado que la limpieza de service workers del modo dev
(`CajaServiceWorker`) desregistraba TODOS los registros, incluido el de avisos:
en desarrollo, entrar a `/caja` apagaba las notificaciones recién activadas.

### Cómo se verificó (y qué prueba cada cosa)
| Prueba | Qué demuestra |
|---|---|
| Vector del §5 del RFC 8291, byte a byte | El cifrado es correcto según el estándar, no según nosotros |
| Adapter contra un servicio de push falso local | Cabeceras, cuerpo y qué se hace con 410/404/500/red caída |
| `push-avisos.e2e-spec.ts` (13) | El contrato: roles, llave fuera de curva, https, altas y bajas |
| `push-entrega-real.e2e-spec.ts` (9) | El cableado de producción con llaves reales: del escaneo de stock bajo al aviso descifrado |
| `sw-avisos.test.ts` (6) | El service worker, que vive en `public/` y ningún bundler compila |
| `e2e/avisos.spec.ts` (4, Playwright) | La pantalla en un navegador: permiso, registro y fallo explicado en español |
| `scripts/verificar-avisos-real.mjs` | **La cadena entera contra Google**: suscripción real de FCM, aceptación del aviso cifrado y firmado, y la notificación mostrada |

⚠️ El último es **manual**: necesita un Chrome instalado, los dev servers arriba
y llaves cargadas. No corre en CI. Y tiene que usar un perfil PERSISTENTE: en
incógnito Chrome no soporta la API de Push y —según su propio aviso de consola—
"deliberadamente no hay forma de detectarlo".

### Un par de llaves mal copiado ya no puede llegar a producción
`assertVapidKeyPair` corre al ARRANCAR y deriva la pública desde la privada para
compararlas. Es el error más fácil de cometer (se generan dos pares, uno por
entorno, y se cruzan) y el más difícil de notar: todo arranca bien, el navegador
se suscribe bien, y el fallo aparece recién cuando el servicio de push responde
401 sin decir por qué. Además hay `pnpm -F @pos-tercos/api llaves:revisar`, que
revisa forma, pareja, firma verificable y contacto **sin imprimir las llaves**;
sirve contra Railway con `railway run`.

### Un descuadre de efectivo no avisaba (encontrado en producción, 2026-08-31)
La anulación llegó al iPhone; el cierre con descuadre, no. La causa no era el
canal nuevo sino un enganche viejo: `alertCashDiscrepancy` armaba el texto con
`buildDiscrepancyAlertLink`, que **devuelve null sin `OWNER_WHATSAPP_PHONE`**, y
el aviso colgaba de `if (alertLink)`. En producción esa variable NO está, así
que el descuadre de efectivo no salía por ningún canal — tampoco antes, por
WhatsApp. Los caminos **digital** y **combinado** (§7.v20) nunca lo tuvieron:
usan `buildOwnerAlert` directo. Era el más viejo de los tres el que arrastraba
la dependencia.

- El texto se separó en `buildDiscrepancyAlertMessage` (domain): existe siempre,
  y el link `wa.me` queda como extra opcional para abrir el chat desde `/audit`.
- **Un aviso sin ningún canal ahora deja registro.** Antes, sin push y sin
  teléfono, `alert()` salía con un `return false` mudo: ni una fila en la
  bitácora. Se podía revisar `/audit` y no encontrar nada de un descuadre que
  sí ocurrió — el mismo silencio que este trabajo vino a cerrar.
- **El `kind` del llamador pisaba el del aviso.** El `...metadata` iba al final,
  así que un descuadre quedaba en la bitácora como `kind: 'combined'` en vez de
  `'shift_discrepancy'`. Las señas del aviso van ahora DESPUÉS del spread y el
  subtipo pasó a `discrepancyKind`.
- Regresión en `shift-descuadre-sin-whatsapp.e2e-spec.ts`, **suite aparte**: la
  caja es única por día de negocio y no se puede abrir una segunda en la misma
  corrida. ⚠️ Y el `delete process.env.OWNER_WHATSAPP_PHONE` tiene que ir
  DESPUÉS de `bootstrapApp`: el `.env` se carga como efecto colateral de
  importar `@prisma/client` (§7.v35), así que borrarlo antes no sirve de nada.

✅ **Cerrado**: el resumen diario del dueño (`OwnerDigestService`) ya NO exige
`OWNER_WHATSAPP_PHONE` ni llama a `wa.sendText` directo — sale por
`ownerNotifications.alert('daily_digest', …)`, o sea notificación del navegador
primero y WhatsApp de respaldo. El texto son máximo 5 frases (lo fija el
prompt); si se pasara de los 500 caracteres de la notificación, se corta y el
completo se lee en la tarjeta del inicio, que es a donde lleva el toque.

### Dos sesiones a la vez: usa TU propia base de tests
Con otra sesión trabajando en el mismo repo, la suite e2e dio 37, 22, 44 y 50
suites en rojo en cuatro corridas seguidas — **suites distintas cada vez**, y
todas las firmas del tipo "el estado desapareció debajo" (500 al crear el
refresh token porque el usuario ya no existe, 409 de caja, 400 en cascada).
Ninguna era de lógica de negocio. La causa: las dos corridas comparten
`pos_tercos_test` y el `cleanDb` de una trunca los usuarios de la otra a mitad
de vuelo.

- **La pista que lo delata es la VARIABILIDAD**: un bug de código rompe siempre
  las mismas suites. Si cambian entre corridas, es contención — mirá
  `pgrep -f "jest.*jest-e2e"` ANTES de leer una línea de código.
- **La salida no es coordinar turnos, es no compartir la base**:
  `TEST_DATABASE_URL=postgres://…/pos_tercos_aislada_test pnpm -F @pos-tercos/api test:e2e`.
  Con base propia el resultado fue **65 suites / 780 verdes** mientras la otra
  corrida seguía andando.
- ⚠️ El nombre DEBE terminar en `_test`: `cleanDb` se niega a truncar cualquier
  otra cosa (ese TRUNCATE una vez borró usuarios y catálogo de dev). Llamarla
  `pos_tercos_test_aislada` hace fallar las 65 suites con un mensaje claro.
- Vale la pena correr con un vigía (`pgrep` cada 5 s) para saber si hubo
  compañía: sin ese dato, un resultado rojo admite dos lecturas.

### Lo que este canal NO cubre (y con qué se tapa)
| Falla | Quién avisa |
|---|---|
| API caído entero | UptimeRobot |
| 500 en un endpoint | **esto** |
| Backup que dejó de correr | healthchecks.io |
| Números que dejan de cuadrar | nightly de leyes matemáticas (datos sintéticos) |
| Error en el navegador del cliente o la cocina | **nadie** — deuda abierta |
| Frontends de Vercel caídos / certificado vencido | **nadie** — faltan monitores en UptimeRobot |

## 7.v50 Los errores del navegador dejan de ser invisibles (2026-08-29)

> Continuación de §7.v49. La caja ya reportaba sus errores al servidor
> (`logError` → `POST /client-logs`); la web del cliente, la cocina y el TV no
> reportaban nada. Un checkout que se rompía en el teléfono de alguien no dejaba
> rastro en ninguna parte: la persona se iba y nadie se enteraba nunca.
> Verificado: typecheck 13/13, lint 0, ui 144 (+6), api unit 146, e2e del canal
> 3/3 + `client-logs-publico` 8/8. Sin migración.

### El endpoint es público por necesidad, así que la defensa es la FORMA
`POST /client-logs/public` (`@Public()`, Throttle 20/60s). El cliente de la web
es anónimo: no hay sesión que exigir. Entonces lo que acota el abuso no es la
autenticación sino el contrato: **campos fijos** (`app` de un enum de tres,
`scope` ≤40, `message` ≤300, `path` opcional ≤120), **sin objeto libre**, **sin
persistir en la base** y **sin devolver cuerpo** (204). Lo peor que puede hacer
alguien que abuse es gastar líneas de log.
- Un campo de más se **descarta**, no rompe: un bundle viejo en caché no debe
  perder su reporte, y el campo nunca llega al log porque solo se escriben los
  conocidos.
- ⚠️ El navegador llega por el rewrite `/api` de Next, así que la IP que ve el
  API puede ser la de Vercel y no la de la persona: el tope funciona entonces
  como límite **global** de ingesta. Es aceptable — si se llena se pierden
  líneas de log, no se rompe nada — pero no confiar en él como anti-abuso por
  usuario.
- El endpoint con sesión (`POST /client-logs`, CashierAccess) queda igual: la
  caja sigue reportando con el correo de quien lo vivió, que vale más.

### El filtro del navegador es lo que hace utilizable el log
`instalarReporteDeErrores(app)` en `packages/ui/src/lib/client-error-reporter.ts`
engancha `error` y `unhandledrejection` desde el layout raíz de las tres apps
(cubre también la pantalla de login). `crearFiltroDeErrores` es puro y probado:
- **No repite el mismo mensaje** dentro de la ventana: un error dentro de un
  render se dispara cientos de veces por segundo y taparía todo lo demás.
- **Máximo 5 distintos por minuto.**
- **Descarta el ruido del navegador**: `ResizeObserver loop…` (aviso benigno de
  Chrome al redimensionar) y `Script error.` (lo que se ve cuando revienta un
  script de otro origen — una extensión; llega sin archivo ni línea, no se puede
  investigar y casi nunca es nuestro). El ruido **no gasta cupo**.
- `keepalive: true` en el fetch: el reporte tiene que sobrevivir a que la
  persona cierre la pestaña justo después del error, que es lo más probable.

### El aviso reabre el Issue si el error vuelve
Si un error se arregla, se cierra su Issue y **vuelve dentro de los 30 minutos**
(la ventana que el adapter recuerda), el aviso se iba como comentario a un Issue
cerrado: el correo llegaba, pero la lista de `alerta-produccion` abiertos —donde
`MONITOREO.md` manda a mirar— se veía vacía. Ahora al comentar se hace también
`PATCH {state:'open'}`, que es idempotente.

### ⚠️ El canal de avisos depende de una casilla de la cuenta de GitHub
Descubierto probando el simulacro en producción: el Issue lo abre un token que
actúa **como el usuario**, y GitHub **no notifica de la actividad propia**. Sin
*Settings → Notifications → Customize email updates → "Include your own
updates"*, el Issue se crea y **nadie se entera**. Los avisos de backup sí
llegaban porque los abre `github-actions[bot]`. Queda documentado en
`MONITOREO.md` §4: es una dependencia invisible que solo detecta el simulacro.

## 7.v51 Las alertas de negocio por fin le llegan a alguien: notificación del navegador (2026-08-30)

> El dueño preguntó si la app avisa cuando un insumo baja del mínimo. No avisaba
> —ni eso ni nada—: las 9 alertas de negocio se armaban y morían en el
> `MockWhatsAppAdapter`, y el stock bajo ni siquiera tenía alerta. Descartado
> Telegram por decisión del dueño, el canal elegido es **Web Push**: sin
> terceros, sin cuenta, sin instalar una app, y llega al celular y al computador
> aunque el admin esté cerrado.
> Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes (domain 505, api 181,
> admin 214), **e2e 63 suites / 765**, 8 builds.
> Migración: `20260830120000_push_subscriptions`.

### El cifrado va a mano, y está probado contra el estándar
`apps/api/src/adapters/push/web-push-crypto.ts` implementa RFC 8291 (`aes128gcm`
sobre RFC 8188) y la firma VAPID del RFC 8292 con lo que ya trae Node
(`hkdfSync`, ECDH P-256, AES-128-GCM, ECDSA). **No se usa la librería
`web-push`**: aportaría su árbol de subdependencias justo en el proceso que
tiene las llaves de producción (§7.v18 endureció exactamente eso), y esto no es
criptografía inventada sino un procedimiento fijo con vectores oficiales.

El test **reproduce byte a byte el vector del §5 del RFC**. ⚠️ La primera
versión de ese test afirmaba un cuerpo esperado escrito **de memoria** que ni
siquiera descifraba: se descargó el RFC y se copió el real. Un vector recordado
es peor que ninguno — parece verificación externa y no lo es.

También se valida el `p256dh` que manda el navegador (RFC 8291 §7: un punto
fuera de la curva puede filtrar la llave privada del otro lado). Se valida al
GUARDAR, no al enviar: una llave mal formada solo se descubriría con el primer
aviso, o sea cuando más importa que salga.

### Reglas duras
- **Todo-o-nada en la config**, como `ALERT_GITHUB_*` y `KAPSO_*`: con una o dos
  de `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` el API **no
  arranca**. Sin ninguna arranca mudo y lo grita en el log.
- **Nunca se finge el envío.** `NoopPushAdapter` declara `delivers: false` y la
  bitácora registra `delivered: false` con el motivo (§7.v22).
- **Push PRIMERO y WhatsApp de respaldo, no los dos**: si algún dispositivo
  recibió el aviso, no se manda además el WhatsApp — para el dueño es el mismo
  aviso dos veces. WhatsApp queda para el día que exista un proveedor real.
- **Un 404/410 borra la suscripción en el acto.** Es la única señal de que el
  navegador se desinstaló o revocó el permiso; sin eso las muertas se acumulan y
  cada aviso las reintenta para siempre. Un 500 o un timeout **no** borran nada.
- **El aviso aterriza donde se resuelve** (`PANTALLA_POR_TIPO`): un descuadre
  abre `/shifts`, el stock bajo abre `/purchase-suggestions`. Una notificación
  que abre el inicio deja a la persona buscando de qué le hablaban.
- **`tag` por tipo de alerta**: dos descuadres seguidos dejan UN aviso, no dos.
  Con `renotify` el reemplazo vuelve a sonar.
- **La suscripción es por DISPOSITIVO** (`endpoint` UNIQUE), no por persona: el
  celular y el computador se activan por separado. Re-suscribir el mismo
  navegador ACTUALIZA (rota sus llaves por su cuenta) y en un equipo compartido
  pasa a ser de quien se suscribió último.

### El service worker de la caja NO servía
`sw.js` se registra **solo dentro de `/caja` y solo en producción** — el dueño,
que nunca entra a la caja, jamás lo tendría, y sin registro no hay
notificaciones. Por eso hay un `sw-avisos.js` aparte, con ámbito `/sw-avisos/`
(una ruta que no existe) para que los dos convivan. No tiene un solo `fetch`, así
que también puede vivir en desarrollo, donde el otro se desregistra a propósito.
El ámbito no limita a quién le llega: el push se entrega a la registración que
creó la suscripción, no a la que controla la página abierta.

⚠️ Ese archivo vive en `public/`: **ningún bundler lo compila**. Un error de
tipeo ahí no rompe nada visible, simplemente el aviso nunca aparece. Por eso hay
un test que lo evalúa contra un `self` de mentira y dispara los eventos como el
navegador (`sw-avisos.test.ts`).

### El stock bajo: solo lo que ACABA de cruzar el mínimo
El escaneo corre cada hora y un insumo se queda bajo mínimo durante días.
Avisar de todo lo que sigue bajo lo volvería ruido horario y dejaría de leerse.
Se avisa **solo de las sugerencias creadas en esa corrida**, así que el
anti-spam sale gratis del dedupe que ya existía (una sugerencia abierta no se
vuelve a crear). Máximo 6 líneas, diciendo cuántas quedaron fuera.

### Superficie
- **Domain**: `alerts/push-notifier.ts` (puerto, exportado como `export type` —
  un `export *` metería un require en el bundle de las cinco apps, §7.v40) +
  `buildLowStockAlertMessage` y `splitOwnerAlert` en `whatsapp/owner-alerts.ts`.
  El segundo parte el texto de WhatsApp en título y cuerpo: se parsea en vez de
  cambiar los 14 llamadores porque `buildOwnerAlert` es la ÚNICA forma de armar
  una alerta (§7.v33), así que el formato está garantizado.
- **API**: `adapters/push/` (crypto + adapter + noop + módulo con factory lazy) ·
  `notifications/push-subscriptions.service.ts` + `push.controller.ts`
  (`GET /push/status`, `POST /push/{subscribe,unsubscribe,test}`, todos
  `@AdminAccess`) · `pnpm -F @pos-tercos/api llaves:vapid` genera el par.
- **Admin**: `/avisos` (sidebar → Operación, sin `onlyDueno`) con interruptor por
  dispositivo, lista de dispositivos y **botón de prueba** — el equivalente del
  simulacro de §7.v49: una alarma que nadie probó es una alarma que no se sabe si
  suena, que es como el WhatsApp estuvo mudo meses.

### Lo que este canal NO cubre
Los **avisos al cliente** (instrucciones de pago, pedido listo). El cliente no va
a activar notificaciones del admin: ahí sigue vigente el `wa.me` manual que manda
el cajero desde su propio WhatsApp (§7.v22). Y los **avisos técnicos** (errores
500) siguen yendo al Issue de GitHub (§7.v49): un stack trace no es para el dueño.

### Pendientes conocidos
- **En iPhone y iPad** los avisos solo funcionan con el admin **agregado a la
  pantalla de inicio** (limitación de Safari, no del código). La pantalla lo
  detecta y lo explica en vez de mostrar un interruptor que no haría nada.
- Falta el **historial de novedades** en el admin: hoy las alertas se ven en el
  momento y quedan en la bitácora como `OWNER_ALERT_SENT`, pero no hay una
  pantalla para repasarlas.
- La prueba de punta a punta con un servicio de push REAL (FCM, Mozilla) no está
  automatizada: el adapter se prueba contra un servicio falso local que descifra
  lo recibido. Lo que valida el camino real es el botón de prueba.


## 7.v52 Ajustes del ensayo en prod: la hora del local y el fin de la pantalla duplicada (2026-08-31)

> 12 novedades reportadas por el dueño probando en producción (datos
> desechables). Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes,
> e2e 64 suites / 774. Sin migración.

### La hora estaba 5 horas adelante en todo lo que arma el servidor
Una caja abierta a las 4:35 pm se leía **"9:35 pm"**. No era el dato: **ningún**
formateador fijaba zona horaria, así que la ponía el reloj del runtime — y el
admin arma varias páginas en el SERVIDOR, donde Vercel corre en UTC. El mismo
dato tampoco coincidía entre servidor y navegador, que es una discrepancia de
hidratación.

- **`BUSINESS_TIME_ZONE`** vive en `packages/types/src/business-time.ts` (la capa
  más baja: la importan `ui` y `domain`). Lo usan los 5 formatos de `formatDate`,
  el shim del admin y los ~25 sitios que formateaban a mano.
- Una **fecha-solo** (`YYYY-MM-DD`) ahora se ancla al **mediodía UTC**: cae en el
  mismo día calendario en cualquier zona entre UTC-11 y UTC+11. Anclarla a
  medianoche local del runtime y mostrarla en Bogotá corría el día hacia atrás.
- ⚠️ **`TZ` es un nombre de variable RESERVADO en Vercel**: no se puede cambiar
  el reloj del runtime desde la configuración. Lo que se decide con el
  calendario se resuelve en código con **`businessWallClock(at)`**, que convierte
  un instante a la hora de PARED del local. Dos lugares lo necesitaban de verdad:
  `promotionStatus` (una promo de viernes 5-11 pm se evaluaba contra la franja
  del sábado, así que el badge "Descontando ahora" mentía) y `todayKey` del
  horario de la web (después de las 7 pm mostraba el día siguiente).
- **Regla que queda:** para MOSTRAR una fecha va `timeZone: BUSINESS_TIME_ZONE`
  en el formateador (conserva el instante); para DECIDIR con el calendario va
  `businessWallClock` (cambia el instante a propósito). No se mezclan.
- ⚠️ **Cambiar `process.env.TZ` a mitad del proceso NO es una técnica de test
  válida** (Node ya tiene la zona cacheada; un caso así puede pasar sin probar
  nada). El caso del servidor corre en un proceso APARTE con `TZ=UTC`, con un
  caso gemelo que verifica que sin fijar la zona ese mismo proceso SÍ da la hora
  corrida.

### Compras: una sola pantalla
Se retira **Sugerencias inteligentes**. Había dos pantallas para decidir la
misma compra, y la lista de faltantes ya hacía todo lo que importa (nace llena
con lo que falta, la IA revisa si las cantidades alcanzan, saca el PDF general
o por proveedor).

- **El detector de stock bajo SIGUE VIVO**: el cron horario y su aviso al
  navegador (§7.v51) son lo que el dueño pidió conservar. Solo cambió a dónde
  aterriza el aviso (`/purchase-lists`). La tabla `purchase_suggestions` queda
  **dormida** (sin migración).
- **Se eliminó el pedido al proveedor por WhatsApp** (§7.v19) — decisión del
  dueño: *"como no usamos wpp, no definas esta funcionalidad"*. El PDF es la
  herramienta.
- `ShortageAlert` en la lista muestra qué está bajo el mínimo, con la falta en
  unidad de INVENTARIO y lo que hay que comprar en unidad de COMPRA.

### El punto de equilibrio se calcula con la carta, no con el mes
El dueño lo vio saltar de **$4,3M a $8,7M** entre dos miradas y lo llamó *"vender
humo"*. La fórmula estaba bien: con $92.000 vendidos, un flete de $34.000 se
lleva 37 puntos del margen de contribución. El problema es que un número que se
mueve así **no es una meta**.

- `computeCatalogMargin` (domain, puro, 12 tests): margen de cada producto por
  **precio contra receta**, ponderado por la mezcla vendida cuando la hay, y
  promedio simple de la carta cuando todavía no hay ventas.
- **Un producto sin costo conocido queda FUERA y se reporta.** Con costo 0
  parecería 100 % de margen y subiría el promedio de todos — el mismo error de
  "lo que no sé vale cero" que se cerró en §7.v32.
- El margen **realizado no se esconde**: va debajo, en "Cómo se calculó", y la
  diferencia entre los dos es el dato útil (es lo que se llevan la merma, las
  cortesías, los faltantes y los fletes).

### La cortesía imprime
No imprimía **nada**: la cocina no se enteraba de qué preparar y el cliente se
iba sin comprobante. `POST /cortesias/print` devuelve los dos papeles en ESC/POS.

- **No gasta número de recibo**: la numeración es contable y no puede tener
  regalos adentro. `ReceiptData.receiptNumber` y `ComandaData.receiptNumber`
  pasaron a `number | null`.
- El recibo **declara el valor regalado y cobra $0**. Esconderlo lo haría ver
  gratis, y no lo es: ese costo baja el resultado del mes.
- El grupo de líneas lo definen **los ids que la caja acaba de crear** (una fila
  por línea del carrito): no hizo falta una columna de lote.
- Un pedido de solo bebidas **no imprime comanda**: una comanda vacía hace que
  la cocina deje de creerle al papel. Y si la impresión falla, la cortesía queda
  registrada igual y la caja lo dice — el producto ya salió.

### Lo demás
- **`pluralizeUnit` ya no adivina.** La regla vieja le pegaba `-es` a cualquier
  consonante final y "gr" salía **"gres"** en la receta, la producción y el
  conteo. Ahora solo se pluraliza lo que se reconoce (`KNOWN_PLURALS`); una
  abreviatura se muestra **tal como la escribió el dueño**.
- **Ventas** (`/reports/sales`): la fila con domicilio muestra lo que queda en el
  negocio —así la columna suma exacto el pie y el "Ingresos" de arriba
  (§7.v24)— con el envío marcado aparte. Y hay lentes **Con descuento / Con
  domicilio** con contador; el pie habla de lo filtrado.
- **Biblia de cocina**: entra solo lo que tiene receta, combo o paso a paso. No
  se hardcodea "Bebidas" — el dueño renombra categorías, y si algún día le
  escribe pasos a una limonada vuelve sola.
- **Conteo físico**: la pantalla ahora dice que aprobar **registra una pérdida
  real del mes** (§7.v43), que rechazar no cambia nada, y qué revisar antes
  (unidad, factura sin cargar, producción sin registrar).
- **Reportes**: fuera *Operación* y *Reconciliación* (rutas y componentes; el
  backend y la tabla `payment_reconciliations` quedan intactos, sin migración
  destructiva en ensayo).
- **El logotipo de la web se veía AZUL**: su variante oscura es `#14181F` (el
  gris azulado heredado del admin) sobre un fondo `#141414`. La barra tiene dos
  estados y los dos son oscuros → siempre la blanca.
- `escpos-text.ts`: `truncate`/`wrap`/`twoCol` estaban copiados entre el recibo y
  la comanda (y `wrap` solo en una, así que el recibo no sabía partir un texto
  largo). `businessInfo()` reemplaza los cuatro `process.env` del mapper de
  ventas — dos copias terminan diciendo cosas distintas en dos papeles del mismo
  mostrador.

## 7.v53 Un permiso que solo sirve para subir (2026-08-31)

> Corrige un bug introducido por §7.v52 y encontrado probando en PRODUCCIÓN.
> Verificado: typecheck 13/13, lint 0, unit 12/12, **e2e 66 suites / 786**.
> Sin migración.

### El 413 se arregló mal
§7.v52 mandó las subidas grandes DIRECTO al API para saltarse el proxy de la
app (que corta el cuerpo cerca de 4,5 MB) usando el token del WebSocket. Ese
token lleva `scope: 'ws'` y `JwtAuthGuard` lo rechaza **a propósito** — el
comentario ya lo decía: *"si un XSS lo roba, no puede tocar la API"*.

Resultado: **401 a los 261 KB**, que el navegador muestra como
`ERR_HTTP2_PROTOCOL_ERROR` porque el servidor corta el cuerpo a medio subir.
O sea que el 413 se cambió por un error peor de leer y la música seguía sin
poder subirse. Se detectó subiendo un archivo de 6 MB **por la interfaz real
de producción**: contra la API con una sesión normal habría pasado.

### El alcance nuevo
`scope: 'upload'` (2 minutos, `GET /auth/upload-ticket`) abre **solo** las
rutas marcadas con `@AllowUploadTicket()`. Hoy: `POST /display/tracks`.

- **Regla dura:** un token de alcance acotado NUNCA vale como credencial
  general. `ws` no sirve para HTTP; `upload` no sirve fuera de su ruta. Los dos
  viven en el JS de la página, así que lo que hay que fijar no es que
  funcionen sino que **no sirvan para nada más** — y eso es lo que prueban los
  6 casos de `upload-ticket.e2e-spec.ts` (que no lea ventas, tesorería ni
  usuarios; que no abra caja; que el token del WS siga sin poder subir; y que
  la sesión normal suba igual).
- Para agregar otra subida grande basta el decorador; no hay que tocar el guard.

### El mensaje de acceso denegado le mentía a quien sí tiene acceso
Dos negaciones distintas caían en la MISMA pantalla y el texto solo acertaba
en una: el middleware bloquea a quien no entra al admin (un cocinero), pero
`requireRole` bloquea una SECCIÓN del dueño a alguien que ya entró. A una
ADMINISTRADORA le salía «solo los roles ADMIN_OPERATIVO y DUEÑO pueden
acceder» —siendo ella administradora— con un botón «Volver al login» que es un
callejón sin salida porque su sesión está bien.

`requireRole` redirige con `?motivo=seccion` y la pantalla dice lo que pasa.
De paso salen los nombres de enum, que van contra la regla de copy de §3.

### Un test que perdía una carrera (mismo día, después de desplegar)
El caso del descuadre falló 1 de 786 en CI y pasa siempre en local: el aviso al
dueño sale **fire-and-forget** (`void this.ownerNotifications.alert(...)`) para
que un fallo del canal nunca revierta el cierre, así que su fila de auditoría se
escribe DESPUÉS de que la petición respondió. El test la leía de inmediato.

`test/helpers/esperar-hasta.ts` reintenta hasta 2 s y devuelve `null` al
agotarse, para que falle la aserción del test y no un timeout mudo. **Úsalo en
cualquier caso que verifique algo disparado sin esperar** — un test inestable es
peor que uno rojo: enseña a re-lanzar el CI en vez de mirar el fallo.

⚠️ Ese commit se mergeó con su corrida EN VUELO y terminó en rojo. El orden
correcto es esperar el CI aunque el cambio parezca inocuo (era solo docs).

### El code del medio de pago se sigue colando
Ya van dos pantallas: el reporte de cierre decía "TRANSFER (12)" y la lista de
anular «Recibo #18 · 13:39 · **CASH**». El nombre vivo lo da
`paymentMethodLabel(code, catálogo)` y el catálogo viene del endpoint de
esperado o de `useEnabledPaymentMethods`. Al pintar un medio, NUNCA imprimir
`s.paymentMethod` directo.

### Aprendizaje de método
**Verificar por la interfaz real, no por la API.** Los dos bugs de esta tanda
—la subida y el mensaje— solo aparecen operando la app como la opera una
persona. El e2e y las llamadas con `curl` los dos daban verde.

⚠️ Y el operativo: dos sesiones trabajando la MISMA rama comparten la base de
datos de e2e, y ahí ninguna puede confiar en sus pruebas — mismo código, cuatro
corridas, cuatro números de fallos (428/108/271/459). Una rama por sesión.

## 7.v54 Lo que solo se ve abriendo la app (2026-08-31)

> Tanda de ensayo en producción. Seis arreglos, y **cuatro de los seis eran
> fallos mudos**: typecheck, lint, 1.900 tests unitarios, 789 e2e y el CI en
> verde, y aun así estaban rotos en la pantalla. Verificado en la interfaz real
> de prod (no por API): typecheck 13/13, lint 0, unit 12/12 paquetes,
> e2e 789, builds 8/8. Sin migración.

### El manual de operación viajaba al navegador del CLIENTE
`packages/guia` **nunca estuvo en los `@source` de Tailwind de ninguna app**.
Sus clases solo funcionaban cuando por casualidad coincidían con una que la app
ya usaba en otro lado. Se destapó con la burbuja de ayuda: `fixed` y `p-4` se
aplicaban, `bottom-0` no, y el botón quedaba **16 px por debajo del borde
inferior** — invisible para el compilador y para los tests.

> **Regla:** un paquete con componentes NO se estila solo por estar importado.
> Va en `@source` de cada app que lo monte. Hoy: `ui`, `brand`, `guia`.

⚠️ Y para comprobar si un despliegue entró, **no sirve buscar una clase en el
CSS del login**: Next parte el CSS por ruta. Se abre la app.

### El ticket de ANULACIÓN nunca se imprimió
Se dispara justo DESPUÉS de anular, así que la venta ya está en `VOID`, y el
gate de la comanda solo aceptaba estados vivos. El cajero veía "no se pudo
imprimir" cada vez mientras el resto de los recibos salía bien. Ahora
`CANCELLED_STATUSES` valen **solo con `cancel=true`**. 3 e2e; verificado que 2
fallan sin el arreglo.

### El recibo partía la dirección a mitad de palabra
`Cra. 31 #37 sur-26, Zona 9, Envi / gado, Antioquia`: se imprimía como UNA línea
de 47 caracteres y la partía la impresora, que corta donde llega al borde. Ahora
usa el `wrap` por palabras de `escpos-text`. El **nombre del negocio se parte a
16** (va a doble ancho, entra la mitad); cajero y cliente también se parten
("Cajero: Carolina Velez Quintero" son 31 y entraba raspando).

### El carrito ya NO agrupa productos iguales
Con dos sándwiches en una línea, pedir "otra nota" dejaba TRES: el botón
AGREGABA en vez de separar. Ahora **cada toque crea su propia línea**; la
cantidad solo sube con «+», que es una decisión explícita (esas unidades
comparten la nota a propósito). Para las ya juntas, el editor ofrece **"Separar
en N líneas"** — reparte sin cambiar cantidad ni total.

> ⚠️ **Antes de crear una promo 2x1 (BOGO)**: el motor la calcula POR LÍNEA
> (`Math.floor(cantidad / tamaño)`), así que tres toques sueltos NO la disparan
> y tres unidades en una línea sí. Hay que hacer que agrupe por producto en la
> caja **y** en el servidor, que recalcula el total. Está escrito en el store.

### Las notas se piden con palabras, no con íconos
Eran tres íconos sin nombre (duplicar, papelito, equis). Ahora la fila tiene un
botón **escrito** (`Editar` / `Nota`) que abre el editor, y la nota **se lee en
la fila** en vez de esconderse dentro de un campo.

### La barra de la caja no cabía en el monitor del local
A 1366 px la navegación pedía 663 y tenía 634: "Gestión" salía cortado en
"Gesti" con una barra de desplazamiento cruzando el encabezado. El bloque con
nombre + rol se lleva ~190 px → `UserMenu compact` lo repliega al avatar abajo
de 2xl (el nombre queda en su `title`). La tira usa `.sin-barra`.

### Un ítem de CSS grid trae `min-width: auto`
Por eso `/finanzas/estado` medía **502 px dentro de 390**: la columna no se
encoge, y los montos salían cortados por el borde derecho. `min-w-0` en las dos
columnas → 390/390 exactos. En las filas, la etiqueta se parte y el monto nunca
(`shrink-0 whitespace-nowrap`).

### El mes del reporte va en hora LOCAL
`payroll-weekly` pedía /finanzas con `getUTCMonth()`. Esa diferencia solo existe
**el último día del mes después de las 19:00** en Bogotá: el test pide el mes
siguiente y no encuentra el pago que acaba de hacer. Pasa 364 días y revienta
uno — el 2026-08-31 dejó el CI rojo. Helper `mesLocalQuery` junto a `hoyLocal`.
Era el último caso del repo.

### Vercel: el cupo del plan Hobby frenó dos veces los despliegues
Cada push construye **las cuatro apps** aunque el cambio toque una sola, así que
un PR gasta hasta 12 builds. Con Hobby eso agota el cupo diario y los
despliegues de `main` y `prod` fallan con "Deployment rate limited — retry in
24 hours" mientras el CI sigue verde. **El dueño pasó a Pro (2026-08-31.)**
Queda como mejora pendiente el "Ignored Build Step" por proyecto.

⚠️ `main` y `prod` en el MISMO commit generan **dos** despliegues por app; el
dominio no cambia hasta que termina el segundo.

## 7.v55 Auditoría en producción: nombres repetidos y el descuento que dependía del reparto (2026-08-31)

> Auditoría completa del sistema real (no de QA): 520 comprobaciones contra
> `api.tercos.co` con operaciones de verdad —compras, ventas, promociones,
> descuentos, cuentas divididas, anulaciones, reembolsos, cortesías, mermas,
> producción, conteos, cierre— más la interfaz en un navegador y la batería local
> entera. **El motor financiero no falló en ningún cálculo**: cada peso del P&G se
> movió lo que debía y la conservación cerró (100 compradas − 55 consumidas = 45,
> valorizadas a su costo real). Lo que salió fueron tres fallas de producto.
> Verificado: typecheck 13/13, lint 0, domain 578, admin 274, api unit +8,
> e2e +12. Migración: `20260901000000_nombre_unico_por_activo`.

### El catálogo aceptaba dos cosas activas con el mismo nombre
No había restricción de unicidad en productos, insumos ni subproductos. Probado
en producción: el mismo nombre dos veces, 201 y 201. En la caja quedaban **dos
fichas idénticas** —una vendible y otra "AGOTADO"— y nada las distinguía: el
cajero toca la equivocada y descuenta el stock del gemelo. Además parte un
producto en dos filas del top (ninguna dice la verdad) y desvía el emparejamiento
de facturas, que es por parecido de nombre.

- **Índice único PARCIAL sobre `lower(btrim(name))` donde `is_active`.** Parcial
  para que desactivar libere el nombre (si no, renombrar un producto viejo para
  reusar el nombre bueno sería imposible); sobre la expresión porque "Gaseosa",
  "gaseosa" y "Gaseosa " son el mismo nombre para quien lo lee. Es un índice de
  expresión + parcial: **Prisma no lo puede declarar**, va en SQL como los CHECK
  del repo y no aparece en `schema.prisma`.
- La migración **desempata primero lo que ya esté repetido** (` (duplicado 2)`,
  visible a propósito) o fallaría en cualquier base con duplicados.
- `common/nombre-unico.ts` es la capa amable: chequea antes para dar un mensaje
  que se entienda, y traduce el choque del índice cuando dos peticiones ganan la
  carrera. **Reactivar también compite por el nombre** — uno dormido no estorba,
  pero al volver a la vida choca con el que ocupó su lugar.
- ⚠️ Para un índice de EXPRESIÓN, Prisma **no** devuelve el nombre del índice sino
  la expresión: `target: ["lower(btrim(name))"]`. Reconocerlo por el nombre del
  índice no funciona — se verificó contra Postgres y el mapeo estaba mudo, o sea
  que la carrera habría salido como 500 (y un 500 abre Issue de alerta).
- Los nombres se recortan (`.trim()`) en los cuatro schemas de Zod: sin eso
  "Gaseosa " pasaba como un nombre distinto y la unicidad no significaba nada.

### El descuento manual de monto fijo era por LÍNEA
§7.v54 arregló que el monto fijo de una **promoción** es por unidad. El descuento
manual de la **caja** se quedó atrás: cobrado por el servidor de producción,
"$500 sobre tres bebidas" daba **$14.500 junto y $13.500 separado**. Es el mismo
"la misma compra a dos precios" que ya se había cerrado, por el otro camino.

- `manualDiscountAmount(base, spec, units = 1)`: el monto FIJO se multiplica por
  las unidades de la LÍNEA, con el mismo tope de siempre (nunca más que la base).
  El PORCENTAJE no se toca — ya escala con la base.
- **El descuento sobre el TOTAL sigue siendo uno solo** (`units = 1`): es una
  cosa sola del pedido, y es la herramienta para "$X de todo el pedido".
- El diálogo de la caja **ahora lo dice**: "El monto en $ se descuenta por cada
  unidad: $500 sobre 3 bebidas son $1.500". Antes ofrecía un botón `$` sin
  explicar nada, mientras el formulario de promociones ya decía "POR CADA UNIDAD"
  — quien leyó lo primero esperaba lo mismo de lo segundo.
- La propiedad quedó fijada donde vive la de las promociones
  (`reparto-invariante.test.ts`): el descuento manual da lo MISMO que la promoción
  de monto fijo equivalente.
- ⚠️ `packages/domain` compila a `dist`: cambiar la función y no reconstruir deja
  al API cobrando con la regla vieja. Las primeras 5 pruebas fallaron por eso.

### Lo que se decidió NO arreglar
**Un admin operativo que no abrió la caja no puede cerrarla.** `CLOSE_ANY_ROLES`
lo autoriza a cerrar cualquier caja pero `OVERSIGHT_ROLES` (solo `DUENO`) le niega
`expected-cash` y `cash-movements`: la pantalla de cierre le muestra
`listCashMovements failed: 403` —texto crudo, en inglés— y el badge dice "En caja:
$100.000" cuando el servidor tiene $710.000. **Decisión del dueño: no importa,
hay un solo cajero** y siempre abre su propia caja. ⚠️ Si algún día entra un
segundo operativo, esto vuelve el primer día de relevo.

### Verificado y sin novedad (para no re-auditarlo)
Aritmética de las 24 ventas existentes; las identidades entre resumen de ventas,
P&G, byMethod y byType; el domicilio fuera de todo ingreso y de todo arqueo;
existencias = suma de movimientos (99); lotes = cantidad valorizada = existencias,
item por item; faltante y merma diciendo lo mismo en "Uso y mermas" y en el
estado; compras (periodos, proveedores, flete); tesorería (saldo = inicial +
cobrado − pagado + traspasos + ajustes); arqueo (esperado = apertura + ventas en
efectivo + entradas − salidas); FIFO tomando el lote viejo; la anulación de
factura llevándose SU lote y no el más viejo; el token firmado del pedido web;
la cocina sin ver costos; y las 6 validaciones que deben rechazar, todas con
mensajes en lenguaje de persona.

⚠️ **La caché de 60 s del motor de costos es más visible de lo que suena**: un
producto recién comprado **no aparece** en la valuación ni en los lotes durante
ese minuto —sale vacío, no desactualizado— y equivocó dos mediciones de la propia
auditoría. Las existencias (`/inventory/stock`) sí son inmediatas siempre.

## 7.v56 Tres cosas que solo se ven usando la app: contraste, un modal sin salida y filas que se estiraban (2026-09-01)

> Novedades del ensayo en producción, las tres **visuales**: no se tocó el API,
> ni el esquema, ni una regla de negocio. Verificado: typecheck 13/13, lint 0,
> unit 12/12 paquetes (admin 284, ui 150), Playwright del modal 2/2, más el
> navegador real sobre el modal de la web y las tres pestañas de cocina.
> Sin migración.

### La tinta oscura se usaba como color de LETRA
El tema es oscuro permanente, así que la escala `ink` de 500 para arriba es
**tinta** (fondos, bordes). Pintar texto con ella sobre una tarjeta da
**1,1–2,7:1** de contraste, donde WCAG pide 4,5: la columna *Motivo* del hub de
cocina (`text-ink-600`, **1,6:1**) se leía como un renglón en blanco, y era
justo el campo que explica por qué se tiró la comida.

- **Regla dura: para texto tenue va `text-muted-foreground`** (#94a0b0,
  5,4–6,7:1 según la superficie). Es el mismo tono del encabezado de la columna,
  o sea que el dato quedó tan legible como su rótulo.
- Se corrigieron los **20 sitios** donde la tinta pintaba letras: motivo y nota
  de cocina, notas y autor de movimientos, quién subió una factura, tareas
  cumplidas del checklist, los botones +/− del carrito, el icono de las tarjetas
  del inicio, el sello neutro y los badges `outline`.
- **La excepción legítima NO se tocó**: tinta oscura sobre **chip claro**
  (`bg-ink-100 text-ink-700`) invierte la relación y sobra contraste (7,7–10:1).
- `contraste-de-tinta.test.ts` (packages/ui, junto a los tokens) recorre las
  fuentes de las **5 apps** y falla si alguien vuelve a pintar letras con tinta
  de 500 para arriba sin un fondo claro **en el mismo literal**. Chequea el
  literal completo y no la línea, para que un `className` multilínea no dé un
  falso positivo. Exceptúa `styleguide/page.tsx`, cuyo trabajo es exhibir la
  paleta pintando color sobre color. Y fija el otro lado de la regla: que
  `muted-foreground` siga cumpliendo AA sobre `background`, `card` y `muted` —
  si alguien oscurece ESE token, el reemplazo dejaría de servir.

### El modal de producto de la web no cabía en la pantalla
El diálogo no tenía **tope de altura**, así que el `overflow-y-auto` interno
nunca entraba en juego y quien scrolleaba era el **telón**. Consecuencia: la
cabecera —con la ✕, que en teléfono es la ÚNICA salida— y el pie —con "Agregar
al carrito"— se iban de la vista. El cliente veía un modal gigante que no podía
cerrar ni usar.

- El diálogo se topa a la ventana (`max-h-dvh` / `sm:max-h-[calc(100dvh-4rem)]`),
  el contenido scrollea adentro (**`min-h-0` es lo que lo habilita** en un hijo
  flex) y el pie deja de ser `sm:static`.
- La foto se acota a **34dvh**: a 4:3 sobre el ancho de un teléfono ocupaba tres
  cuartos de la pantalla ella sola.
- La ✕ sube a **44px**, el piso táctil del proyecto (§7.v18/§7.v37).
- ⚠️ `web-picker.spec.ts` usa **`toBeInViewport()`, no `toBeVisible()`**: con el
  bug puesto el botón EXISTÍA —800px más abajo— así que `toBeVisible()` pasaba
  en verde. Verificado fallando: en escritorio bajo daba `viewport ratio 0`.

### Las tablas del hub de cocina resumen y abren el detalle
`Consumió` apilaba un renglón por insumo: una tanda de diez estiraba la fila y
hundía las demás columnas.

| Tabla | Antes | Ahora |
|---|---|---|
| Producción | N renglones dentro de la celda | `Pan +3 más` → detalle con todos |
| Merma | motivo largo desbordando | una línea → detalle con el motivo entero |
| Checklist | las tareas de cada día desplegadas | una línea por rutina → detalle tarea por tarea |

- **El nombre de la fila es el botón** (`RowNameButton`), para no sumarle una
  columna "Ver" a tablas que ya venían anchas — y es la celda que identifica el
  renglón, donde la mano va sola. Nombre accesible propio ("Ver detalle de la
  merma de Pan"), así que la fila se abre también por teclado.
- Sigue el patrón que ya existía en el repo (§7.v32, `CortesiaDetailModal`):
  `Dialog` de `packages/ui` + `'use client'` + `useState`. Las tres tablas se
  ven igual porque responden la misma pregunta.
- **Resumir no puede perder el dato**: `kitchen-detail.test.tsx` comprueba, para
  los tres casos, que lo que sale de la tabla aparece ENTERO en el detalle.
- **Incidencias quedó fuera a propósito**: sus tarjetas ya son compactas y
  llevan un botón "Resolver" adentro; envolver la fila pelearía con esa acción.


## 7.v57 El catálogo se busca, y la tabla dice qué frena la venta (2026-09-01)

> Dos pedidos del dueño operando el admin en producción: ver de un vistazo si un
> insumo o subproducto frena la venta, y poder buscar en las tres listas del
> catálogo sin recorrer la tabla entera. Solo UI: no se tocó el API, ni el
> esquema, ni una regla de negocio. Verificado: typecheck 13/13, lint 0,
> unit admin 302 (+18), build del admin OK, más el navegador real a 1440 y a
> 390 px. Sin migración.

### La columna "Frena venta"
`blocksAvailability` existía desde que se separaron los CONSUMIBLES (servilletas,
sal: se descuentan y se costean igual, pero no bloquean la venta ni aparecen en
Deudas), y solo se veía **abriendo la ficha** de cada insumo. Ahora está en la
tabla de insumos y en la de subproductos, antes de "Estado": **Sí** en tono tenue
—es lo normal— y **No** como chip, porque la excepción es la que hay que poder
cazar de un vistazo. El detalle completo va en el `title` de cada celda.

### El buscador de las tres listas
- **Un solo criterio para todo el admin.** La normalización y la coincidencia se
  mudaron a `apps/admin/src/lib/buscar.ts` y de ahí las lee **también** el
  catálogo de la caja (`features/catalog/lib/product-search.ts`, que antes tenía
  su propia copia): sin tildes, sin mayúsculas, todos los términos deben
  aparecer ("coca 400" no trae toda la gaseosa) y sin separadores ("cocacola"
  encuentra "Coca-Cola"). Productos busca además por **categoría** — la carta se
  piensa así.
- **Se filtra en el navegador** (la lista completa ya llegó del servidor):
  teclear no espera una request. Por eso cada lista es un envoltorio cliente
  (`IngredientsList` / `SubproductsList` / `ProductsList`) y la tabla sigue
  siendo el componente de presentación de siempre — así `ProductsTable` (292
  líneas, congelada en el baseline de `max-lines`) no creció.
- **Conserva el orden** que traía la lista. Reordenar mientras se escribe hace
  saltar de lugar la fila que se está mirando.
- **El vacío de una búsqueda NO es el vacío de una lista sin datos.** Sin
  coincidencias la tabla habría dicho "Aún no tienes insumos cargados" —con 80
  insumos cargados— y ofrecido "Crear primer insumo". Ahora sale un vacío propio
  que nombra lo tecleado. Hay regresión y se verificó que falla sin el arreglo.
- El contador ("6 de 8 insumos") es parte del arreglo: filtrar sin decir cuántos
  quedaron se lee como que la lista se vació.

⚠️ El objetivo táctil del campo medía **36 px**: `h-11` estira el marco del
`SearchInput`, pero el toque aterriza en el `<input>`, que queda centrado
adentro con su altura natural. Se corrige con `[&_input]:h-full` — vale para
cualquier otro consumidor de ese componente.


## 7.v58 La biblia muestra la foto, y se busca en existencias y movimientos (2026-09-01)

> Tres pedidos del ensayo; dos entraron acá y los dos son de render (sin API,
> sin esquema, sin migración). Verificado: typecheck 13/13, lint 0, unit admin
> 307 (+5), y el navegador real — admin a 1440 px y cocina a 390 px, con una
> foto de verdad descargada (320×200, no un `<img>` roto).

### La foto ya viajaba y nadie la pintaba
`RecipeBookEntry.imageUrl` sale del backend desde que existe la biblia, pero ni
la lista ni el detalle de `apps/cocina` la renderizaban: el cocinero leía "qué
lleva" sin poder ver **cómo se ve armado**. Ahora va la miniatura en la fila y
la foto grande arriba del detalle. Es la MISMA foto de la carta —no un campo
nuevo—, así que quien ya subió imágenes de producto no tiene que hacer nada.

⚠️ Lo que NO cubre, y sería campo nuevo (migración): una foto de la
**preparación** distinta de la del producto, una foto **por paso**, y la foto de
un **subproducto** (`imageUrl` es siempre `null` para ellos en el DTO). El
**texto** sí está resuelto desde antes: `preparationSteps` (el "Paso a paso" que
el admin edita en la ficha del producto y del subproducto).

### Buscador en Existencias y en Movimientos
Mismo criterio que §7.v57 (`lib/buscar`) y el mismo envoltorio cliente. Dos
cosas propias de estas pantallas:

- **Movimientos busca en el ítem, la nota y la persona** — es como se busca un
  movimiento ("la merma de pan", "lo que ajustó Rony"). Y **busca solo dentro
  de lo cargado**: la página trae las últimas 200 del filtro elegido, así que el
  contador dice "7 de 19 movimientos cargados". Creer que recorrió toda la
  historia y no encontrar nada es peor que no buscar.
- **`MovementsTable` recibe `reversalSource`**: el cómputo de "cuánto se
  devolvió ya de cada merma" tiene que mirar la lista COMPLETA. Con las filas
  filtradas, una merma cuya reversa quedó fuera del filtro volvía a ofrecer
  "Anular" — y anular dos veces devuelve el stock dos veces sobre una tabla
  insert-only. Hay regresión y se verificó que falla sin el arreglo.

### Pendiente que NO se puede hacer sin tocar la base
Elegir **qué insumos ve la cocina**: hoy `/kitchen/stock` devuelve todos los
insumos, todos los subproductos y toda la reventa activa, y la biblia lista como
componente cualquier cosa que esté en la receta —incluidos los que están ahí
solo para costear (recipientes, empaques)—. No hay ningún campo que distinga
"esto es de cocina" de "esto es de costeo": haría falta uno nuevo
(`show_in_kitchen`, aditivo con default `true`, que no toca ningún dato ya
cargado). Queda a decisión del dueño.


## 7.v59 Lo que existe solo para costear deja de aparecer en la cocina (2026-09-01)

> Pedido del dueño: hay insumos en el catálogo —empaques, recipientes, bolsas—
> que están ahí para que el costo salga bien, y el cocinero los veía como si
> tuviera que prepararlos o contarlos. Y una foto de la PREPARACIÓN, distinta de
> la de la carta. Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes
> (cocina 46 · admin 307), **e2e 71 suites / 813** sobre una base creada desde
> cero (la migración corrió limpia de arranque), más el navegador real de punta
> a punta. Migración: `20260902020000_cocina_visibilidad_y_foto_preparacion`.

### "Se ve en la cocina" (`show_in_kitchen`)
Casilla por **insumo** y por **subproducto**, en su ficha del admin, marcada por
defecto. Desmarcarla lo saca de la app de cocina y de nada más:

| Dónde | Marcado | Desmarcado |
|---|---|---|
| Biblia (ficha y lista de "Lleva") | aparece | **no aparece** |
| Inventario de cocina (stock, merma, conteo) | aparece | **no aparece** |
| Existencias y movimientos del admin | aparece | aparece |
| Receta, costo del producto, FIFO, P&G | cuenta | **cuenta igual** |
| Descuento de stock al vender | descuenta | **descuenta igual** |

La regla dura, y hay un e2e que la fija: **esconderlo de la cocina no puede
cambiar un peso del costeo ni una unidad del inventario.** Es visibilidad, no
contabilidad — a diferencia de `blocksAvailability`, que sí cambia si la venta
se frena. Son dos ejes distintos y a propósito: un recipiente puede frenar la
venta (si no hay con qué despachar) y aun así no interesarle al cocinero.

⚠️ **Producción NO se filtra**: `/subproducts/production-status` sigue listando
todo. Un subproducto oculto de la biblia se debe poder seguir produciendo — si
no, ocultarlo lo volvería imposible de reponer.

### Foto de la preparación
Campo nuevo `prep_image_url` en **productos y subproductos**. La biblia la
prefiere y cae a la foto de la carta cuando no hay una propia
(`fotoDeReceta`, pura, 3 tests) — así quien ya tenía fotos de producto las
sigue viendo sin cargar nada. Los subproductos, que nunca tuvieron imagen,
ahora pueden tener la suya.

- Reusa el endpoint de subida que ya existía (`POST /products/upload-image`,
  Dueño-only): el bucket no distingue para qué es la foto y un segundo endpoint
  solo habría duplicado el manejo de errores.
- `ProductFormImageField` pasó a ser **`components/ImageUploadField`** (label y
  aviso parametrizables) y su fetch a `lib/subir-imagen.ts` — lo usan el form de
  productos y el de subproductos, que son features distintos.

### Lo que la migración hace (y lo que no)
Tres columnas nuevas: `ingredients.show_in_kitchen` y
`subproducts.show_in_kitchen` (NOT NULL DEFAULT true) y `prep_image_url` en
`products` y `subproducts` (nullable). **Es puramente aditiva**: no reescribe ni
una fila, y los defaults dejan el comportamiento exactamente como estaba hasta
que alguien desmarque una casilla o suba una foto.


## 7.v60 La foto pesada ya no tumba la factura, y el costo unitario se calcula solo (2026-09-01)

> El dueño reportó un `413 · FUNCTION_PAYLOAD_TOO_LARGE` al crear una factura, y
> pidió no tener que dividir a mano el total entre los kilos. Verificado:
> typecheck 13/13, lint 0, unit 12/12 paquetes (admin 322, ui 154), más el
> navegador real con una foto de 13,8 MB y los cinco casos de la aritmética.
> Sin migración.

### El 413: se comprimía UNA de las nueve subidas
La foto de la factura se achica desde que se implementó (`comprimirImagen`,
1600 px), pero **el comprobante de pago no** — y una factura que "nace pagada"
lleva los dos. Una captura o foto del pago de 5-8 MB no pasa el proxy de la app,
que corta cerca de 4,5 MB, y el navegador mostraba `Request Entity Too Large`:
inglés, sin decir qué hacer, contra §3.

- **`lib/subir-archivo.ts` es el único camino**: `prepararFoto` achica y, si aun
  así no cabe, lanza un mensaje que dice cuánto pesa, cuánto cabe y qué hacer
  (el caso real es el HEIC del iPhone, que algunos navegadores no decodifican y
  `comprimirImagen` devuelve tal cual). `verificarTamano` cubre lo que no es
  foto (el CSV del banco).
- Comprimen ahora: comprobante al crear la factura, al marcarla pagada, de un
  compromiso, de la nómina, de un costo fijo, imagen de producto/subproducto y
  las dos de las diapositivas del TV.
- **`mensajeDeError` traduce el 413** venga como venga (`Request Entity Too
  Large`, `FUNCTION_PAYLOAD_TOO_LARGE`, `Request failed (413)`): es un error que
  la persona SÍ puede resolver desde la pantalla.
- **Un test recorre las fuentes del admin y falla si aparece un `.append` de
  archivo que se salte el helper.** No es ceremonia: al escribirlo encontró dos
  caminos que la revisión a mano no vio — la foto de la factura comprimía pero
  **sin la guarda de tamaño**, y `uploadProductImage` había quedado huérfana
  (sin comprimir) al mover el campo de imagen a `components/`.

### Costo unitario ↔ total: escribiendo dos, el tercero sale solo
El proveedor cobra por kilo, el bulto trae 5,2 kg y el papel dice el total:
hacer esa división en cada renglón es donde se cuela el error de dedo, y ese
número termina en el costo de la receta.

`derivarLinea` (puro, 10 tests) resuelve las dos direcciones. La regla de qué se
recalcula al cambiar la cantidad **no se adivina**: se recuerda el último
importe que la persona escribió. Si tecleó el total, corregir la cantidad ajusta
el unitario y **el total del papel no se toca**; si tecleó el unitario, ajusta el
total. Una fila que llega de la IA arranca con el total mandando — es lo que se
pagó y es lo que usa el costeo (`invoices.service.ts` ya usa `lineTotal`, NO
`quantity × unitPrice`, porque una línea puede traer descuento).

- El campo derivado se rotula **"calculado"** junto a su etiqueta.
- El unitario admite **2 decimales** (3 unidades por $50.000 son $16.666,67);
  eso desactiva sus separadores de miles, que `NumberInput` solo hace en
  enteros. El total sí los conserva — es el número con el que se cuadra la
  factura.


## 7.v61 La preparación se muestra con VARIAS fotos, una por variante (2026-09-02)

> Pedido del dueño sobre §7.v59: un plato se arma distinto según la variante y
> con una sola foto no hay cómo mostrarlo. Verificado: typecheck 13/13, lint 0,
> unit 12/12 paquetes, **e2e 71 suites / 815** sobre una base creada desde cero,
> más el navegador con tres fotos reales.
> Migración: `20260902150000_fotos_de_preparacion_multiples`.

### El rótulo es la mitad de la función
`prep_image_url` (texto) pasa a **`prep_images`** (JSONB) con `[{url, label}]` en
productos y subproductos. El rótulo no es decoración: dos fotos del mismo plato
sin nombre no le dicen al cocinero cuál es cuál, que es justo lo que se quería
resolver. Vacío se guarda como `null` — `''` y `null` para "sin nombre" son dos
representaciones de lo mismo y se separan con el tiempo.

- Tope de **8 fotos** por ficha (`MAX_PREP_IMAGES`): más no se navegan en una
  pantalla de cocina.
- El admin sube **varias de una vez** (el input es `multiple`) y rotula cada una.
- Sigue el respaldo de §7.v59: sin fotos propias, la biblia usa la de la carta.

### Con varias, la ficha no puede volverse un muro de fotos
Apiladas empujaban "Lleva" y "Preparación" ~700 px fuera de la pantalla — y esa
es la información por la que el cocinero abrió la ficha. Con **una** foto va
grande, como antes; con **dos o más** van en una tira que se desliza
(`snap-x`, cada una al 78 % del ancho para que la siguiente asome). De paso
quedan lado a lado, que es como se comparan dos variantes. Verificado en 390 px:
la receta queda visible sin scrollear.

### La migración conserva lo ya cargado
Aditiva primero, destructiva después y **en ese orden**: crea `prep_images`,
copia dentro cada `prep_image_url` que existiera (como lista de uno) y recién
entonces borra la columna vieja. Ninguna foto se pierde.

⚠️ Al ser un `DROP COLUMN`, un rollback del código al commit anterior **no**
funcionaría solo: el API viejo pediría `prep_image_url`. Se aceptó porque la
columna tenía un día de vida (§7.v59, del 2026-09-01) y el negocio está en
ensayo; con datos reales, esto va en dos despliegues.

## 7.v62 Un pago admite VARIOS comprobantes (2026-09-02)

> Pedido del dueño: poder asociar más de una imagen a **cualquier** pago —una
> transferencia partida en dos, el soporte del banco aparte de la foto del
> recibo, la consignación y el extracto—. Hasta hoy cabía una sola y la segunda
> se perdía. Condición dura del pedido: **no comprometer lo que ya funciona en
> producción**. Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes
> (api 194), **e2e 74 suites / 868** sobre una base creada desde cero, builds
> 8/8, y **5 pruebas de navegador** contra la interfaz real.
> Migración: `20260902190000_comprobantes_multiples`.

### La forma de guardarlo es lo que lo hace seguro
La **columna vieja no se toca**: sigue guardando la PRIMERA imagen. Las demás
van a una columna nueva de extras (`TEXT[] NOT NULL DEFAULT '{}'`), y la lista
completa es `[primaria, ...extras]`. Así, todo lo que ya leía la columna vieja
—`hasProof`, el endpoint del comprobante, tesorería, el estado financiero, los
reportes— sigue viendo exactamente lo mismo sin enterarse del cambio.

La migración es **puramente aditiva**: `ADD COLUMN` con default no volátil es
O(1) desde Postgres 11 (no reescribe una sola fila) y deja `{}` en todo lo ya
cargado. Verificado sobre una tabla CON datos, no solo sobre una vacía.

| Pago | Tabla | ¿El comprobante es obligatorio? |
|---|---|---|
| Factura de proveedor | `invoices.payment_proof_extra_keys` | **Sí** (pagada ⇒ al menos uno) |
| Costo fijo | `fixed_cost_payments.proof_extra_keys` | **Sí** (la columna es NOT NULL) |
| Compromiso / gasto | `payable_commitments.proof_extra_keys` | No |
| Abono de nómina | `payroll_week_payments.proof_extra_keys` | No |

### Reglas duras
- **Si hay alguna imagen, la columna vieja NUNCA queda vacía.** Quitar la
  primera **promueve** a la siguiente; si no, `hasProof` diría "sin
  comprobante" con imágenes cargadas.
- **Un pago que exige comprobante no se puede quedar en cero**: el botón de
  quitar desaparece con uno solo y el server lo rechaza igual (400, no 500).
  Donde es opcional (compromisos, nómina) sí se puede vaciar.
- **El tope (8) se valida ANTES de subir a storage** — dejar allí lo que
  después no cabe llena el bucket con basura.
- **Agregar un comprobante no mueve plata ni estado**: no cambia `paidAt`, ni
  el reparto por bolsillo, ni el `paymentStatus`. Es solo soporte.
- **Desmarcar un pago borra TODAS las imágenes**, no solo la primera.
- **El índice 0 conserva la ruta de siempre** (`/payment-proof`, no
  `/payment-proof/0`): la API (Railway) y el admin (Vercel) se despliegan por
  separado, y una imagen que ya existía no puede dejar de verse en ese rato.
  Por lo mismo `proofsCount` viaja **opcional** en los DTO y cae a
  `hasProof ? 1 : 0` (`comprobantesDe` en `packages/types`).

### Dónde
- **API**: `common/proof-images.ts` (puro, 14 tests) es la única fuente del
  reparto primaria/extras; lo usan los 4 dominios. Endpoints nuevos por
  dominio: `GET .../proof/:index`, `POST .../proofs`, `DELETE .../proofs/:index`.
  Los diálogos de "marcar pagado" ahora aceptan varias imágenes de una vez.
- **Admin**: `components/PaymentProofsGallery` (miniaturas + ampliar + agregar +
  quitar) dentro de `PaymentProofsDialog`, y `components/ProofFilesField` para
  elegir varias al pagar. Cada feature pone un envoltorio de 20 líneas con SUS
  llamadas a la API — la pantalla es la misma porque la pregunta es la misma.
- Las listas de pagos muestran el conteo ("2 comprobantes") en vez de un sí/no.

### La factura que NACE pagada también admite varias
El bloque `payment` del confirm acepta `proofStorageKeys[]` (la clave suelta
`proofStorageKey` se sigue aceptando: la API y el admin se despliegan por
separado). Y **se relajó el XOR**: la foto de la factura y las capturas del
pago ahora se pueden **combinar** — la regla es "al menos una fuente", no
"exactamente una". Era excluyente solo porque cabía una imagen, y "la foto del
papel + la captura de la transferencia" es un par corriente. El confirm copia
cada fuente a `invoice-payments/{id}` (la foto original nunca se aliasa) y
reparte el resultado entre la columna vieja y la de extras.

### La prueba que importa: que se VEAN
`apps/admin/e2e/comprobantes-multiples.spec.ts` (5 casos, navegador real) mide
`naturalWidth` de cada miniatura, no `toBeVisible()`: la galería pide las
imágenes por índice y una ruta mal armada devuelve un `<img>` roto que
`toBeVisible()` da por bueno (§7.v56). Cubre factura, costo fijo, compromiso y
abono de nómina, incluyendo agregar y quitar sin cerrar el diálogo.

Corre en CI (job `browser-e2e`), igual que el resto de `apps/admin/e2e`. Y en
CI lo acompaña `apps/api/test/comprobantes-multiples.e2e-spec.ts` (15 casos):
los guardas, los roles y —sobre todo— que la columna vieja siga comportándose
igual.

⚠️ **`POST /auth/login` admite 10 por minuto y por IP** (anti fuerza bruta), y
todo el job `browser-e2e` comparte esa cuota. Un spec con login por caso agota
el cupo él solo y tumba con 429 **a las suites que corren después** — pasó al
escribir este, que se llevó por delante `web-order` y `web-picker`. La sesión y
las cookies se sacan UNA vez en `beforeAll` y cada caso abre su pestaña con
`browser.newContext({ storageState })`.

---

## 7.v63 El "no frena la venta" no llegaba a las recetas de TAMAÑO (2026-09-02)

> El dueño reportó que en producción no podía vender el Burro de pollo: el
> selector mostraba el tamaño deshabilitado con el motivo **"Sin Marinado"**,
> con el subproducto Marinado marcado `blocksAvailability: false` en su ficha.
> Verificado contra la base real: typecheck 13/13, lint 0, api unit 199 (+5),
> e2e 65 suites / 780. Sin migración.

### Un flag con un solo lugar de resolución, y un camino que lo esquivaba
`blocksAvailability` efectivo (`arista ?? ficha del insumo/subproducto ?? true`)
se resuelve en **`groupEdgesByParent`**. La receta de un TAMAÑO no pasa por ahí:
la disponibilidad la carga aparte (`parentSizeId != null`) y la inyecta cruda en
el grafo con `withVariantEdges`. Como `variantEdgesAsProductChildren` dejaba la
línea heredada en `undefined`, y el dominio lee `undefined` como **bloquea**
(«solo un `false` explícito libera»), un consumible frenaba la venta del tamaño
aunque su ficha dijera lo contrario. La pantalla del editor de recetas decía
"Hereda (no frena)" y el sistema hacía lo opuesto.

**El cobro NO tenía el bug**: `loadGraphForProduct` sí pasa las aristas del
tamaño por `groupEdgesByParent`. O sea que la caja deshabilitaba lo que el
backend habría dejado cobrar — la divergencia UI/servidor que `tolerableKeys`
existe para evitar.

### La regla que queda
- **Aristas que se inyectan crudas en un grafo llevan el flag YA resuelto.**
  `variantEdgesAsProductChildren` exige ahora los defaults como parámetro
  **sin valor por omisión** (`Map | null`): los tres llamadores que sí pasan por
  `groupEdgesByParent` pasan `null` explícito. Olvidarlo es un error de
  compilación, no un bug mudo — así se coló este.
- **El grafo y los defaults salen de la MISMA lectura** (`loadGraphWithBlocks`):
  pedirlos por separado leería dos veces las mismas dos tablas en cada consulta
  de disponibilidad del cajero, que no tiene caché.
- El cambio es **monótono**: `raw ?? default ?? undefined` solo puede convertir
  un "bloquea" en "no bloquea", nunca al revés. Ninguna venta que hoy pasa puede
  empezar a frenarse.

### Medido sobre los datos reales de producción
Corriendo `evaluateAvailability` con el snapshot de prod, antes y después:
**8 cambios, los 8 desbloqueos, los 8 por "Sin Marinado"**; cero productos que
pasen a agotado. Las 59 aristas de variante del catálogo estaban en "Hereda"
—o sea, las 59 bloqueaban—; tras el arreglo siguen frenando las que deben:
Pechuga de pollo cruda, Tender crudo, Carne hamburguesa, Queso cheddar tajado y
Coleslaw. En prod, 46 de 51 insumos y 10 de 13 subproductos están marcados "no
frena": la carta entera dependía de que este flag se respetara.

### Deuda encontrada al auditar (NO se tocó)
`applyConsumptionForSale` (ledger offline del admin) descuenta por
`line.productId` e **ignora `line.sizeId`**, y el grafo del snapshot no trae las
aristas del tamaño colgadas del producto. Durante un corte de red, la caja no ve
caer los insumos exclusivos de un tamaño y puede seguir ofreciendo uno cuyo
insumo bloqueante ya se agotó. Al sincronizar, el servidor descuenta bien (el
payload lleva `sizeId`): lo que queda mal es la disponibilidad mostrada offline,
no el inventario.

## 7.v64 La producción mal registrada por fin se puede anular (2026-09-06)

> Era la ÚLTIMA operación de inventario sin camino de vuelta. La merma se anula
> desde §7.v18 y la factura desde §7.v47; una tanda mal registrada solo se podía
> corregir con ajustes manuales tecleados a mano — con las cantidades de la
> receta (yield + merma, gramajes con decimales) calculadas de cabeza, y el
> costo perdido, porque el insumo volvía como **lote nuevo sin costo** en vez de
> al lote del que salió. Verificado: prueba de oro de 300 historias sin un
> decimal de cambio, 11 leyes × 20.000 historias con tandas anuladas, motor
> 14/14, e2e 16/16, navegador 1/1, typecheck 13/13, lint 0, unit 12/12 paquetes.
> Sin migración.

### Cómo funciona
`POST /subproducts/production/:runId/void` (**`@AdminAccess`** — el cocinero
registra, no revierte) + `GET .../void-preview`. Escribe un compensatorio por
cada línea de la tanda **con la FECHA del original**, igual que la anulación de
factura: en el replay llega pegada a su producción, así que los insumos vuelven
a **SU** lote con su costo y todo lo posterior se recalcula como si la tanda
nunca hubiera existido.

- **Ventana de 3 días**, la misma que la factura y por la misma razón: nace con
  fecha vieja y reescribe la historia posterior. Pasado el plazo, ajuste manual.
- **Sin PIN**, como la anulación de merma (la operación análoga). Motivo
  obligatorio, audit `SUBPRODUCT_PRODUCTION_VOIDED`, y el motivo también en las
  notas de cada movimiento.
- **Anulación TOTAL, una sola vez**: nada de parciales. Si se registraron 100 en
  vez de 10, se anula y se vuelve a registrar. Claim condicionado dentro de la
  tx `Serializable` (el e2e de 6 peticiones simultáneas **falla sin él**).
- **Borra los cortes del motor posteriores** a esa fecha, como el void de
  factura: un corte calculado sin la reversa daría un error permanente y mudo.

### El caso incómodo: el subproducto ya se vendió
Esas ventas pasan a **faltante estimado con su deuda** y el subproducto queda en
**NEGATIVO** (visible en Deudas de inventario). Es a propósito: se vendió algo
que ahora decimos que no se produjo, y la contradicción tiene que verse. La
próxima tanda real salda la deuda sin contar el insumo dos veces. La vista
previa lo avisa en rojo ANTES de decidir — eso es lo que la caja va a frenar el
mismo día.

### Motor de costos
`production_reversal` (`sourceId` = id de la TANDA, no de un movimiento: una
tanda se deshace entera y sus líneas se agrupan por ahí):
- El `-subproducto` quita **EXACTAMENTE el lote de esa tanda**
  (`quitarLoteDeCompra`), no el más viejo de la cola. Con FIFO normal se comería
  un lote anterior y el inventario quedaría valuado con lotes que ya no existen.
- El `+insumo` lo devuelve por sus **draws** (que la tanda ahora registra, con
  el mismo pre-scan acotado de ventas y mermas) y **cancela la deuda** si la
  tanda produjo sin stock — o una compra futura saldaría una producción que ya
  no existe.
- ⚠️ **La anulación va en la FASE DE CONSUMOS** (`phaseOf` → 2). Si el
  `+insumo` cayera en la de entradas, volvería a la cola ANTES de que la tanda
  lo consumiera, la producción se comería lo devuelto y el costo se perdería:
  **11 de los 14 casos del motor fallan sin esa línea**.

### Lo que NO queda a medias
- La tanda anulada **sigue en el hub** (`/cocina` → Producción) con su marca, su
  motivo y la cantidad tachada; el detalle ya no ofrece volver a anularla.
- El **reporte de uso NETEA** la anulación contra lo producido (`productionIn` /
  `productionOut`), como ya hacía `waste_reversal`. Verificado en dev: las
  tandas anuladas desaparecen de la fila y solo queda la viva.
- El **resumen de actividad del día** ya no la cuenta como trabajo hecho.
- ⚠️ La caché del ledger es de 60 s: tras anular, el P&G refleja el cambio
  cuando vence (misma staleness deliberada de §7.v18 y §7.v47).

### Deuda conocida
- La app de **cocina no muestra historial de tandas**, así que el cocinero no se
  entera de que se anuló la suya. Fuera de alcance (anulan admin y dueño).
- En `/inventory/movements` la reversa se ve como "Producción" con el signo
  invertido. El tipo `PRODUCTION` es deliberado —así el reporte de uso la
  netea— y la nota del movimiento lo explica.

## 7.v65 Auditoría del propio cambio: 4 huecos que ningún test veía (2026-09-06)

> Pasada adversarial sobre §7.v64 antes de llevarlo a producción. **Ninguno de
> los cuatro daba error ni salía en los 907 e2e**: salieron de escribir casos
> límite y de MEDIR la pantalla. Verificado: prueba de oro sin cambios, 11 leyes
> × 20.000 historias, e2e 907/907, simulación 168/168, navegador 2/2.

1. **Asimetría en el motor.** Estaba cubierto el caso defensivo del subproducto
   y NO el del insumo: una anulación sin su tanda perdía unidades (la base decía
   136 y el replay 100) y rompía la ley de conservación. Es inalcanzable por la
   API —la anulación se escribe siempre junto a su tanda— pero esa ley no admite
   excepciones: si el replay reporta menos stock del que hay, el dueño ve un
   inventario que no existe. Cerrado en los TRES caminos (lote no encontrado,
   residuo tras deshacer saldos, devolución sin draws).
2. **Reintentar `produce` tras anular revivía la tanda.** Un cliente que perdió
   la respuesta y reintenta con la misma clave recibía "produjiste 10" sobre una
   tanda ya deshecha. Ahora es 409 pidiendo que la registre de nuevo.
3. **El reporte de uso tenía el string duplicado** en vez de importar
   `PRODUCTION_REVERSAL_SOURCE_TYPE`. Cambiarlo en un lado dejaba de netear en
   silencio.
4. **El botón que decide la anulación medía 39,9 px en teléfono**, bajo el piso
   de 44 (§7.v18).

### Dos piedras nuevas que valen para todo el repo
- ⚠️ **`h-11` NO da 44 px en el admin**: su `rem` base no es 16 y mide **43,2**.
  El piso táctil va en píxeles explícitos (`min-h-[44px]`), no en la escala de
  Tailwind. Medido, no supuesto.
- ⚠️ **En un test de navegador, medir con `offsetHeight` y no `boundingBox`**
  cuando el elemento vive en un diálogo: la animación de escala hace que el rect
  de Playwright se mida a mitad de la transición y devuelva 43,6 sobre un
  control que en el layout mide 44.
- ⚠️ Un comentario JSX dentro de un prop (`footer={ {/* … */} <div/> }`) son DOS
  hijos y rompe la compilación. El typecheck y los tests unitarios siguieron en
  verde; solo se vio abriendo la página.

## 7.v66 El resumen del día se manda a medianoche (2026-09-06)

> Decisión del dueño. El digest salía a las **21:30**, o sea a mitad de la noche
> de venta: le faltaban las últimas horas del día y, como la ventana es el día
> calendario, contaba además lo vendido entre las 00:00 y las 4 am —que
> operativamente es la caja de ANOCHE—. El resumen mezclaba la cola de una
> noche con la mitad de la siguiente. Verificado: api unit +5, typecheck 13/13,
> lint 0. Sin migración.

### La regla
- **Cron `0 0 * * *`**, y el resumen es del día calendario que **acaba de
  terminar**. Se manda **aunque la caja siga abierta** (acá se vende de
  madrugada): la atribución contable de las ventas es por día calendario
  (§7.v14), así que "el día" del resumen es el mismo que el del P&G y el del
  reporte de ventas. Lo que entre de madrugada cuenta para el día siguiente y
  sale en el resumen de mañana.
- **El trigger manual sigue resumiendo el día EN CURSO**: quien toca
  `POST /reports/admin/send-daily-digest` a media tarde quiere ver cómo va hoy.
- El cron de margen de contribución negativo se queda en **21:45**: es un aviso
  del MES y a esa hora el dueño está despierto para hacer algo con él.

### El detalle que rompe esto en silencio
A las 00:00 `new Date()` ya es el día siguiente y está **vacío**. Sin mirar
hacia atrás, el resumen diría "no se vendió nada" todas las noches sin que nada
falle: ni excepción, ni log, solo un texto en blanco. `diaQueTermino` deriva el
día de la **medianoche de hoy menos 1 ms**, no restando N horas fijas — así
sigue dando el día correcto aunque el cron arranque tarde (proceso ocupado,
reinicio), que con un margen fijo se pasaba de largo. 5 tests, incluidos los
cruces de mes y de año.

⚠️ **Lo que NO cambia**: la diferencia de caja del resumen busca un turno
**cerrado dentro de ese día calendario**. Si la caja se cierra a la 1 o 2 am,
ese cierre cae en el día siguiente y el resumen dice "sin cierre" — igual que
antes a las 21:30. Cerrarlo obligaría a mover esa consulta al día de negocio, y
entonces el resumen mezclaría dos ejes temporales distintos en el mismo texto.

⚠️ **`TZ` es solo una advertencia del arranque**, no bloquea el boot
(`assert-env.ts`). Sin `TZ=America/Bogota` en Railway, este cron dispara a las
**7 pm de Bogotá** y la ventana del día tampoco es la del local.

---

## 7.v67 El combo SÍ descuenta: la pantalla de receta era la que mentía (2026-09-09)

> El dueño creó un combo en prod (2 Double smash + 2 bebidas), abrió su receta,
> la vio vacía y temió que la venta no descontara los insumos. **El descuento
> estaba bien**: verificado contra los datos reales de prod. Lo que estaba mal
> era la pantalla — y además dejaba caer en una trampa.
> Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes (admin 354, +6),
> **e2e 77 suites / 908** (+1 caso), 3 casos de navegador nuevos, más la
> simulación de una venta del combo en QA. Sin migración.

### Un combo no lleva receta propia (y nunca la llevó)
`computeConsumptionSpecs` recorre `comboComponents`, no las líneas de receta del
combo: cada componente descuenta lo suyo — el preparado su receta, la bebida su
propio stock. El costeo hace lo mismo (`computeComboCost`). O sea que la receta
vacía de un combo es lo correcto, y ya estaba cubierto por el e2e *"combo
descuenta los componentes"*.

### Los dos defectos reales
1. **La pantalla afirmaba lo contrario.** Para un combo el backend devuelve el
   costo en `components[]` y deja `totals` vacío; `RecipeExpandedCostView` lee
   solo `totals`, así que caía en *"La receta está vacía — sin insumos para
   descontar al vender 1 unidad"*. Falso, y justo en la pantalla donde alguien
   va a comprobar si su combo va a descontar.
2. **Dejaba guardar una receta fantasma.** El editor estaba activo: las líneas
   se guardaban, se veían y **no las consumía ni las costeaba nadie**. Lo mismo
   por el lado de la reventa directa, que también ignora su receta.

### Lo que queda
- `setRecipe` **rechaza** líneas en un combo o en una reventa directa, diciendo
  por qué. **Vaciarla siempre se permite**: es el camino para limpiar una vieja.
  Sale por el único endpoint que escribe recetas de producto (`PUT
  /products/:id/recipe`, Dueño); el formulario de producto no lo toca, así que
  crear y editar combos no cambia. `setSizeRecipe` no necesita el guard: un
  combo no puede tener variantes (el `kind` del formulario es excluyente) y sin
  tamaños `assertSizeBelongsToProduct` ya devuelve 404.
- `ComboRecipeView` reemplaza al editor: qué descuenta cada componente, si es
  preparado o bebida, enlace a la receta que sí se edita, y costo con margen.
  La **reventa directa** muestra su propio aviso (`SinRecetaNotice`): el guard
  la rechaza igual, así que ofrecerle el editor era una acción condenada a
  fallar. Se detectó verificando prod después de desplegar — el guard entró
  antes que la pantalla, y las 12 bebidas quedaron un rato con ese callejón.
- **Un costo de $0 se declara faltante, no exacto.** En comida el cero siempre
  es dato ausente; darlo por bueno pintaba *"100% de margen"* en verde (misma
  regla que `computeCatalogMargin`, §7.v52).
- **Un combo sin componentes avisa fuerte**: ese es el único caso en que de
  verdad no se descuenta nada, y no se confunde con "falta cargar un costo".

### La piedra que costó media hora (otra vez §7.v38)
El guard no disparaba contra el dev server y el `dist` tenía la definición del
método **sin su llamada**. No era el código: había **15 `nest start --watch`
vivos** —hasta de 8 días— peleando por el mismo `apps/api/dist`, y el que tenía
el 3001 era un huérfano (`PPID 1`) corriendo `dist/main` sin watcher que lo
reconstruyera. Con un solo watcher y el `dist` borrado, el guard responde bien.
⚠️ Si el API de dev "responde cosas viejas", contar los watchers ANTES de dudar
del código: `ps -eo pid,etime,command | grep "[n]est.js start --watch"`.

---

## 7.v68 Un producto se puede vender solo ciertos días: ventanas de horario (2026-09-11)

> Pedido del dueño: el Combo Double Smash es en realidad **una promo de
> miércoles** y no debe poderse vender el resto de la semana. Decisiones suyas:
> días completos, **varias franjas**, y validar **al agregar** el producto al
> pedido (no al cobrar).
> Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes (domain 640, admin
> 359), **e2e 78 suites / 919** (dos corridas completas seguidas), 2 casos de
> navegador, más la validación en QA con ventas reales un día permitido y un día
> no permitido. Migración: `20260911120000_product_availability_windows`.

### Por qué NO se hizo con promociones
Una promoción **descuenta, no esconde**: con "solo miércoles" el combo seguiría
vendible los otros días a su precio. Y el descuento de un combo no vive en una
promo, vive en `comboPrice` — sueltos son $66.000 y el combo $60.000, o sea que
**el combo ya ES la promo**. Modelarlo como promo sobre ítems sueltos habría
borrado el combo del menú como algo que el cliente puede pedir.

### La forma
- Tabla `product_availability_windows` (`daysOfWeekMask` + `timeStart`/`timeEnd`
  **nulables**). **Sin filas = se vende siempre**, que es como está todo el
  catálogo: la migración es puramente aditiva y nada cambia hasta que alguien
  cree una franja. Basta que UNA franja calce.
- `timeStart`/`timeEnd` en null significan **todo el día**, y no `00:00:00`–
  `23:59:59`: la ventana es `[inicio, fin)`, así que con 23:59:59 quedaría **un
  segundo al día** en que el producto no se vende — la misma trampa que §7.v46
  documentó para las promociones.
- **Reusa el motor de ventanas de las promociones** (`matchesDayOfWeek`,
  `withinTimeWindow`, con su cruce de medianoche): es la misma pregunta y dos
  implementaciones de la misma regla se separan siempre (§7.v31).
- `productScheduleState` es puro y dice además **cuándo vuelve** a venderse.
- Un solo enchufe en `evaluateAvailability` llega a las **tres** superficies
  (catálogo de la caja, menú de la web y caché sin conexión), porque las tres
  llaman a esa misma función. El horario del producto **viaja en el snapshot
  offline**, así que sin red la caja también lo respeta.

### Reglas duras
- **El horario es su propio motivo, nunca "Agotado".** El producto no se acabó:
  hoy no se vende. Reusar ese cartel mentiría sobre la causa y mandaría a
  alguien a buscar inventario que no falta (mismo criterio que §7.v26 con el
  local cerrado).
- **`forceAvailable` NO se salta el calendario.** Existe para vender cuando
  falta cargar inventario, que no tiene nada que ver con qué día es hoy. La
  salida para vender un día que no toca es **quitar la franja** (dos clics).
  El cliente espeja esta regla: si la caja lo ofreciera, el cobro lo rechazaría
  con el cliente enfrente (§7.v63).
- **Se valida al AGREGAR, no al cobrar.** `computeLine` —el único punto por el
  que pasan crear y editar ítems— rechaza fuera de horario; `confirmPayment` no
  recalcula líneas, así que **una cuenta abierta del miércoles se cobra el
  jueves** sin problema. Hay un e2e que lo fija.
- **`AvailabilityInput.at` es OBLIGATORIO.** Un default silencioso se
  equivocaría en el runtime de Vercel, que corre en UTC (§7.v52); los dos
  llamadores pasan `businessWallClock()`, que es idempotente en Bogotá. Al
  hacerlo obligatorio el compilador encontró el caller que se me había pasado.
- **`publicReason`**: el motivo de stock es información del negocio y el
  endpoint público lo borra; el del horario es lo contrario —"Solo miércoles" es
  justo lo que el cliente necesita— así que el dominio ahora declara cuál se
  puede publicar. Sin eso la web mostraba "Agotado" y el arreglo quedaba a
  medias.

### Dos cosas que encontró la verificación y no el compilador
- **El endpoint público cachea 15 s** y el "86"/"forzado" lo invalidan; mi
  cambio de horario no. El dueño prendía "solo miércoles" y la web lo seguía
  ofreciendo un rato. `setAvailabilityWindows` ahora invalida igual que los otros.
- **`cleanDb` tiene lista EXPLÍCITA de tablas.** Al no estar la nueva, el
  `TRUNCATE products` de cualquier otra suite fallaba por la FK y tumbaba
  suites sin relación. Ya había pasado en §7.v11 — al agregar una tabla, se
  agrega ahí.

### Deuda conocida
- `syncOffline` no pasa por `computeLine`, así que una venta hecha sin red con
  un snapshot viejo podría sincronizar fuera de horario. Es deliberado en la
  línea de "gana lo cobrado offline" (§7.v9): rechazarla dejaría al cajero con
  una venta ya cobrada que el sistema no acepta.
- Una sola franja no expresa horarios DISTINTOS por día en la misma fila; se
  resuelve con varias franjas, que es justo lo que el modelo permite.

---


## 7.v68 El estado financiero muestra lo que se pagó, no lo que se configuró (2026-09-11)

> Fase 1 del `PLAN-ESTADO-FINANCIERO-2026-09.md` (plan de 5 fases nacido de
> una auditoría completa del módulo sobre los datos reales de prod). El dueño
> pidió trabajar "muy estricto y cuidadoso": cada fase va sola, con su prueba
> de que no cambió nada fuera de su alcance. Verificado: typecheck 13/13 sin
> caché, lint 0, domain 629, admin 350 (+2), api unit 204, e2e de la fase
> 4 suites / 47 (+3). Sin migración, sin tocar el motor de costos.

### Qué estaba mal
`getEffectiveForWindow` devolvía siempre `fixed_costs.amount`, el monto de la
ficha. El recibo real de la luz **nunca llegaba al estado**, y como el monto no
tiene historial, corregirlo en la ficha **reescribía todos los meses
anteriores**. La guía (`flows/costo-fijo.ts`) decía tres veces lo contrario:
"solo entra lo pagado". En prod, "Servicios" está en $900.000 redondo.

### La regla
- **Cada línea de costo fijo muestra el monto PAGADO del período si ya hay
  pago registrado; si no, el configurado, marcado `isEstimated`.** Anual: el
  pago de enero ÷ 12. Puntual: el pago de su propio mes.
- **La clave del período es `(year, month1)` del estado**, la MISMA que usan
  `markPaid` y el panel de pendientes. No se deriva de `paidAt`: la fecha en
  que salió la plata no dice a qué mes corresponde el gasto. Un puntual busca
  su pago bajo el mes de su fecha, porque con corte del mes de negocio ≠ 1
  puede caer en una ventana rotulada con otro mes.
- **Un mes ya pagado queda fijo aunque la ficha cambie después**: el historial
  de montos sale de los pagos, no hace falta versionar la ficha.
- La nómina auto nunca es estimada (sale de los días trabajados).
- El rótulo "estimado" va en la tarjeta del P&G y en el prompt del análisis
  IA, con el mismo criterio que el COGS estimado: un estimado presentado como
  exacto es el mismo error que el $0.

### Dónde
`FixedCostsService.getEffectiveForWindow(windowStart, windowEnd, period)` +
`loadPaidAmounts` + `paymentPeriodFor` (espeja `enumeratePeriodsForCost`);
`FixedCostLine.isEstimated` (types); `PnlCard` (rótulo + nota al pie);
`FinancialAnalysisInput.fixedCosts[].isEstimated` (prompt). Guía: el flujo del
costo fijo corregido y la fila "Faltantes" que faltaba en la tabla del estado.

### El análisis de IA lee lo mismo que la pantalla (pedido del dueño)
`FinancialAnalysisInput` es un **espejo de `MonthlyFinancialStatement`**: ventas
a precio de lista y descuentos (solo si los hubo), ingresos netos sin domicilio,
COGS con su marca de estimado/parcial, fijos con `isEstimated`, las 7 pérdidas
con su marca, neto, margen de contribución, **los dos equilibrios** (el de la
CARTA, que es el que ve el dueño, y el realizado), domicilios cobrados como
plata de terceros, y cuántas ventas hubo. Antes el modelo veía `ingresos − COGS
− fijos` y opinaba sobre el equilibrio realizado mientras la pantalla mostraba
el de la carta: dos lecturas del mismo mes. El prompt de sistema explica cada
línea y **decide el tono con la cobertura del equilibrio de la carta**. Regla:
si la pantalla gana una línea, el prompt la gana en el mismo cambio.

### Lo que encontró la auditoría remota (y quedó corregido)
`scripts/auditoria-estado-financiero.mjs` arma por HTTP, contra un API
desplegado (QA o prod), un panorama completo del mes —catálogo, compra con
flete, ventas con descuento, anulación con PIN, cortesía, merma, faltante de
conteo, costos fijos en los cuatro sabores, compromisos— y verifica **70
comprobaciones** por DELTA contra una contabilidad sombra, más el análisis de
IA real. Dos cosas salieron de correrlo:
- **El análisis de IA respondía 500 cuando el modelo no devolvía JSON puro**
  (texto alrededor, o truncado: con el espejo del estado, 600 tokens de salida
  se quedaban cortos). Un 500 además abre un Issue de alerta por algo que no es
  un error del sistema. Ahora `extractJsonObject` (domain, puro, 5 tests) saca
  el objeto tolerando cercas y prosa, hay **un reintento**, el tope subió a
  1.200 tokens, y el fallo definitivo es un **502** con mensaje para la persona.
- **El motor de costos cachea 60 s**: una auditoría que lee el estado justo
  después de vender ve el COGS viejo. El script espera a que la caché venza
  (`estadoCuando`); no es un bug, es la staleness deliberada de §7.v18.
  ⚠️ Un conteo hecho por el DUEÑO se aplica en el acto; solo el del cocinero
  queda pendiente de aprobación.

### Lo que sigue (mismo plan)
Fase 2: nada entra al inventario a $0 (sobrantes de conteo y ajustes manuales
sin precio se valoran al último costo conocido, marcados estimado; un
subproducto entra por Producir). Fase 3: frecuencia `VARIABLE` (publicidad,
aseo: varios pagos por mes, sin "pendiente"). Fase 4: insumos de operación
(el aceite se gasta cuando el cocinero registra el cambio del bidón, no por
porción ni como merma).


## 7.v69 El equilibrio cubre todo lo que hay que pagar, y la corrección del 9 de septiembre (2026-09-11)

> Dos decisiones del dueño mirando el estado financiero en prod. Verificado:
> typecheck 13/13, lint 0, domain 638, admin 350, e2e financial-reports 21 +
> math-invariants + devengado-vs-pagado. Sin migración.

### La meta de ventas ignoraba lo que también hay que pagar
El punto de equilibrio se calculaba solo con los fijos RECURRENTES; los gastos
únicos y los compromisos quedaban fuera ("no se repiten"). El dueño lo vio:
cargó el aceite y el aseo, el neto bajó, y la meta de ventas siguió igual "como
si no tuviera en cuenta esos gastos". Su regla: *"al final el aceite y el aseo
sí terminan siendo gastos del mes que requieren ser pagados"*.

- **`breakEvenBase = totalFixed + oneTimeCost + payablesPaidCost`**, campo nuevo
  del estado, y es la base de los DOS equilibrios (realizado y de la carta).
  `computeBreakEven` no cambió: quien llama decide qué entra.
- Un gasto puntual sube la meta de ESE mes y de ninguno más. Es lo que se
  quiere leer: "cuánto tengo que vender este mes para pagar todo".
- La tarjeta muestra "Hay que cubrir" con la base, y el prompt de la IA la
  recibe y ya no dice que los únicos "no entran al equilibrio".
- **REVIERTE** la regla de §7.v41/§7.v52 ("los gastos puntuales quedan fuera").

### Corrección de datos en prod: los lotes a $0 de la noche del 8 al 9
Con aprobación explícita del dueño. 18 ajustes manuales positivos SIN costo
(admin, 19:41 a 20:10 hora local del 2026-09-08 — el "9 de septiembre" era la
fecha en UTC) habían creado lotes a $0 que las ventas consumían gratis: **9.965
unidades vendidas a $0** y el margen bruto de septiembre en 66,3 % en vez del
real. Como `inventory_movements` es insert-only, la corrección son **36 INSERT**
(SQL, no API — la API no permite fechar hacia atrás), un par por ajuste:
1. a **+1 ms** del original: `MANUAL_ADJUSTMENT` con `source_type =
   'invoice_reversal'` y `source_id` = id del ajuste. El motor quita
   **exactamente ese lote** por `movementId` (rama de §7.v47), antes de que
   ninguna venta lo tocara;
2. a **+2 ms**: las mismas unidades con `unit_cost` = último costo conocido
   **en ese instante del replay** (`endingLastKnownUnitCost` hasta ese punto).
Idempotencia por `idempotency_key = fix-0909:{rev|cost}:<id>` (`ON CONFLICT DO
NOTHING`), `user_id` del dueño, nota que remite a `PLAN-ESTADO-FINANCIERO
§0.4`. Ensayado antes en una transacción con ROLLBACK verificando que cada par
quede pegado a su original (0 filas entre medias), y simulado con el motor del
repo sobre el volcado de prod. Resultado en prod, verificado con volcado fresco:
COGS de septiembre **$1.563.525 → $1.707.379**, margen bruto **66,3 % → 63,2 %**,
vendido a $0 **9.965 → 1.330 u** (lo que queda son sobrantes de conteo y un
ajuste del día 2, fuera de la aprobación).

⚠️ Piedras de esa cirugía, para la próxima:
- `created_at` es `timestamp` SIN zona y Prisma escribe UTC. `at time zone
  'America/Bogota'` sobre esa columna **corre la hora 5 h** (la interpreta como
  local) y un `Date` de Node armado desde el texto sin `Z` la corre por la zona
  de la máquina: las primeras filas generadas habrían caído **5 horas
  después**, detrás de las ventas. Se lee como UTC explícito y se inserta
  `'…'::timestamp` con la marca cruda del original más milisegundos.
- El reporte de uso no se altera: `MANUAL_ADJUSTMENT` con ese `source_type`
  cae en "ajustes" y el par se netea (+N, −N, +N).
- La caché del motor es de 60 s y el snapshot corta el día 1: las filas del 8/9
  entran en el replay incremental sin reconstruir nada.


## 7.v70 Nada entra al inventario a $0 (2026-09-11)

> Fase 2 del `PLAN-ESTADO-FINANCIERO-2026-09.md`. Un sobrante de conteo o un
> ajuste manual sin precio creaba un lote a **$0** y todo lo que salía de él
> se vendía gratis: el margen bruto quedaba inflado en silencio (en prod,
> septiembre mostraba 66,3 % con el real en 63,2 %; ver §7.v69). Regla del
> dueño, la misma de §7.v32: *nada cuesta cero*.
> Migración: `20260911210000_unit_cost_estimated` (aditiva, O(1)).

### La regla
- **Toda entrada que llega sin precio se valora al escribir** al último costo
  conocido, y queda marcada `unit_cost_estimated`. Insumo y reventa: el último
  precio de compra de la ficha pasado a unidad de stock; subproducto: el costo
  de su receta por unidad (no tiene precio de compra). Aplica a ajustes
  manuales, cargas iniciales y sobrantes de conteo (aprobados o del dueño).
- **Sin ningún precio con qué estimar, entra sin valor** (no se bloquea): eso
  es "desconocido de verdad", distinto de cero, y el estado lo reporta como
  COGS parcial. Bloquear rompía la carga inicial de un catálogo nuevo.
- **La marca viaja hasta la pantalla.** El motor (`Lot.estimated`, aditivo)
  cuenta lo que sale de un lote estimado como `estimatedQty` en la venta y
  `estimatedCost` en merma, cortesía y faltante; un subproducto producido con
  insumo estimado nace estimado; el reverso de una venta y el sobrante de un
  conteo devuelven el lote con su marca; el snapshot la serializa. Así
  "COGS estimado" en el P&G significa lo mismo venga de una venta forzada o
  de un sobrante.
- La prueba de oro de 300 historias quedó **byte-idéntica** (ninguna fila
  previa lleva la marca) y las leyes de propiedad corren con
  `allowEstimatedEntries` (consume el RNG solo cuando está prendido).

### Dónde
`InventoryService.estimarCostoDeEntrada` (único lugar donde se estima; lo usan
`createMovement` y los dos caminos de `StockCountsService`); `InventoryModule`
importa `RecipesModule` por el costo de subproducto; `InventoryMovement.unitCostEstimated`
en el DTO; el aviso de COGS del P&G y el hint del formulario de ajuste dicen
la regla.


## 7.v71 El domicilio que el cliente transfiere y se paga del cajón (2026-09-12)

> Salió de la auditoría de producción (`AUDITORIA-PROD-2026-09-11.md` §3.6): los
> cierres del 5, 6, 8 y 9 de septiembre tenían el cajón corto y la cuenta
> sobrada por montos casi iguales. No era un bug: el cliente transfiere la
> comida MÁS el domicilio en un solo pago, la venta registra solo la comida, y
> al domiciliario se le paga en efectivo del cajón. Esa plata cambia de bolsillo
> y el sistema no tenía cómo enterarse.
> Verificado: typecheck 13/13 sin caché, lint 0, unit 12/12 paquetes (admin 357,
> +7), **e2e 79 suites / 927** (+12), builds 8/8.
> Migración: `20260912030000_delivery_payout` (aditiva).

### La regla
- **La venta NO se toca.** Sigue siendo solo la comida, cobrada por su medio. El
  domicilio no entra al ingreso, ni al COGS, ni al inventario (§7.v24/§7.v30).
- **Solo el caso de TRANSFERENCIA se registra.** Cuando el cliente paga todo en
  efectivo no hay nada que corregir: esa plata nunca entró al cajón como venta
  ni salió de más.
- **Una acción, tres escrituras, cada una arregla UN libro** y ninguna cuenta
  doble (tesorería no lee `cash_movements` y el cierre no lee tesorería, §7.v17):

  | Escritura | Qué corrige |
  |---|---|
  | `cash_movements` OUT / CASH | el cajón deja de esperar esa plata |
  | `cash_movements` IN / TRANSFER | la cuenta espera lo que de verdad llegó |
  | Traspaso Efectivo → Cuenta (tesorería) | los bolsillos quedan bien sin hacerlo a mano |

- **Las tres van en la MISMA transacción.** Si una fallara y las otras no, un
  libro quedaría corregido y el otro no — que es exactamente el problema que
  esto viene a cerrar. Por eso `TreasuryService` ganó `createTransferInTx` /
  `voidMovementInTx`: la escritura sigue viviendo en su service (ningún otro
  módulo toca `treasury_movements` con Prisma) pero acepta la tx ajena.
- **El par nace y muere junto.** `PATCH`/`DELETE` de un movimiento suelto
  rechazan una pata con un mensaje que dice dónde quitarlo entero; partirlo
  dejaría el cierre torcido. `DELETE /shifts/:id/delivery-payout/:pairId`
  deshace las dos patas y anula su traspaso.
- **Una sola entrada de bitácora por operación** (`DELIVERY_PAYOUT_REGISTERED`),
  con el id del traspaso adentro: tres sueltas habría que volver a juntarlas.

### Dónde
`cash_movements` gana tres columnas NULAS (`purpose`, `pair_id`,
`treasury_movement_id`) — `ADD COLUMN` sin default es O(1) y no reescribe una
fila; todo lo que hoy lee esa tabla sigue viendo lo mismo hasta que alguien use
el botón. API: `POST/DELETE /shifts/:id/delivery-payout` (`@CashierAccess`, con
el mismo antifraude de "solo tu caja"). Admin: `DeliveryPayoutsSection` en Caja
y una línea propia en el reporte de cierre — **no dentro de "Salidas de
efectivo"**: esa plata no se gastó, cambió de bolsillo, y el cajero necesita
leerlo así para entender por qué el cajón espera menos.

### Lo que hay que cambiar en la operación
Desde que existe el botón, **ya no se hace el traspaso a mano en tesorería**: lo
hace él. Hacerlo dos veces movería los bolsillos el doble.

⚠️ En un día de solo ventas en efectivo con un domicilio pagado del cajón, el
cierre ahora pide arquear la transferencia (§7.v20). Es correcto —esa plata está
en la cuenta— pero antes no pasaba.

### El flake crónico de `browser-e2e` era un tope por IP, no un test malo

Ese job venía fallando en una suite DISTINTA cada corrida —incluso en `main`—
y el remedio documentado era relanzarlo. La causa: **todo el job pega desde
127.0.0.1 y comparte los dos topes por IP** — el general de 100 peticiones por
minuto y el anti-brute-force de 10 logins. Con 29 specs más las consultas que
hace el admin al renderizar cada página, las últimas suites recibían 429 en
cualquier endpoint; y el síntoma era desconcertante, porque su login va por
FORMULARIO (que no reintenta): "funcionaba" y el middleware rebotaba a
`/login` sin decir por qué, en specs que no tenían relación con el cambio.

Los dos topes viven ahora en `apps/api/src/common/rate-limit.ts`
(`API_RATE_LIMIT_PER_MINUTE`, `AUTH_LOGINS_PER_MINUTE`) con el valor REAL de
producción como default y cayendo a él ante cualquier valor basura —una
variable mal escrita no puede dejar la puerta abierta—. Solo el job de
navegador los sube. Con eso las dos corridas gemelas quedaron verdes.

> Regla que queda: **si un job de navegador falla en suites que cambian entre
> corridas, es contención, no el código.** Antes de leer una línea, buscar qué
> recurso comparten — acá era un contador por IP.

## 7.v72 La vista de anomalías miraba un solo turno y el promedio equivocado (2026-09-12)

> Salió del mismo hilo que §7.v71, operando el admin de producción: la pantalla
> decía **"✓ Sin anomalías"** sobre un cajero con cinco turnos seguidos
> descuadrados, con la columna de alertas en "—" al lado de cifras en rojo.
> Verificado: typecheck 13/13 sin caché, lint 0, unit 12/12 paquetes (domain
> 653, admin 367), **e2e 79 suites / 936** sobre base aislada, más 42
> comprobaciones de API contra un entorno desplegado y la pantalla real con los
> datos de septiembre. Sin migración.

### Las tres cosas que estaban mal
1. **Solo se evaluaba el ÚLTIMO turno cerrado.** Los cinco descuadres estaban
   en los anteriores y salían sin alerta, que se lee como "revisado y está
   bien". Ahora se evalúan TODOS los de la ventana.
2. **Lo normal se medía con el promedio.** Un solo turno con +$228.000 subía la
   media a $35.143 y σ a $45.477: el umbral quedaba en **$126.096** y ningún
   descuadre real podía marcarse nunca. Ahora es la **mediana** con dispersión
   absoluta mediana, que no se mueve por un caso suelto —que es justo el que
   hay que poder ver—, y con **piso en el umbral de descuadre del negocio
   ($5.000)** para no marcar ruido cuando el cajero es muy parejo.
3. **Se miraba solo el cajón.** Cuatro de los cinco "faltantes" de septiembre
   eran domicilios que el cliente transfirió y se pagaron en efectivo del cajón
   (§7.v71): cajón −$43.000 y cuenta +$43.000, o sea que no faltaba un peso. La
   métrica pasa a ser el **descuadre TOTAL (cajón + cuenta)**, el mismo criterio
   con el que el cierre ya le avisa al dueño (§7.v20). Con eso esos cuatro dan
   cero y queda marcado el único turno que de verdad se sale.

### Reglas
- **Se marca por ENCIMA del umbral, nunca al ras.** Con comparación inclusiva,
  un cajero que descuadra siempre lo mismo tiene ese monto como mediana y TODOS
  sus turnos quedarían marcados — lo contrario de "anómalo".
- **El descuadre y los conteos se miden por separado.** Un turno que cerró con
  un medio sin arquear no sirve para medir descuadres, pero sus anulaciones y
  sus aperturas de cajón son datos completos. Mezclarlos dejaba a un cajero sin
  NINGUNA marca solo porque un turno quedó sin arquear.
- **Un turno con algún medio SIN arquear no tiene total conocido**: no se marca
  ni se da por bueno. Sin la columna (no hubo movimiento digital) el descuadre
  de la cuenta es CERO; con la columna en otra forma es DESCONOCIDO — antes eso
  tiraba un TypeError y el reporte respondía 500, que además abre una alerta de
  producción por un dato viejo.
- **Piso de 1 sobre lo habitual en anulaciones y cajón sin venta**: con un
  cajero que nunca anula la dispersión es 0 y la primera anulación del mes
  quedaría marcada.
- **La pantalla cuenta APARTE los turnos que pasaron el umbral del negocio**, y
  solo cuando agrega algo (hay descuadrados que no quedaron marcados). Sin eso,
  un cajero que descuadra parejo se leería como "todo bien": eso es anómalo
  para nadie y aun así es plata que falta.
- La matemática vive en `packages/domain/src/anomalies` (no tenía una sola
  prueba); en el API quedan solo las lecturas.

### Compatibilidad de despliegue
Los campos nuevos del contrato (`totalDifference`, `digitalDifference`,
`arqueados`, `typical*`, `threshold*`) viajan **opcionales** y los viejos
(`avg*`/`std*`) se siguen enviando: el API (Railway) y el admin (Vercel) salen
por separado y una versión previa de la pantalla los exige (misma precaución de
§7.v62). Y al revés: **un campo AUSENTE no es un turno sin arquear** — con el
API viejo la pantalla no dibuja las columnas de cuenta y total en vez de
mostrarlas en "sin arquear", que afirmaría algo que nadie dijo.

### Cómo verificarlo contra un entorno desplegado
`scripts/verificar-domicilio-y-anomalias.mjs` — 42 comprobaciones por DELTA
contra QA o producción: toma una foto, opera, compara, deshace y exige que los
tres libros vuelvan al valor exacto. Cubre el domicilio (§7.v71) y el contrato
de esta vista.

## 7.v73 El estado financiero deja de leerse como una alarma: el mes EN CURSO se dice en curso (2026-09-13)

> El dueño abrió Finanzas → Estado y no entendió los números: *"la barra de
> porcentaje de lo vendido, la cantidad pendiente de venta para el equilibrio…
> no tiene sentido"*. La aritmética estaba bien —se verificó peso por peso
> contra el ledger— pero la pantalla contaba mal la historia: mostraba el mes a
> mitad de camino con el lenguaje de un mes cerrado. Sus cuatro correcciones,
> textuales: nómina del mes entero, barra de 0 a 100, no decir que el mes
> "cerró", y contar TODOS los costos.
> Verificado: typecheck 13/13 sin caché, lint 0, unit 12/12 paquetes (domain
> 654, admin 388), **e2e 80 suites / 946**, más la pantalla en un navegador real
> contra un espejo con los 8 costos fijos y las 3 personas de nómina de
> producción. Sin migración.

### Lo que hacía que el número se leyera mal
Un mes en curso carga los costos **completos** (la nómina de todos los días
laborables, el arriendo entero) contra lo vendido **hasta hoy**. A mitad de mes
eso da rojo por construcción, no por un mal mes. La pantalla no lo decía en
ninguna parte, así que el día 13 parecía una pérdida consumada.

- **`periodStatus`** (`future` / `in_progress` / `closed`) + `periodDaysTotal` /
  `periodDaysElapsed` viajan en el estado, y el encabezado pasa a **"Así va el
  mes · día 13 de 30"**. La palabra "cerró" queda reservada para cuando cierre
  de verdad. ⚠️ `hoy > fin` y no `>=`: el último día del mes todavía se vende.
- **Proyección al ritmo actual** (`projectedRevenue` / `projectedNet`): "al
  ritmo de lo que llevas, el mes cierra alrededor de −$6,7M con $4,2M de
  ventas". Necesita **5 días corridos** (`MIN_DAYS_FOR_PROJECTION`) — proyectar
  un mes con dos días de datos es inventar.
- La nómina se rotula **"Nómina (mes completo)"** y la nota explica que lo que
  se le debe HOY a cada persona es otra cosa y vive en Nómina pendiente. Son
  dos preguntas distintas y sin el rótulo se leían como el mismo número mal
  calculado.

### La barra va de 0 a 100, con una marca de dónde vas
Antes la barra se dibujaba con la cobertura cruda: un mes al 150 % desbordaba y
uno al 86 % se veía como una alerta sin serlo (el dueño lo nombró: *"es
visualmente una alerta rara"*). Ahora el relleno se topa en
`min(100, max(0, cobertura))` y aparte va un **marcador absoluto en el día
corrido** (`corrido × 100`). La comparación deja de ser contra el 100 % y pasa
a ser contra el avance del mes, que es la pregunta real: llevas el 15 % de la
meta con el 43 % del mes corrido ⇒ **"vas corto"**; al revés, **"vas
adelantado"**.

### La meta cubre TODO lo que hay que pagar
`breakEvenBase = fijos recurrentes + gastos únicos + compromisos pagados`, y es
la base de los dos equilibrios. Es la continuación de §7.v69 y cierra el mismo
reclamo: un gasto puntual bajaba el neto sin mover la meta de ventas, como si
no hubiera que pagarlo.

### La meta que se MUESTRA se elige, y la pantalla dice cuál es
`chooseMonthTarget` (domain, puro): con **30 ventas o más**
(`MIN_SALES_FOR_REALIZED_MARGIN`) la meta usa el margen **realizado** del mes
—el que ya descontó merma, cortesías, faltantes y fletes—; con menos usa el de
la **carta**, porque un mes de cuatro tickets no alcanza para medir las fugas.
El cambio de base salta de golpe en la venta #30, así que la tarjeta lo
**anuncia antes de que pase**: "cuando las tenga, la meta pasa sola al margen
real, que es más alto de cubrir". Un número que se mueve sin explicación es lo
que hizo que el equilibrio se leyera como humo en §7.v52.

El prompt del análisis con IA recibe ese MISMO equilibrio (`shownBreakEven`) y
decide el tono con su cobertura: antes la pantalla mostraba uno y el modelo
opinaba sobre el otro, o sea dos metas para el mismo mes. Con el mes en curso
el tono se compara contra el avance del mes, no contra el 100 %.

### Lo demás que se revisó de la vista (pedido del dueño)
- **Un gasto puntual sin fecha se contaba en TODOS los meses, para siempre.**
  Sin `startedAt`, `endedAt` también queda en null y la regla "sin fecha =
  siempre vigente" lo metía en cada ventana: un gasto de una vez inflando la
  meta mes tras mes. Crear ya lo exigía; **el PATCH no** —su `superRefine` solo
  corre si mandan `frequency`, así que `{startedAt: null}` sobre un puntual ya
  existente pasaba—. La validación se movió al service, que es el único que ve
  el estado RESULTANTE, más un filtro defensivo en `getEffectiveForWindow` para
  cualquier fila vieja. Prod no tiene ninguna.
- **El fallo del proveedor de IA salía como 500.** La cuenta sin saldo mostraba
  "el sistema tuvo un problema" —que no dice qué hacer— y **abría un Issue de
  alerta de producción** por algo que ningún cambio de código arregla.
  `describeLlmFailure` ya existía (§7.v35) y lo usaban facturas y sugerencias;
  esta pantalla se había quedado afuera. Ahora es **502** con el motivo en
  español. Se descubrió tocando el botón contra un entorno real.
  ⚠️ Ese endpoint **no tenía ninguna prueba**; ahora tiene 4.
- **Borrar un costo fijo con pagos** se rechaza (antes la cascada se llevaba el
  historial de pagos y reescribía meses cerrados), y un costo desactivado que
  tenga un pago en el período **conserva su línea**: el arriendo que se pagó en
  septiembre se pagó, aunque el local se mude en noviembre.
- Las **líneas de pérdida** se muestran con su signo en vez de esconderse
  cuando no son positivas. Hoy no es alcanzable —una reversa se atribuye al mes
  del consumo original, así que el total mensual no baja de cero— pero el neto
  las resta con su signo: si alguna vez cayera del otro lado, la pantalla
  dejaría de cuadrar sin ninguna pista. Es defensivo, no la corrección de algo
  que el dueño esté viendo.
- La **barra roja de la tendencia** pasa a ser `ingresos − neto`, o sea todo lo
  que se restó (antes solo COGS + fijos, y la leyenda prometía más de lo que
  dibujaba).

### El mes del negocio quedó FIJO (decisión del dueño, 2026-09-14)
La tarjeta "Mes del negocio" ya **no** deja mover el día en que arranca: solo
dice de qué día a qué día va el período. En prod siempre estuvo en **1** (mes
calendario) y la bitácora no registra un solo cambio.

Por qué se cerró: mover ese día recalcula el estado financiero ENTERO de golpe
—ingresos, COGS, nómina y la ventana de los costos fijos cambian de mes a la
vez—, o sea que un clic por curiosidad reescribe el histórico con el que se
decide. Es un ajuste de una sola vez, no una perilla del día a día.

- **El interruptor es UNO**: `CAMBIAR_INICIO_DE_MES_HABILITADO` en
  `packages/types/src/business-config.ts`. En `true` vuelve el campo a la
  pantalla **y** vuelve a permitirse el cambio en el API.
- **No alcanza con esconder el campo**: el PATCH de configuración es uno solo
  para todo (horario, domicilios, cuentas de pago…), así que el rechazo vive en
  `BusinessConfigService.update`. Reenviar el MISMO valor no es un cambio y pasa
  — un cliente que mande la config entera no tiene por qué fallar.
- El editor se conserva entero en `MonthCutoffEditor.tsx` (con sus hooks
  adentro, no en la tarjeta) para que reactivarlo sea cambiar la constante y
  nada más.

⚠️ Si algún día se enciende: el selector de mes abre en el mes del CALENDARIO,
no en el de negocio. Con un corte distinto de 1, la pantalla se abriría en un
período que todavía no empezó (lo dice, no miente) mientras el período vivo se
llama con el nombre del mes anterior. Eso es de antes y habría que resolverlo
junto con la reactivación.

### Deuda conocida (reportada, NO tocada)
- **`getMonthlyTrend` calcula el margen de la carta 7 veces**: pide un
  statement completo por mes y el punto de la tendencia solo usa 4 cifras.
  Medido en el espejo: 20-80 ms, así que no se optimizó — hacerlo obliga a
  meter una bandera "sin margen de carta" en `getMonthlyStatement` y arriesga
  que la tendencia y el estado empiecen a decir cosas distintas.
- **Nómina MENSUAL con mes de negocio que no empieza el día 1**: el costo por
  día es `sueldo / días del mes calendario de ESE día`, así que una ventana a
  caballo entre dos meses no suma exactamente un sueldo (deriva ~1,5 %). Con
  `startDay = 1` —la configuración de prod— es exacto, y en prod las 3 personas
  son de pago DIARIO. Cambiarlo es una decisión de negocio (prorratear vs.
  cobrar un sueldo entero por ventana), no un arreglo.

### Piedras de esta sesión
- ⚠️ **El rewrite `/api` de Next se congela en el BUILD**, no al arrancar: un
  `next start` con `API_INTERNAL_URL` en el entorno sigue proxiando a donde
  apuntaba al compilar (`routes-manifest.json`). El admin espejo estuvo
  pegándole al API del checkout principal y el login daba 401 sin explicación.
- ⚠️ **El guard de `pnpm build` mira PUERTOS, no directorios**: con dev servers
  del checkout principal vivos bloquea un build en un worktree, donde el `.next`
  es otro. Verificar el `cwd` de cada proceso antes de creerle
  (`lsof -p <pid> -a -d cwd`).
- ⚠️ **Apuntar el e2e a la base del espejo la borra**: `cleanDb` truncó los
  datos de producción copiados para mirar la pantalla. La base de un espejo
  debe llamarse SIN el sufijo `_test` — así `cleanDb` se niega a tocarla.
## 7.v74 La meta de ventas: las pérdidas se suman, no se dividen (2026-09-14)

> El dueño vio el equilibrio en $18,5M y preguntó de dónde salía un margen de
> 55,3 % *"porque no siempre va a ser la misma merma, faltante, cortesías"*.
> Tenía razón, y la evidencia salió de sus propios datos.
> Verificado: typecheck 13/13 sin caché, lint 0, unit 12/12 paquetes (domain
> 656, admin 391), **e2e 81 suites / 948**. Sin migración.

### El problema medido (producción, septiembre 2026)
La meta dividía la base entre el margen de CONTRIBUCIÓN, que ya descuenta
merma, faltantes, cortesías y fletes. Eso mete montos que **ya se gastaron —y
que caen de golpe—** dentro de una TASA, y esa tasa después divide la base.

El faltante no es una tasa: es un escalón. En septiembre entró en 4 días
puntuales (10 de 14 días en $0; el 8 cayeron $100.015 y el 11, $160.377 de un
solo conteo de 56 movimientos). Reconstruida día a día con los costos fijos sin
cambiar, la meta hizo esto:

| día | meta | salto |
|---|---|---|
| 09-03 | $17.145.815 | |
| 09-04 | $18.232.365 | **+$1.086.550** ← conteo |
| 09-08 | $18.276.182 | **+$761.217** ← conteo |
| 09-11 | $19.597.045 | **+$1.204.111** ← conteo |
| 09-12 | $18.878.900 | −$718.145 |
| 09-13 | $18.548.812 | −$330.088 |

**$2,45M de amplitud en 11 días**, y bajando 4 veces **sin que pasara nada**:
más ventas diluyen un monto fijo. Una meta que se ablanda cuando vendes más
está mal construida. Es el mismo "vender humo" que §7.v52 había cerrado y que
§7.v73 reintrodujo al usar el margen realizado.

### La regla
```
meta = (fijos + únicos + compromisos + PÉRDIDAS del mes) ÷ margen BRUTO
```
- **Las pérdidas van al NUMERADOR**: son plata que hay que volver a vender, no
  un menor margen. Cada pérdida nueva SUBE la meta; vender más ya no la baja.
- **El divisor es el margen BRUTO real** (ingresos − COGS, con costos FIFO de
  los lotes que salieron) — decisión del dueño, y es la correcta: el COGS **sí**
  es una tasa (crece con las ventas) y medido día a día fue 63,9 % → 61,4 %
  **sin un solo salto**, mientras el de contribución caía a 52,3 % y rebotaba.
- **Respaldo**: con menos de `MIN_SALES_FOR_MEASURED_MARGIN` (30) ventas el
  bruto se mediría sobre cuatro tickets, así que manda el de la carta.
- Resultado sobre los datos reales: amplitud $1,5M (antes $2,45M), salto máximo
  $455k (antes $1,2M) y **cero bajadas por dilución**. Con los números de prod
  la meta pasa de $18.548.812 a **$17.635.238**, y vendiéndola el neto da **$0**
  — la de antes no era más exigente, era más inestable.

⚠️ **Lo que esta meta NO hace**: cubrir las pérdidas que todavía no ocurrieron.
Sube durante el mes (proyectado para septiembre: +$550k a +$820k). Es
deliberado — la alternativa era pronosticar merma y faltantes sin historia con
qué hacerlo. En todo momento la meta es un **piso**, nunca un techo optimista.

⚠️ **La proyección del cierre NO cambió**: sigue usando el margen de
contribución, que extrapola las fugas. Son dos preguntas distintas —"cuánto
necesito vender para cubrir lo que va" contra "cómo cierra el mes al ritmo
actual"— y por eso pueden no coincidir en el borde.

### Dónde
`chooseMonthTarget` (domain) cambió de firma: recibe `coverBase` +
`grossMarginPct` + `catalogMarginPct` y devuelve `basis: 'gross' | 'catalog'`.
`MIN_SALES_FOR_REALIZED_MARGIN` pasó a `MIN_SALES_FOR_MEASURED_MARGIN`.
`MonthlyFinancialStatement.monthLossesCost` viaja **opcional** (§7.v62: el API
y el admin se despliegan por separado; la pantalla cae a sumar las cinco
líneas, que ya vienen en el mismo objeto). `breakEvenBase` NO lo incluye a
propósito: la proyección usa el margen de contribución y las contaría dos veces.

---

## 7.v75 El combo con bebida a ELEGIR: se descuenta lo que salió (2026-09-16)

> El dueño tenía en producción un combo de 2 Double Smash + 2 Pepsi por $60.000
> y reportó que descuadraba: *"realmente la persona puede elegir cualquier
> bebida"*. No era un bug — **la elección no existía en el modelo**: un combo
> lleva componentes FIJOS y `computeConsumptionSpecs` descontaba Pepsi aunque el
> cliente se llevara Coca-Cola. Cada venta dejaba Pepsi de menos en el papel y
> otra bebida de menos en la nevera.
> Verificado: typecheck 13/13, lint 0, unit 12/12 paquetes, **e2e 78 suites /
> 926**, prueba de oro del ledger intacta, simulación financiera 6 semillas ×
> 250 operaciones, 3 casos de navegador (caja, web a 390 px y formulario).
> Migración: `20260916120000_combo_choice_groups`.

### Qué se agregó
Un componente del combo puede ser **"una de estas opciones"**. La elección viaja
con la venta, queda congelada en la línea (`sale_items.choices_json`, mismo
patrón que `modifiers_json`) y de ahí sale el consumo de stock. Sin ese
snapshot, cambiar mañana las bebidas del combo reescribiría lo ya vendido.

Tablas nuevas `combo_choice_groups` (label, `quantity`) y `combo_choice_options`
(`price_delta`), **separadas de `combo_components` a propósito**: los 15
archivos que leen los componentes fijos siguen leyendo lo mismo y un combo sin
grupos recorre exactamente el mismo código que antes.

### Las cuatro reglas del diseño (NO invertir)
1. **El motor de costos no se toca.** Una bebida elegida produce
   `inventory_movements` idénticos en forma a los de un componente fijo, así que
   no hay `sourceType` nuevo ni rama nueva en `run-ledger.ts` — a diferencia de
   §7.v47 y §7.v64, que sí tuvieron que abrirlo. Lo demuestra la prueba de oro,
   que pasa **sin regenerar el fixture**.
2. **Elegir es obligatorio y sin preselección** (decisión del dueño). Un combo
   con grupos que llegue sin elección se rechaza con 400 en los cuatro caminos
   que descuentan (cobro, edición, sincronización offline, cortesía). Descontar
   "lo que se pueda" sería quedarse corto en silencio, que es el descuadre que
   esto viene a cerrar. Y una opción premarcada es el mismo problema con otro
   disfraz: quien va rápido cobra la bebida por defecto.
3. **El recargo por opción es PRECIO, no costo** (`price_delta ≥ 0`). Se suma en
   `computeLine` donde ya se suman el tamaño y los extras —antes del motor de
   promociones— y se cobra **por unidad elegida**: dos jugos son dos recargos
   (misma lección de §7.v55). El costo de la opción sigue siendo su
   `lastUnitCost`; confundirlos infla el margen.
4. **El costeo entró en la misma tanda que el cobro.** Si el cobro supiera de la
   elección y el costeo no, el combo tendría margen inflado desde la primera
   venta.

### Dónde se conectó
- **Cobro**: `resolveChoices` (sales.service) valida que cada grupo quede
  cubierto exacto y congela el snapshot; la reusa `cortesias.service` para que
  regalar valide igual que cobrar.
- **Consumo**: `computeConsumptionSpecs` suma las opciones elegidas a los
  componentes fijos. `choicesDeLinea` (`common/sale-choices.ts`) es la fuente
  ÚNICA de lectura del snapshot para los tres caminos de stock y para el costeo.
- **Costeo**: `cogs.service.expandLineToConsumption` (la SEGUNDA copia de la
  lógica de consumo, para el margen por producto) lee el snapshot; el margen de
  la carta (`financial-reports`) costea cada grupo por su **opción más cara** —
  peor caso, para no prometer un margen mejor que el real justo donde se fija la
  meta del punto de equilibrio. Si una opción no tiene costo, el combo queda sin
  costo: nada vale $0.
- **Disponibilidad** (`evaluate.ts`): el combo se ofrece si cada grupo tiene
  unidades suficientes **entre todas sus opciones** —se puede mezclar una Pepsi
  y una Coca— y cada opción se reporta aparte para deshabilitar la que falte,
  igual que las variantes.
- **Caja**: un selector por UNIDAD (`PickerChoices`), sin preselección; el
  carrito no junta dos combos con bebidas distintas (la elección entra en la
  firma de línea) y la fila dice qué lleva.
- **Web, papeles, offline y biblia**: menú público con subset SAFE, `reconcile`
  que re-pide la línea si el dueño quitó una opción, recibo y comanda con la
  bebida elegida, snapshot en la venta offline, y la biblia de cocina mostrando
  que la bebida la elige el cliente.

### Cómo se demostró que no se rompió nada
- **Prueba de oro del ledger** sobre 300 historias: sin mover un decimal.
- **Diff de la API** (`snapshot-api.tool.ts`) entre `main` y la rama: **0
  líneas** de diferencia en todos los endpoints de plata.
- **Ley L21** nueva en la simulación financiera: el simulador ahora vende un
  combo con bebida a elegir y la ley comprueba contra la base que se descontó lo
  ELEGIDO. Si ninguna corrida lo vendió, la ley falla en vez de fingir cobertura.
- `combo-eleccion.e2e-spec.ts` (13 casos), incluido **"un combo sin grupos
  descuenta exactamente como antes"**.

### Auditoría en QA por la interfaz real (mismo día): 3 huecos que 966 tests no vieron
Con el código ya en QA (`main`), la auditoría operó las pantallas de verdad y
verificó cada número contra el API de QA. Lo previo quedó **idéntico** (catálogo,
14 costos, disponibilidad, stock y estado financiero número por número; el combo
fijo viejo generó movimientos de la MISMA forma que su venta de referencia). Y
salieron tres huecos del cambio nuevo, ninguno visible en tests:

1. **Los papeles de la cortesía no decían qué bebida se regaló.** El impresor de
   cortesías (`cortesia-print.service`) arma su propio recibo y comanda y no leía
   el `choices_json` que sí se guardaba: el papel decía "1x Combo".
2. **El pedido web público no exponía la elección.** La página de seguimiento,
   el link de WhatsApp y el panel del cajero mostraban "1x Combo" sin bebida
   (el stock sí la seguía). Se pliega en `modifiers: string[]` del DTO público,
   igual que en la comanda: sin cambiar el schema, que las apps publican antes.
3. **Editar un pedido cobrado cambiando la bebida no cobraba el recargo**, y el
   modal del cajero **no mandaba la elección** en el PATCH — o sea, ningún pedido
   cobrado con un combo con grupos se podía editar (400). Causa raíz de lo
   primero: la identidad de línea (`paidLineKey` en domain, `lineKey` en el
   server) no incluía la elección, así que "2 Jugo" coincidía con la línea
   cobrada "2 Pepsi" y conservaba sus $60.000 con dos jugos adentro. Ahora la
   elección es parte de la identidad **con valor por defecto vacío**: cambiar la
   bebida es una línea nueva (a precio de hoy, con recargo), igual que cambiar
   un modificador, y ninguna línea sin grupos cambia de huella. La regla
   2026-08-25 sigue intacta: editar SIN cambiar la bebida conserva el precio.

Dos falsas alarmas de las propias aserciones, para no repetirlas: la comanda
(`GET /sales/:id/comanda-escpos`) devuelve **JSON con el papel en base64** —hay
que decodificar antes de buscar—, y `POST /sales/:id/print` no devuelve el papel
(lo manda al agente); el render del recibo con la bebida se verifica con
`POST /cortesias/print`, que sí devuelve los dos papeles.

⚠️ **La regla operativa que deja esto**: probar por la interfaz real, sobre QA,
ANTES de prod. Los 966 tests y las 19 leyes pasaron con estos tres huecos
adentro — dos eran de PAPEL y uno de un modal, justo lo que un test de API no
ve. Herramienta: `apps/admin/e2e/qa-auditoria-combo.spec.ts` (manual, con
`QA_PASSWORD` + `vercel env run`; se omite solo en CI).

### Piedras que valen para la próxima
- ⚠️ **Un `const` no se hoistea**: declaré un helper después del `return` que lo
  usaba y el estado financiero devolvía 500. Typecheck y los 13 e2e del combo
  pasaban; lo cazó la suite completa.
- ⚠️ El **menú público se cachea 30 s** (`WebMenuService.MENU_TTL_MS`): un combo
  recién creado tarda hasta medio minuto en aparecer en la web. Es deliberado, y
  el test de navegador lo respeta recargando en vez de fallar.
- ⚠️ `GET /products/availability` (público) **proyecta un subset a mano**: un
  campo nuevo de disponibilidad no llega a la web hasta que se agrega ahí.
- ⚠️ El `dist` de `packages/domain` puede quedar de otra rama y hacer fallar el
  typecheck del API con errores que no son tuyos: `rm -rf dist` **y el
  `.tsbuildinfo`**, o el build incremental no reconstruye nada.
- ⚠️ **La ficha prometía el peor caso y no lo sumaba** (encontrado al editar el
  combo real de prod, 2026-09-17): `expanded-cost` y el costo por lote de la
  carta ignoraban los grupos — el combo salía $3.333 más barato de lo que puede
  costar; solo el estado financiero lo hacía bien. La regla vive ahora UNA vez en
  `worstCaseChoiceGroupComponent` (domain) y la usan los tres. Y el tope de
  opciones por grupo subió de 12 a **20**: la carta tiene 15 bebidas.

---


## 7.v69 Promociones por VARIANTE y a PRECIO FIJO (2026-09-21)

> Dos pedidos del dueño: una promo para "Sandwich TERCOS" y para "Papas TERCOS"
> **solo en Pollo y Miel ahumada** (Papas tiene 3 tamaños y la promo se los daba a
> los 3), y poder vender un producto a un **precio definido** en vez de un
> descuento. Verificado: typecheck 13/13, lint 0, domain 703 (+13), types 188
> (+6), admin +2, web +3, e2e nueva `promo-variante-y-precio-fijo` (12 casos) y
> la simulación financiera con los dos tipos en su modelo sombra.
> Migraciones: `20260921120000_promotion_fixed_price_enum` (solo el enum) +
> `20260921120100_promotion_variants_and_fixed_price`.

### Promo limitada a variantes
- `promotion_products.size_id` **opcional**: NULL = el producto con todas sus
  variantes (todas las filas existentes siguen significando lo mismo); con
  `size_id`, SOLO esa variante. Como un producto puede tener varias filas, la
  clave (promoción, producto) pasó a un `id` propio + índice único
  (promoción, producto, tamaño). Wire: `Promotion.sizeIdsByProduct`
  (`{ [productId]: sizeId[] }`, **opcional** por el despliegue escalonado) junto
  al `productIds` de siempre.
- El motor (`promoMatches`) exige `sizeId` en la línea y dentro del set. **Sin
  tamaño elegido —la tarjeta— la promo limitada NO aparece**: se ve al elegir el
  tamaño en el selector (caja y web) y en el carrito. Decisión del dueño: no
  prometer un descuento que la otra variante no tiene.
- **No se puede eliminar un tamaño que una promo usa** (`setOptions` lo dice con
  el nombre de la promo; la FK es `RESTRICT` por si algo lo esquiva).
- El formulario muestra, por producto con tamaños, "Todas las variantes" (default)
  o chips por tamaño; el detalle dice "· solo Pollo y Miel".

### Precio fijo (`FIXED_PRICE`)
- Columna `promotions.fixed_price` + valor de enum + CHECK `chk_promo_fixed_price`
  (mismo patrón que los cuatro tipos). Descuento por unidad =
  `precio del producto con su tamaño − fixedPrice`, **los extras y recargos se
  cobran encima** ("es el precio fijo pero para el sánduche" — dueño,
  2026-09-21). **Si el producto ya es más barato, no aplica**: una promo nunca
  sube el precio. Compite con las demás por descuento absoluto, sin acumular, y
  cumple la invariante de reparto (junta o separada, la misma compra cuesta lo
  mismo).
- `ApplyPromotionInput.unitBasePrice` es la base (servidor: antes de extras en
  `computeLine`; caja: `unitBasePriceOf(line)`; web: derivado de `size` /
  `modifiers` / `choices` de la línea). El modal de edición ahora arma las líneas
  con tamaño, extras y recargos — antes iban vacíos y el estimado divergiría.
- Chip: **"Hoy $22.000"**, no "−$5.000".

### Hallazgo preexistente al probar por pantalla (build de producción)
Desde `/promotions/new` la navegación **cliente** a `/promotions` se queda colgada
—`router.push` y hasta el breadcrumb— mientras que ir a cualquier otra ruta, o
llegar a `/promotions` desde otra página, funciona. El formulario moría en
"Creando…" con la promo ya creada (201) y "Apagar promoción" tenía el mismo
salto. No lo introdujo este cambio: pasa igual con una promo de porcentaje.
Se salió con navegación completa (`window.location.assign`, precedente en la
apertura de caja y el login). Queda pendiente entender la causa en Next 15.5
(hijo → padre dentro del mismo `layout` con `requireDuenoServer`).

### Auditoría en QA por la interfaz real (mismo día): 5/5
`apps/admin/e2e/qa-auditoria-promos.spec.ts`, a mano contra QA con el token OIDC
de cada proyecto (como el del combo). El dueño creó desde el **formulario** la
promo de precio fijo y la de 20 % limitada a Papas·Pollo; el cajero cobró en la
caja de QA Papas·Pollo $20.000 + Sandwich $22.000 + una Malteada con promo
clásica del 10 % → **$51.000 con $11.000 de descuento, recalculados por el
servidor** y cada línea con SU promo; en la web a 390 px la tarjeta de Papas no
anuncia nada, el selector descuenta solo Pollo, el Sandwich dice "Hoy $22.000" y
un pedido real dio **$42.000** (cancelado después); editar las variantes, apagar
y encender funcionan con la navegación completa; y 10 pantallas abrieron sin
error de consola ni desborde en 1366 y 390 px.
- ⚠️ A 390 px el carrito de la web se abre desde la **barra inferior** ("2
  Carrito"), no desde el botón "ítems" de arriba, que está oculto.
- La caja de QA llevaba 5 días abierta (stale): el spec la cierra arqueando
  cajón **y cuenta** con lo que devuelve `expected-cash` (§7.v20) antes de que
  admin@qa abra la de hoy.
- Un producto con ventas no se borra con `DELETE /products/:id` (409), pero sí
  se apaga con `PATCH {isActive:false}`: así quedaron los de la auditoría.

Segunda pasada (mismo día, **10/10** junto con la auditoría del combo como
regresión): el extra se suma ENCIMA del precio fijo en caja y web (22.000 +
3.000 = 25.000, cobro real $54.000); un producto más barato que el precio fijo
no anuncia nada ni en la tarjeta ni en el selector; **editar desde el historial
una venta cobrada con promos** (subir el Sandwich a 2) estima $79.000 y el
servidor cobra exactamente eso — el modal de edición ahora arma las líneas con
tamaño y extras, y era lo que había que ver funcionando; barrido a 13 pantallas.

### ⚠️ Despliegue escalonado y rollback
- Los campos nuevos del wire son **opcionales**: una app nueva lee un API viejo y
  viceversa. Pero `type` es un enum estricto en la caja (`fetchActivePromotions`
  parsea con `PromotionSchema`) y en la web (`safeParse` del menú → menú VACÍO):
  **la primera promo `FIXED_PRICE` se crea solo con API y las 4 apps en
  `success`**, y ante un rollback de código hay que apagarla antes.
- La migración es aditiva salvo el cambio de clave primaria de
  `promotion_products` (tabla de una fila por producto en promo; reescribirla no
  cuesta). Postgres de prod es 18; `gen_random_uuid()` es nativo desde 13.

## 7.v76 El componente del combo lleva su variante — entrega 1, solo API (2026-10-20)

> Pedido del dueño: "2 Papas TERCOS · Pollo y Miel ahumada por $40.000" — y que
> la funcionalidad permita cualquier combinación fija ("Papas · Pollo +
> Sandwich", dos variantes del mismo plato, con o sin bebidas). Condición dura:
> **lo que funciona en prod no se mueve**. Plan completo, decisiones y leyes en
> `PLAN-COMBO-CON-VARIANTE.md`. Verificado: typecheck 13/13 sin caché, lint 0,
> unit 12/12 paquetes, e2e completa, simulación 115/115, y la copia de prod
> (abajo). Migración: `20261020120000_combo_component_size` (aditiva).

### El hueco
`combo_components` no guardaba variante, y los platos con variantes tienen la
proteína en la receta de la VARIANTE. Un combo "Papas TERCOS × 2" descontaba y
costeaba solo papas y salsas: con la receta real, $6.971 en vez de $17.190 —
margen de 83 % en vez de 57 %—. Y nada impedía guardarlo.

### La regla (NO invertir sin leer el plan)
- `combo_components.size_id` **opcional**, FK `RESTRICT`. **NULL = exactamente
  lo de antes.**
- **Variante obligatoria** si el producto la tiene; prohibida si no; de ESE
  producto. **No se borra una variante que usa un combo** (400 con su nombre).
- **Si un componente GANA variantes después** de entrar al combo, el combo **se
  apaga**: no se ofrece (motivo "Falta elegir la variante de X en el combo"), no
  entra a un pedido y el cobro lo rechaza sin descontar. Nunca se descuenta ni
  se costea con la base. ⚠️ El servidor NO obliga a elegir variante en una venta
  SUELTA (eso lo controla la pantalla): la regla es propia del combo.
  **Ni el "forzar disponible" ni el 86 lo destapan** (corregido 2026-10-20, lo
  encontró la prueba en QA): forzado, la caja lo ofrecía y el cobro lo rechazaba
  con el cliente enfrente. `problemaDeArmado` corre antes que los dos y marca
  `blockedBySetup`; la caja dice **"Revisar combo"** (nunca "Agotado", porque no
  falta stock) y no ofrece "Forzar".
- **Un plato con variantes no puede ser opción de un grupo "elige tu opción"**
  (elegir la variante ahí está fuera de alcance), y si una opción gana variantes
  se apaga sola; las demás del grupo siguen. En el costeo del peor caso se dejó
  como estaba: su costo base solo puede SUBIR el peor caso, nunca bajarlo.
- El precio sigue siendo el `comboPrice`; el recargo de la variante no participa.

### Los 7 lugares que leen los componentes (todos pasan la variante)
Consumo (`computeConsumptionSpecs`: cobro, edición, venta sin red, cortesía) ·
ficha (`expandedCost`) · costo de la carta (`catalogCosts`) · **equilibrio de la
carta (`financial-reports.catalogMargin`, que tiene su PROPIO cálculo del combo)**
· margen por producto (`cogs.service`) · disponibilidad (`evaluate.ts` + su
cargador; también la caja sin red) · biblia. `comboComponentVariant` (domain,
puro) es la ÚNICA fuente de "cómo se llama y si se puede costear" un
componente con variante, para los tres costeos.

### Cómo se demostró que prod no se mueve
- **Pruebas escritas ANTES del código** y comprobadas fallando en main por la
  razón correcta: `combo-variante.e2e-spec.ts` (L3 consumo = sueltas, L4 un solo
  costo en 9 pantallas, L7 anular), `combo-variante-reglas.e2e-spec.ts` (L6
  disponibilidad = cobro, L8 reglas al guardar, L9 componente u opción que ganó
  variantes) y 9 casos en `evaluate.test.ts`.
- **Simulación financiera**: la sombra suma la receta de la variante del
  componente (L22). Con el código viejo fallan 25 leyes; en la rama 115/115.
- **Copia de prod** (Postgres 18 desechable, prod solo leída, push y canales de
  salida vacíos, destruida al terminar): 213 pantallas con `main`, con `main`
  + la migración y con la rama. **0 distintas** en las dos primeras; en la rama
  3, y la única diferencia es `"sizeId": null` en el componente del Combo
  Double Smash. La función nueva se probó sobre la receta real: "2 Papas con
  pollo" descuenta igual que 2 sueltas en los 16 insumos y subproductos.
- `costo-por-variante-bordes` documentaba el comportamiento VIEJO (combo con
  plato con variantes costeado con la base): se actualizó a la regla nueva por
  decisión del dueño, dejando escrito por qué.

### Rollback
Revertir la entrega 2 (pantallas) no tiene riesgo. Revertir ESTA entrega después
de crear combos con variante: el código viejo ignora la columna y esos combos
dejarían de descontar la proteína — **primero se apagan, después se revierte**.

### Lo que sigue
**Entrega 2**: selector de variante en el formulario del combo, la ficha con el
nombre de la variante y la comanda con los componentes de TODOS los combos
("Papas TERCOS · Pollo y Miel ahumada × 2"; el Combo Double Smash pasa a imprimir
también "Double smash × 2"). Después, **canal por producto** (pieza aparte).

## 7.v77 Combos con variante — entrega 2: formulario y comanda (2026-10-20)

> Sigue a §7.v76 (que ya está en prod). Con esto el dueño arma "2 Papas TERCOS ·
> Pollo y Miel ahumada por $40.000" desde el admin. Sin migración.

### Formulario del combo (admin)
- Cada componente con variantes muestra un selector **obligatorio y sin nada
  elegido**; cambiar de plato borra la variante. Una fila con plato con
  variantes y sin elegir (combo varado) lo dice en la misma fila.
- La suma de componentes y el "ahorro" usan el precio de la variante elegida.
- Los platos con variantes **no se ofrecen como opción a elegir** (el servidor
  los rechaza ahí), con una nota que explica por qué.
- `/products` avisa arriba de los combos que quedaron sin variante porque un
  plato la ganó después, con enlace para editarlos. ⚠️ Por la pantalla un plato
  NO gana variantes (el tipo no se cambia al editar): pasa solo por el API.
- `features/products/lib/combo-variantes.ts`: lógica pura, espejo del servidor.

### Comanda: debajo de cada combo, lo que lleva
"2x Papas TERCOS Pollo y Miel ahumada" debajo del combo, en **TODOS** los combos
(el Combo Double Smash imprime ahora también "2x Double smash") y en los tres
papeles de cocina: la comanda normal (con su anulación y reimpresión), las
adiciones de una cuenta abierta y la de una cortesía. **El recibo del cliente
no cambia.** `comboComponentLines` (`sales/combo-comanda.ts`) es la única fuente
de esas líneas; `renderComandaEscPos` las parte por palabras con sangría (truncar
a 32 cortaba la variante) y sin componentes imprime byte a byte igual que antes.
⚠️ **ASCII a propósito** (sin "·" ni "×"): la comanda nunca fija el juego de
caracteres de la impresora y esos dos pueden salir como basura.

### Verificado
Pruebas escritas antes del código y comprobadas fallando en main: render-comanda
(3), e2e `comanda-componentes` (8), admin `ProductFormComboSection` (6) y
`combo-variantes` (7), y la prueba de navegador `e2e/combo-variante.spec.ts` (4,
arma el combo desde el formulario y verifica por el API la variante guardada).
Typecheck 13/13 sin caché, lint 0, unit 12/12 paquetes.

## 7.v78 La línea del producto se parte, no se corta con "&" (2026-10-20)

> Lo encontró la prueba en QA de §7.v77: la comanda de dos papas sueltas decía
> `2x Papas TERCOS Pollo y Miel ah&`. El defecto ya estaba en prod desde antes.

- **El "&" era el "…"**: `truncate` cortaba con U+2026, que no existe en latin1,
  y `Buffer.from(s, 'latin1')` escribe su byte bajo (0x26). Ahora corta con un
  punto ASCII. Queda solo para datos donde cortar no hace daño (cliente,
  teléfono, pie).
- **La línea del producto y los extras se PARTEN por palabras** en la comanda y
  en el recibo (`wrapWithPrefix`): la continuación lleva la sangría del prefijo
  (`2x `, `   + `), y en la comanda cada renglón repite doble alto + negrita.
  La variante va al final del nombre, así que era justo lo que se perdía.
- **Un papel donde todo cabe no cambió ni un byte**:
  `lineas-del-producto.test.ts` compara contra papeles generados con el
  renderizador anterior (main 8f642fa). Si ese test falla, el cambio movió un
  papel que ya funcionaba.

## 7.v79 Los gastos únicos se ven mes a mes (2026-11-09)

> Pedido del dueño: Costos y gastos listaba los 56 gastos únicos de prod juntos
> (septiembre a noviembre, $13,4 M) y el total no correspondía a ningún mes.

- **Los únicos se filtran por el mes CALENDARIO de su fecha**, que es la misma
  clave con la que se guarda su pago (`paymentPeriodFor`) y, con el mes de
  negocio fijo en el día 1 (§7.v73), la misma ventana del estado financiero.
  Abre en el mes en curso del LOCAL (`businessWallClock` en el server) y se
  cambia con flechas. Los recurrentes siguen completos.
- **Filtra en el cliente, no navega**: el catálogo entero ya llegó. Por eso
  `MonthStepper` (`apps/admin/src/components/`) es controlado; `MonthPicker` de
  finanzas lo envuelve con la navegación por URL de siempre.
- Guardar un gasto único con fecha de otro mes **salta a ese mes** (si no,
  desaparecería apenas se guarda). Uno sin fecha no cae en ningún mes y se
  avisa por nombre para corregirlo.
- Verificado sobre la copia de prod del 2026-11-09: cada mes muestra los mismos
  nombres y totales que la consulta SQL, y como todos están pagados por el monto
  de la ficha, coinciden con lo que cuenta el estado financiero.

⚠️ **Hallazgo aparte, sin tocar**: en el build de producción LOCAL, la flecha de
mes del estado financiero pide el mes correcto pero Next aborta la respuesta y
la URL no cambia. Pasa igual con el código anterior (A/B): es el mismo patrón
que la navegación colgada de `/promotions` (memoria de Next 15.5). En dev sí
funciona. No verificado en prod real (ahí no se hace login).

## 7.v80 La variante ya no viene marcada (2026-11-19)

> Lo encontró la validación en QA de "Perros TERCOS" (3 variantes: dos Perro
> sandwich, dos Perro burger o uno de cada uno). Sin migración ni cambio de API.

- **La caja y la web abrían el selector con la primera variante disponible ya
  marcada** (desde e770462, 2026-09-02). Quien va rápido cobraba la opción por
  defecto aunque la cocina preparara otra, y el inventario descontaba lo que no
  era. Es el mismo problema que el dueño ya había descartado para los grupos a
  elegir de un combo (§7.v75): ahora **ninguna variante viene marcada** y
  "Agregar al carrito" se habilita solo al elegir una. Aplica a todo producto con
  variantes (Papas TERCOS, Burros, Mac & Papas, Perros TERCOS).
- El título de la sección dejó de ser **"Tamaño"** (se leía "Tamaño: Mixto") y
  pasó a **"Elige una opción"**, en la caja y en la web.
- ⚠️ Las pruebas de navegador que venden "cualquier producto vendible"
  (`findSellableProduct`) ahora excluyen los productos con variantes o grupos a
  elegir: no eligen nada, y con opciones el botón queda bloqueado.

## 7.v81 Editar un pedido cobrado ofrece TODOS los productos (2026-11-19)

> Encontrado validando §7.v80 en QA. Sin migración ni cambio de API.

- "Agregar producto" en la edición de un pedido (`AddProductChips`) cortaba en
  los primeros **24** productos (`slice(0, 24)`). En QA quedaban fuera 14 de 38
  —varias bebidas, Porción papas y Perros TERCOS—: no se podían agregar a un
  pedido ya cobrado y el cajero tenía que hacer una venta aparte.
- Ahora se muestran **todos** y hay un **buscador** (`ListSearch` +
  `filtrarPorTexto`, el mismo criterio sin tildes del resto del admin; busca por
  nombre y categoría, y dice "N de M productos" o "ningún producto coincide").
- Sigue igual: con la cocina en curso solo se ofrece reventa directa, y lo
  agotado se ve tachado y no se puede agregar.

## 7.v82 Productos vendidos del turno: el papel sin plata (2026-12-09)

> Pedido del dueño: imprimir, con el turno abierto o al cerrar, lo que salió
> en unidades —"Hamburguesa TERCOS x10"— sin totales en dinero. Sin migración.

- **Entran EXACTAMENTE las ventas que cuenta el arqueo** (`shiftId` del turno y
  estado fuera de `NON_REVENUE_SALE_STATUSES`). Si contara otras, el papel diría
  "14 pedidos" y el cierre 12. Anuladas y reembolsos no entran; una cuenta
  abierta sin cobrar tampoco, pero el papel y la pantalla avisan cuántas
  quedaron por fuera (entra en el turno donde se cobre).
- **Cada variante es su propia línea** ("Papas TERCOS Mixto" ≠ "Papas TERCOS
  Pollo"): se arman distinto. Un combo cuenta como combo; extras y cortesías
  NO entran (no son productos vendidos).
- Agrupado por categoría en el orden de la caja (`orderIndex`), y dentro de
  cada una lo que más salió primero. `summarizeProductsSold` (domain, puro).
- `GET /shifts/:id/products-sold` (JSON) y `/products-sold/escpos` (papel),
  `@CashierAccess` + "solo tu caja" (`assertShiftOwnership`). El papel se arma
  al imprimir: con el turno abierto dice **TURNO EN CURSO - PARCIAL** y
  "Hasta: <hora>"; cerrado, **TURNO CERRADO** y la hora del cierre.
  `renderProductsSoldEscPos` (domain): 32 chars, nombre partido por palabras y
  cantidad a la derecha.
- Sale por la impresora de la **factura** (`printCashierDocument` en
  `sales/api/print.ts`, el que tiene el cajero a mano). Sin auditoría: no es
  un papel sensible.
- UI: botón **Productos vendidos** (`ProductsSoldButton` → diálogo con la lista
  e Imprimir) en Caja → Caja con el turno abierto, en la confirmación del
  cierre y en el detalle de cada arqueo.

## 7.v83 Flujo del mes: Tesorería contada mes a mes (2026-12-09)

> Pedido del dueño: ver con cuánto arrancó el mes, cuánto se gastó y en qué, y
> cuánto hay hoy, con el detalle de cada cosa al tocarla. Condición dura: **no
> tocar nada de lo que ya funciona**. Solo lectura, sin migración.

### La regla
- **`TreasuryService.getSummary` NO se tocó.** `TreasuryFlowService`
  (`apps/api/src/treasury/treasury-flow.service.ts`) lee las mismas siete
  fuentes con los mismos filtros (ventas por pago netas del envío y sin
  anuladas, facturas PAID por `paidAt`, costos fijos, las dos tablas de
  nómina, compromisos pagados, traspasos y ajustes ACTIVE) pero cortadas por
  mes. **Si una de las dos cambia lo que cuenta, la otra tiene que cambiar
  igual**: `treasury-month-flow.e2e-spec.ts` falla si el cierre del mes en curso
  deja de ser el saldo de Tesorería, si el cierre de un mes no es la apertura
  del siguiente o si un detalle no suma su total.
- **Apertura = saldo inicial + todo lo que movió tesorería entre el ancla y el
  día 1.** Con el ancla a mitad de mes, ese mes arranca el día del ancla
  (`coverage: FROM_ANCHOR`); un mes anterior al ancla no inventa saldos
  (`BEFORE_ANCHOR`). En prod el ancla es NULL: cuenta desde el principio.
- **Los movimientos a mano del cajón se muestran aparte y NO cambian las
  cifras** (§7.v17): tesorería no lee `cash_movements`. Quedan fuera los que
  llevan `purpose` (el domicilio pagado del cajón, §7.v71), porque su traspaso
  ya está en el saldo.
- Lo pendiente del mes en curso sale de `getSummary` (misma lista que
  Tesorería) y "quedaría libre" = cierre − pendiente.

### Pantalla
`/finanzas/flujo` (Dueño), feature `apps/admin/src/features/flujo-mes/`: cuatro
cifras, el puente (arrancó → + ventas → ± ajustes → − cada destino → hoy), por
bolsillo (efectivo | cuenta), destinos de mayor a menor y un panel con el
detalle de cada línea — facturas con lo que se compró (renglones + domicilio +
redondeo = lo pagado), abonos de nómina, cada costo fijo por categoría, gastos
únicos, compromisos, ventas por día, traspasos, ajustes y cajón; con buscador,
filtro por bolsillo, orden y agrupación (y "por insumo" en inventario). El mes
se cambia en el cliente (sin navegar).

- ⚠️ La hora "datos al…" va en **24 h** a propósito: con "p. m." Node pone un
  espacio duro y Chrome uno normal, y la página rompía la hidratación (error
  #418). Cualquier `toLocaleString` con hora de 12 h en un componente que se
  arma en el servidor tiene el mismo problema.
- `MonthStepper` ganó 44 px en dedo (`pointer-coarse`): lo usan también Estado
  financiero y Costos y gastos.

Verificado sobre el respaldo de prod del 6-dic: aperturas sep 2.436.400 · oct
1.749.467 · nov 1.159.029 · dic 437.094, y el cierre de hoy 4.873.844 = Tesorería,
con cero descuadres en los detalles de los cuatro meses.

## 7.v84 Facturas: filtros y lo que le compras a cada proveedor (2026-12-09)

> Pedido del dueño: filtrar las facturas por texto y por proveedor para ver las
> del último, y algo de valor en esa vista. Condición dura: **no cambiar cómo se
> carga una factura ni quitar nada de lo que había**. Sin migración. La factura
> nueva, el borrador, la confirmación, la anulación y el pago no se tocaron
> (8 suites e2e de facturas, 112 casos, en verde).

### Lo que se agregó
- **Filtros en `/invoices`** (todo en la URL, así un enlace guarda la vista):
  texto (`q`: número, proveedor o producto, sin tildes), proveedor (`proveedor`,
  ordenado del más reciente), pago (`pago=pagadas|por-pagar`), y chips de los 5
  proveedores a los que se compró último. Las pestañas de estado traen conteo y
  ganaron **Anuladas**. El filtro de fechas de siempre sigue igual.
- **Panel del proveedor** al elegir uno: total comprado, promedio por factura,
  cada cuánto se le pide, hace cuánto fue la última compra (avisa si pasa del
  doble de lo usual), domicilio pagado, por pagar, compras de los últimos 6
  meses, **qué precios te cambió** y lo que más se le compra.
- La tabla dice **qué trajo** cada factura, debajo del proveedor (como columna
  aparte empujaba "Ver detalle" fuera de la pantalla), y abajo "Mostrando X de
  Y · Confirmado $ · Domicilio $" con **Ver más** (de 100 en 100, tope 1000).

### Reglas
- **`GET /invoices` no cambió**: lo usa la ficha del proveedor. Los filtros van
  por endpoints nuevos, declarados ANTES de `@Get(':id')`:
  `GET /invoices/browse`, `/invoices/supplier-options`,
  `/invoices/supplier-stats/:supplierId` (`@AdminAccess`).
- **El texto se busca sobre TODAS las facturas en el servidor**, no sobre la
  página cargada: buscar "piña" con 279 facturas y 100 en pantalla no puede
  decir "no hay". El criterio (`normalizeForSearch`/`matchesQuery`) se mudó a
  `@pos-tercos/domain` y `apps/admin/src/lib/buscar.ts` lo re-exporta: una
  sola fuente para el admin y el API.
- **Las cifras del panel cuentan solo facturas CONFIRMADAS** (una anulada no
  fue una compra) y los días y meses van en hora local (`ymdLocal`).
- **"Precios que te cambió"** compara la ÚLTIMA factura contra la anterior, por
  unidad de compra (costo por unidad de inventario × `conversionFactor`, de los
  movimientos `PURCHASE` de la factura). Menos de 1 % cuenta como igual; más de
  150 % se muestra como **"Revisa la unidad"** y va al final: casi siempre es
  una conversión mal cargada, no un aumento.
- Si `browse` falla (API y admin se despliegan por separado), la página cae a la
  lista de siempre.
- El chip elegido no cambia con el cursor (`SELECTED_NO_HOVER`): el hover del
  `Chip` compartido es rojo sobre rosado (2,7:1) y en el teléfono se queda
  pegado después de tocar. Se corrigió solo aquí; el componente lo usan las 5
  apps.

⚠️ En un `next start` LOCAL la navegación a la misma ruta con otros parámetros
se cuelga (la respuesta RSC en streaming no termina de aplicarse). Ya pasaba con
el filtro de fechas de antes; en el arnés de prueba se esquiva bufereando la
respuesta. Hay que verificarlo en Vercel, no en local.

## 8. Estado del proyecto (commits y FASES)

### Commits en `main` (base v1, 92 commits) + rama v2

> La rama activa es `chore/remove-turnero-kds` (eliminación turnero/KDS §7.v10, ~170 commits sobre `main`, aún sin mergear — el rollback es de toda la rama, no de un commit). La rama de la reorientación v2 fue `refactor/v2-reorientacion`. Los commits de `main` son historial válido de FASES 0-15. Los commits v2 están documentados en sec 7.v2.

### Commits en `main` (92, base v1)

```
8a51792 docs: FASE 15.E checklist deploy v1 (Railway + Vercel + Pi + DNS)
b682f88 feat(pwa): FASE 15.D PWA en POS y KDS — manifest + service worker offline
61b7e4e feat(printer,print-agent): FASE 15.C ESC/POS + Print Agent local
949b0ed feat(storage): FASE 15.B R2StorageAdapter para producción
e88b464 chore(api,domain): FASE 15.A hardening — alerta descuadre + sweep huérfanos
d46dbb5 docs(claude): FASE 14.F cierre — RRHH + persistencia + Vitest + cleanup
2ead261 chore(domain,reports): FASE 14.E Vitest formal + costo TopProducts recursivo
13e0d67 feat(reports): FASE 14.D persistencia de reconciliation reports
a86541f feat(admin): FASE 14.C UI /workers — asistencia + comisiones + payroll
6302fca feat(workers): FASE 14.B schema RRHH + endpoints attendance/commission/payroll
d30f83a chore(web-orders): FASE 14.A cleanup deprecated mark-paid + customerPaidAt
5c8e93e docs(claude): FASE 13.F cierre — Reportes y Dashboard
b2ffa61 feat(admin): FASE 13.E UI /reports/operations + sección Reportes en sidebar
806d55a feat(admin): FASE 13.D UI /reports/products — top productos con márgenes
02cccba feat(admin): FASE 13.C UI /reports/sales — serie + breakdowns
1bfc4fc feat(admin): FASE 13.B dashboard home con resumen del día
8707725 feat(reports): FASE 13.A backend — sales/products/heatmap/whatsapp/IA + dashboard
cbc9ddf docs(claude): FASE 9.E cierre — wa.me semi-automático completo
44ed21b feat(kds,web): FASE 9.D KDS abre wa.me al "Marcar listo" + remueve "Ya pagué"
990c9a3 feat(pos): FASE 9.C drawer pedidos web con "Aceptar y contactar" (wa.me)
1bba4ea feat(sales): FASE 9.B endpoint /sales/:id/whatsapp-clicked (audit-only)
ee4a9f3 feat(domain): FASE 9.A wa.me builders puros + audit action
ad34d2f docs(claude): FASE 12.F cierre — FASE 8 + FASE 12 + WhatsApp wa.me + pendientes-externos
2cdf7f6 feat(admin): FASE 12.E UI sugerencias de compra
626adbb feat(purchase-suggestions): FASE 12.D LLM evalúa sugerencias
44ba01b feat(purchase-suggestions): FASE 12.C scan horario + accept/reject
a770e67 feat(admin): FASE 12.B UI promociones — lista + crear con campos por tipo
18bada3 feat(promotions): FASE 12.B schema + Zod superRefine para 4 tipos de promo
6c15d38 feat(domain): FASE 12.A motor de promociones extendido (BOGO + FIXED_OFF + COMBO_OFF)
417204d feat(web): FASE 8.B checkout con autocomplete Mapbox + bloqueo 3km
0a4b09a feat(maps,web-orders): FASE 8.A backend Mapbox + haversine + 3km validation
561ae13 docs(claude): cierre FASE 4 ajustes + FASE 11 + roadmap actualizado
fc0c9d3 feat(admin): FASE 4 ajustes 2.16 sidebar con iconos lucide-react
788717d feat(reports): FASE 11.E reconciliación CSV pagos digitales (stateless MVP)
6abe877 feat(reports): FASE 11.D anomalías por cajero (2σ histórico personal)
fac3d25 feat(approvals,pos): FASE 11.C cambiar propio PIN (Admin + Dueño)
0e0b05c feat(pos,admin): FASE 11.B UI cierre de turno + admin /shifts list
162bd19 feat(shifts): FASE 11.A backend cierre de turno + Z-report + descuadre
7ddffe2 chore(admin): FASE 4 ajustes 2.13 + 2.14 + 2.15 — pulido (margin + format helpers + drop fetch)
b01b8fb feat(invoices,inventory): FASE 4 ajustes 2.6 + 2.9 + 2.11 — movements + foto + unit warning
10524ac feat(suppliers): FASE 4 ajustes 2.7 + 2.8 — supplier polimórfico + detalle con histórico
1c5a8cd feat(invoices): FASE 4 ajustes 2.10 — eliminar borradores PENDING_REVIEW
813539f fix(invoices,audit): FASE 4 ajustes 2.5 + 2.12 — audit actions específicos + cloneFrom valida items
bc77a6b feat(domain,api,admin): FASE 4 ajustes 2.2 — computeComboCost + ingredient.lastUnitCost
3801874 feat(products): FASE 4 ajustes 2.1 — ProductForm soporta direct-resale full
4439647 fix(invoices): FASE 4 ajustes 2.3 + 2.4 — confirm valida totals match + iva ≤ total
858cb50 feat(pos): FASE 7.E drawer pedidos web pendientes + confirm modal
18c928c feat(web): FASE 7.D checkout 1-página + status poller + mark-paid
37165ea feat(web): FASE 7.C apps/web menú + carrito localStorage
8577bf6 feat(web-orders): FASE 7.B PosGateway WS para notificar al POS
cecbe6d feat(web-orders): FASE 7.A backend pedidos web públicos + web menu
7ed3c09 docs(claude): cierre FASE 6 + roadmap a FASE 7
2434523 feat(public-display): FASE 6.D apps/public-display SSE kiosko
83c186e feat(kds): FASE 6.C apps/kds UI con WS auto-reconnect
67dd921 feat(public-display): FASE 6.B SSE pantalla pública
1b06ffd feat(kds): FASE 6.A backend KDS gateway + transitions
90fa22a docs(claude): cierre FASE 5.E + roadmap a FASE 6
de44062 feat(pos): FASE 5.E.7 anular venta con X-Approval-Pin
257b035 feat(pos): FASE 5.E.6 post-pago print recibo + abrir cajón
b1a862e feat(pos): FASE 5.E.5 cobro CASH + digital con doble validación
0086173 feat(pos): FASE 5.E.4 carrito Zustand + totales con promos vivas
04710e7 feat(pos): FASE 5.E.3 catalog grid + size/modifier picker
c8193df feat(pos): FASE 5.E.2 shift gate + apertura turno
10b28f2 feat(pos): FASE 5.E.1 scaffold POS app + auth middleware + role guard
7407092 docs: add roadmap exhaustivo Sprint 5.E + FASES 6-15
ff462c5 feat(printer,cash-drawer): FASE 5.D adapters + receipt HTML rendering
98265e1 feat(promotions,sales): FASE 5.C engine + crons + receipt-gap detection
72d9138 feat(sales,approvals,shifts): FASE 5.B sales backend module + e2e verified
23bbd8a feat(sales,shifts,promotions): FASE 5.A schema + types foundation
0fdb864 docs: add FASE 4 ajustes pendientes (18 áreas, 6 sprints)
1ead706 docs(claude): mark FASE 4 fully closed in canonical state file
8335471 feat(invoices): from-clone endpoint + resume drafts UI (closes FASE 4)
848f215 feat(admin): show lastUnitCost + margin for direct-resale products
223905f feat(admin): suppliers CRUD UI (closes FASE 4 pendiente)
2f1f4ab fix(invoices): track cost vs sale price separately on direct-resale products
bddb87d refactor(inventory,invoices): polymorphic stockables (Insumo + Producto direct-resale)
b80d4d4 feat(admin): invoice upload + edit modal + confirm flow (FASE 4 UI)
f308739 fix(invoices): detect image MIME from magic bytes, not declared header
d8bcf74 feat(invoices): suppliers + IA invoice extraction (FASE 4 backend)
fab5001 docs: testing guide for FASE 0-3
041438e feat(admin): inventory + audit UI (FASE 3.6-3.8)
a4903ce feat(inventory,audit): movements ledger + audit log backend (FASE 3.1-3.5)
776fb6e feat(admin): recipe editor + expanded-cost view (FASE 2.6)
a496ae9 feat(admin): subproducts + products CRUD UI (FASE 2.5 + 2.7)
6ae8dfc feat(admin): shell layout + ingredients CRUD UI (FASE 2.8)
f73e45b feat(catalog): CRUD + recipes + expandRecipe (FASE 2.3-2.4-2.9)
3baf3f4 feat(catalog): Prisma schema + migration for products/recipes (FASE 2.1-2.2)
7530eda feat(auth-fe): login UI in @pos-tercos/ui + Next middleware role guard
9a6aff6 feat(auth): JWT auth + roles backend (FASE 1.1-1.7)
455df52 chore: install 3 Claude Code skills + lock anti-spaghetti rules
b3593e7 feat(ui,lint): shadcn-compat Button in packages/ui + ESLint 9 flat config
dfb72cb feat(apps): scaffold 6 Next.js placeholder frontends
bbf3105 feat(api): NestJS app with Prisma + Postgres healthz
e8b3743 chore: initial monorepo scaffold
```

### FASE 0 — Setup base · ✅ COMPLETADA
Monorepo, Postgres docker, Next.js placeholders, packages/types/domain/ui, ESLint 9, repo GitHub privado.

### FASE 1 — Auth y roles · ✅ COMPLETADA
Schema users + refresh_tokens, JWT 15min/7d con rotación, guards globales, decoradores `@Public/@Roles/@OnlyDueno/@AdminAccess/@CashierAccess/@CurrentUser`, seed 6 users (`dev12345`), LoginForm en `@pos-tercos/ui`, middleware Next Edge con `jose`, cableado en admin.

### FASE 2 — Catálogo + recetas · ✅ COMPLETADA
Schema 11 CHECK constraints, CRUD ingredients/subproducts/products, recipe tree polimórfico, `expandRecipe` puro con cycle detection, UI admin completo (lista + form + editor de receta + expanded-cost view).

### FASE 3 — Inventario + audit · ✅ COMPLETADA
Schema insert-only via trigger, CRUD movements polimórficos, alerta lowStock, AuditService global integrado en Auth + Inventory, UI `/inventory`, `/inventory/movements`, `/inventory/[type]/[id]/adjust`, `/audit`.

### FASE 4 — Proveedores + IA Facturas · ✅ COMPLETADA

- [x] 4.1 Schema suppliers/supplier_products/invoices/invoice_items + InvoiceStatus
- [x] 4.2 Suppliers CRUD backend
- [x] 4.3-4.6 Adapter LLM (interface en domain, impls Anthropic + OpenAI, strategy primary+fallback)
- [x] 4.7 StorageProvider + LocalFilesystemStorageAdapter
- [x] 4.8 `POST /invoices/upload-photo` (Multer + mime magic-byte) → LLM → draft
- [x] 4.9 `POST /invoices/from-clone` — clona factura CONFIRMED como draft PENDING_REVIEW para entrada manual rápida (factura recurrente o cuando IA falla)
- [x] 4.10 UI uploader + InvoiceConfirmModal + InvoiceItemRow
- [x] 4.11 `POST /invoices/:id/confirm` atómico polimórfico
- [x] 4.12 UI histórico (`/invoices`, `/invoices/[id]`)
- [x] UI dedicada `/suppliers` (lista + new + [id] siguiendo patrón ingredients)
- [x] **REFACTOR polimorfismo**: invoices ahora aceptan INGREDIENT o PRODUCT direct-resale (no solo insumos)
- [x] **FIX cost vs sale**: `Product.lastUnitCost` (auto desde facturas) ≠ `Product.basePrice` (venta), banner explicativo + cálculo de margen
- [x] **UI lastUnitCost + margen**: columnas en `ProductsTable` + `CostInfoPanel` read-only en `ProductForm` con margen vivo (badge tonal por threshold)
- [x] **Resume drafts**: ruta `/invoices/[id]/edit` reutiliza el modal con selecciones pre-resueltas desde `invoice.items`. Cubre clones + drafts de upload sin confirmar. `GET /invoices/:id/raw-extraction` expuesto para SSR.

**Llaves LLM:** `apps/api/.env` → `ANTHROPIC_API_KEY=sk-ant-...`. OpenAI fallback opcional (`OPENAI_API_KEY=sk-...`). `LLM_PROVIDER` controla preferencia (`anthropic` default).

### FASE 5 — POS Cajero base · ✅ COMPLETADA

Particionada en 5 sub-sprints (5.A → 5.E). Plan completo en `fase5e-y-pendientes.md`.

- [x] **5.A — Schema + types** (commit `23bbd8a`):
  - 8 modelos Prisma nuevos: `Sale`, `SaleItem`, `SaleStatusLog`, `Shift`, `Promotion`, `PromotionProduct`, `IdempotencyKey`, `ApprovalPin`
  - 5 enums nuevos: `SaleType`, `SaleStatus`, `PaymentMethod`, `ShiftStatus`, `PromotionType`
  - Migration con sequence `receipt_seq`, 18 CHECK constraints, trigger insert-only en `sale_status_log`, trigger role check en `approval_pins`
  - 12/12 SQL constraint tests pasan
  - Types Zod completos + `AuditActionEnum` extendido
- [x] **5.B — Sales backend module + shifts open + approvals**:
  - `IdempotencyService` (@Global) con `findCached` + `cache` + `purgeExpired` (cron en 5.C)
  - `ApprovalsService` (@Global) con bcrypt PIN hash + verify (timing-safe sweep) + endpoint `POST /approvals/pin` (Dueño-only)
  - `SalesService.create` consume `nextval('receipt_seq')` por `$queryRaw` (Prisma drift detector incompatible con `dbgenerated`)
  - `SalesService.confirmPayment` descuenta stock al cobrar (NO al crear): `directResale` → movement directo; producto con receta → `expandRecipe` → movements polimórficos por insumo
  - `SalesService.void` con `X-Approval-Pin` obligatorio + reverso de movements compensatorios si sale ya estaba PAGADO
  - `ShiftsService.open` (1 OPEN por cajero, ConflictException si ya hay) + `getCurrent` + `getById` + `list`
  - 7 endpoints sales (`POST /sales`, `confirm-payment`, `void`, `GET /sales`, `GET /:id`, `GET /:id/status-log`) + 4 endpoints shifts + 1 endpoint approvals
  - **E2E smoke test (15+ casos)**: idempotency hit, expandRecipe matemáticamente correcto (Pollo -150.3759g, Sal -0.7519g), digital double verification para NEQUI, void post-PAGADO revierte stock, audit log con SALE_CREATED/SALE_PAID/SALE_VOIDED/APPROVAL_GRANTED/APPROVAL_DENIED/IDEMPOTENCY_HIT
- [x] **5.D — Print + Cash Drawer adapters**:
  - Interfaces `PrinterProvider`, `CashDrawerProvider`, `ReceiptData`, `PrintResult`, `DrawerOpenResult` en `@pos-tercos/domain/printer/`
  - Función pura `renderReceiptHtml(receipt)` → HTML 80mm-friendly con CSS embebido (page-size 80mm para impresoras térmicas), banner DUPLICADO en reimpresiones, branding del negocio desde env vars con fallbacks
  - `LocalFsPrinterAdapter` guarda HTML en `./tmp/receipts/receipt-{N}.html` (1ra) o `receipt-{N}-rep-{ts}.html` (reimpresiones, no pisa el original — auditable)
  - `LogCashDrawerAdapter` loggea apertura (level=log si con sale, level=warn si no-sale)
  - `PrinterModule` y `CashDrawerModule` (@Global) con tokens DI `PRINTER_PROVIDER`, `CASH_DRAWER_PROVIDER` (pattern idéntico a `STORAGE_PROVIDER`)
  - Endpoints nuevos en `SalesController`:
    - `POST /sales/:id/print` — retorna `text/html` directo (con `@Res()`), audit `RECEIPT_PRINTED` la 1ra vez, `RECEIPT_REPRINTED` siguientes
    - `POST /sales/:id/open-drawer` — apertura normal post-pago, audit `CASH_DRAWER_OPENED`
    - `POST /sales/open-drawer/no-sale` — requiere `X-Approval-Pin` + reason ≥ 5 chars, audit `CASH_DRAWER_OPENED_NO_SALE` + `APPROVAL_GRANTED`
  - **E2E smoke test (15 casos verificados)**: HTML válido en wire (Content-Type text/html), banner DUPLICADO presente en reimpresiones, archivos correctos en disco (original + 2 reprints con sufijos timestamp), drawer falla con sale PENDIENTE_PAGO, drawer ok post-payment, no-sale sin PIN → 403, no-sale con PIN incorrecto → 403 + APPROVAL_DENIED audit, no-sale con PIN correcto → CASH_DRAWER_OPENED_NO_SALE + APPROVAL_GRANTED audit, totales del recibo coinciden ($9.450 con discount $1.050 sobre Coca-Cola × 3)
  - **Print Agent local** (apps/print-agent en :9100) **diferido a FASE 15**: no aporta valor en modo mock, solo será necesario cuando entre la impresora física Epson TM-T20III. El POS (5.E) abrirá el HTML directamente en el browser via `window.open(blob)`.
- [x] **5.C — Promotions engine + crons**:
  - Motor puro en `@pos-tercos/domain/promotions/apply-promotions.ts` con tipos en `types.ts`. API: `applyPromotion(input, activePromotions)` retorna `{appliedPromotionId, lineDiscount}`. Reglas: matching por `(productId, day-of-week mask, time window con cross-midnight, active date range)`; mayor `discountPct` gana; tiebreaker estable por `id`; NO acumulables.
  - PromotionsModule en API: CRUD endpoints (`GET/POST/PATCH/DELETE /promotions`, list + getById accesibles para Cajero por tachado de precios en POS; writes solo Admin/Dueño). `loadActiveAt(at)` pre-filtra por `is_active=true` + rango de fechas; el motor de domain hace el match fino.
  - SalesService.create ahora consume el engine real (stub eliminado).
  - `@nestjs/schedule` agregado. ScheduleModule.forRoot() en app.module.
  - Cron `IdempotencyService.purgeExpired` corre 3:00 AM diario.
  - `ReceiptIntegrityService.detectGaps` corre 4:00 AM diario; calcula `(MAX - MIN + 1) - COUNT(*)`; si gap > 0, audit `RECEIPT_GAP_DETECTED`. Endpoint `POST /sales/admin/check-receipt-gaps` (Dueño-only) para chequeo on-demand.
  - **E2E smoke test (12 casos verificados)**: 2 promos overlapping (20% gana sobre 10% — discount exacto $700/$3500), promo fuera de ventana horaria NO aplica, soft delete con `isActive=false`, audit log completo con `PROMOTION_CREATED` × 3 + `PROMOTION_DEACTIVATED`, receipt-gap detector gap=0 con 5 sales contiguos.
- [x] **5.E — apps/pos UI** (commits `10b28f2` → `de44062`):
  - **5.E.1 scaffold** (`10b28f2`): `apps/pos` deps (jose, zod, @pos-tercos/domain, zustand viene en 5.E.4), `next.config.ts` rewrite `/api/* → :3001`, `middleware.ts` Edge con `jose` (cookie `pos_access` → JWT verify → role check), `POS_ALLOWED_ROLES = [CAJERO, ADMIN_OPERATIVO, DUENO]`, `features/auth` replicado de admin (login + me + logout + server.ts SSR + LogoutButton), `/login` reusa `LoginForm` de `@pos-tercos/ui`, `/unauthorized`, `(authenticated)/layout` con `PosTopbar`. `apps/pos/.env.local` mirror de `admin/.env.local` (gitignored).
  - **5.E.2 shift gate** (`c8193df`): `features/shifts` con api client (`getCurrent`, `open`) + `server.ts` SSR. Page `/shift/open` con `OpenShiftForm` (input `openingCash` + notes opcional). Home page hace gate: si no hay shift OPEN → redirect `/shift/open`; si ya hay → redirect inverso. Layout fetcha user + shift en paralelo y los pasa a `PosTopbar` que muestra badge emerald `● Turno abierto`. Conflict 409 si reabre.
  - **5.E.3 catalog + picker** (`04710e7`): `features/catalog` con `fetchActiveProducts` (GET `/products?only_active=true`), `CatalogGrid` (chips de categorías + grid responsivo + `ProductTile` con `+ opciones` cuando hay sizes/modifiers), `ProductPickerModal` con radio sizes (required si hay) + checkboxes modifiers (si `modifiersEnabled`) + cantidad + preview de unitPrice/total con sumas size+modifiers. Home con split lg:[1fr_360px]: catálogo + placeholder carrito.
  - **5.E.4 carrito + totales con promos** (`0086173`): dep `zustand@^5.0.2`. `features/sales/store/cart-store` con items + `addItem` (combina líneas idénticas: mismo productId+sizeId+modIds) + `removeLine` + `updateQty` + `clear` + `lastSale`. `lib/totals.computeCartTotals(items, promos, at)` usa `applyPromotion` de `@pos-tercos/domain` por línea. `CartPanel` con qty +/- + delete + footer con subtotal/descuentos/total + auto-refresh de promos cada 60s. Strikethrough en línea con promo aplicada + tag `−$X promo`. Picker `onConfirm` ahora cablea al store.
  - **5.E.5 checkout CASH + digital** (`b1a862e`): api `createSale` (POST `/sales` con header `Idempotency-Key` UUID v4) + `confirmPayment`. `CheckoutModal` con selector de 5 métodos (CASH / NEQUI / DAVIPLATA / QR_BANCOLOMBIA / TRANSFER). CASH: input `Recibido` + cálculo de cambio en vivo, valida `received >= total`. Digital: doble input de monto + ambos deben coincidir y matchear total exacto + checkbox `verifiqué app del negocio + comprobante cliente` (manda `digitalDoubleVerified=true`). Idempotency-key generado UNA vez al abrir modal — reintentos por network flake usan el mismo key, backend devuelve cached. Modal no cerrable mientras pending. On success → `setLastSale` + `clear` + `LastSaleBanner` con receipt#/método/cambio.
  - **5.E.6 post-pago print + cajón** (`257b035`): api `printReceipt` (POST `/sales/:id/print` → text/html con headers `X-Receipt-Key`/`X-Receipt-Url`) + `openDrawerForSale`. `lib/openReceiptWindow(html)` abre HTML como Blob URL en `window.open` + auto `window.print()` on load. Detecta popup blocker y reporta. Revoca URL on `beforeunload`. `LastSaleBanner` con 2 botones: `Imprimir recibo` (todos los métodos) + `Abrir cajón` (solo CASH). Estado pending/ok/error inline.
  - **5.E.7 anular venta** (`de44062`): api `listSales` (filtros `shift_id` + `status` + `limit`) + `voidSale` (POST `/sales/:id/void` con header `X-Approval-Pin` + body `{reason}`). `VoidModal` con selector radio de últimas 20 PAGADAS del turno + textarea motivo (5-200) + input PIN 6 dígitos numéricos. Botón rojo `Anular venta` solo se habilita cuando los 3 son válidos. `VoidSaleAction` (topbar wrapper): botón `Anular` disabled si no hay turno + badge amber autoborrar 5s con `Anulada #N`. PosTopbar integra el botón.

  **Decisiones tomadas en 5.E (no re-discutir):**
  - Carrito Zustand local del feature (NO global) — solo el POS lo necesita.
  - Idempotency-Key generado en cliente al abrir CheckoutModal (UUID v4 via `crypto.randomUUID()`); persiste mientras el modal está abierto. No se persiste entre sesiones.
  - Sizes/modifiers seedeados directo en DB para smoke (la API solo expone sizes/modifiers en CREATE de producto, no en PATCH — gap funcional documentado en `fase4-ajustes-pendientes.md`).
  - PIN del Dueño dev seteado en `123456` (override vía `POST /approvals/pin`). Admin Operativo dev sin PIN. UI de configuración entra en FASE 11.
  - Botón "Abrir cajón" solo aparece en CASH (otros métodos no manejan efectivo).
  - `directResale=true` rechaza `isCombo=true` (ya enforced en Zod). 5.E no construye combos — el "Combo Familiar" seed con `basePrice=0` queda como gap para fase 4 ajustes.

### FASE 6 — KDS + Pantalla Pública · ✅ COMPLETADA en `main` / KDS Next.js eliminado en v2

Particionada en 5 sub-sprints. Plan completo en `fase5e-y-pendientes.md` sec 3.1.

- [x] **6.A backend KDS** (`1b06ffd`): deps `@nestjs/websockets` + `@nestjs/platform-socket.io` + `socket.io`. `packages/types/kds`: `KitchenStatusEnum`, `KitchenOrderSchema` (alias Sale), `KdsEventSchema`, constantes `KDS_NAMESPACE='/ws/kds'` + `KDS_QUEUE_ROOM='kitchen.queue'`. Decorator `KitchenAccess()`. `KdsModule` (forwardRef SalesModule) con: `KdsGateway` (auth tri-modal: handshake.auth.token | Authorization Bearer | cookie pos_access; verify JWT con JwtService; role gate; join room; emit), `KdsService` con `getQueue` (PAGADO + EN_PREPARACION FIFO) + `start`/`ready` (transitions con sale_status_log + audit `SALE_STATUS_CHANGED`), `KdsController` con `GET /kds/orders` + `POST /:id/start` + `POST /:id/ready`. Hook `SalesService.confirmPayment` → `kdsGateway.emit('order.created')`.
- [x] **6.B SSE pantalla pública** (`67dd921`): SSE base con `PublicDisplayModule` `@Global()`, `notify()` → RxJS Subject, `stream()` con `concat(initial, updates)`, `GET /state` + `@Sse('/stream')` `@Public()`. **⚠️ El modelo de datos de 6.B (current/next + currentTurn manual) fue SUPERSEDIDO por turnos v2 (2026-05-22)** — ver §6 "Turnos v2" y memoria `project-turnos-v2`. Ahora: turno asignado al pagar (secuencia única), cola de listos por `ready_at`, llamado manual del cajero, `state = {currentTurn, callSeq, asOf}`.
- [x] **6.C apps/kds UI** (`83c186e`): implementó `apps/kds` Next.js — **eliminado en v2 (commit `99cb6a1`)**. Reemplazado por `apps/kds-flutter` (ver sec 7.ter).
- [x] **6.D apps/public-display UI** (`2434523`): kiosko CSS (cursor:none, overflow:hidden, bg-gray-950). Layout viewport sin user-scalable. `useDisplayStream` con `EventSource` (reconnect nativo + backoff browser-managed). `Display` full-screen split: current section gigante (#N text-9xl + customerName) | next section abajo. ConnectionDot top-right debug. Empty state amigable.

  **Decisiones tomadas en FASE 6 (no re-discutir):**
  - WebSocket lib: socket.io (estabilidad + reconnect built-in). Cliente: socket.io-client.
  - Auth WS: handshake.auth.token (cookie httpOnly NO se envía cross-origin del KDS dominio :3003 al API :3001). SSR lee cookie y la pasa como prop `wsToken`.
  - SSE público: sin middleware estricto. La auth boundary la marca el filtro server-side: solo expone `{saleId, receiptNumber, customerName, at}` — NO total/payment/phone.
  - Trigger emits desde 2 lugares: `confirmPayment` (entra al queue) + `KdsService.transition` (start/ready). Ambos checkean `type=COUNTER` antes de notify a public display.
  - Sale tabla NO tiene `updatedAt` — para el `current` del public display derivamos timestamp desde `sale_status_log.changedAt`.
  - Token refresh automático en KDS: NO implementado en 6.C (TODO FASE 14 hardening).

### FASE 7 — Web pública pedidos (sin Mapbox) · ✅ COMPLETADA

Particionada en 6 sub-sprints. Plan completo en `fase5e-y-pendientes.md` sec 3.2.

- [x] **7.A backend web-orders + web-menu + throttler + token HMAC** (`cecbe6d`):
  - dep `@nestjs/throttler ^6.4.0` + `ThrottlerModule.forRoot([{ttl:60_000, limit:100}])` global + `ThrottlerGuard` como `APP_GUARD`
  - `packages/types/web-menu`: `PublicMenuProductSchema` (subset SAFE) + `PublicMenuResponse {products, categories[], asOf}`
  - `packages/types/web-orders`: `WebOrderTypeEnum (WEB_PICKUP, WEB_DELIVERY)` + `CreateWebOrder` con phone E.164 colombiano (`/^\+57\d{10}$/`) + `PublicWebOrder` (subset sin paymentMethod/cashier/shift) + `CreateWebOrderResponse {order, token, tokenExpiresAt, paymentInstructions}` + `MarkPaidSchema` + `WebOrderEvent`
  - `WebMenuModule`: `GET /web/menu` `@Public() Throttle(60/60s)`, expone solo subset del producto
  - `WebOrderTokenService`: HMAC-SHA256, formato `<base64url(payload)>.<base64url(sig)>`, payload `{sid, exp}`, TTL 24h, verify timing-safe + `expectedSaleId` match. Usa `WEB_ORDER_TOKEN_SECRET` (fallback `JWT_ACCESS_SECRET` en dev)
  - `WebOrdersService`: `create()` reusa `SalesService.create` (idempotency + promos + expandRecipe). `getPublic()` lee + proyecta. `markPaid()` audit `SALE_STATUS_CHANGED metadata.stage='customer-paid-claimed'`
  - `WebOrdersController` `@Public()`: `POST /web/orders` (Throttle 30/60s) + `GET /web/orders/:id?token=` (120/60s) + `POST /web/orders/:id/mark-paid?token=` (10/60s)
  - `SalesService.create`: removido lock FASE 5 que rechazaba WEB_*. Shift exigido solo para COUNTER; `cashierId`/`shiftId` quedan null en WEB_* hasta que cajero confirme pago
- [x] **7.B PosGateway WS** (`8577bf6`): namespace `/ws/pos`, room `pos.web-orders`, auth tri-modal idéntica a `KdsGateway`. Role gate `CashierAccess`. `emit()` para `web-order.created` y `web-order.customer-paid`. Hooks: `WebOrdersService.create` post-toPublicDto + `markPaid` post-audit
- [x] **7.C apps/web menú + carrito localStorage** (`37165ea`): deps `zod`, `zustand`. `next.config` rewrite `/api/* → :3001`. `features/catalog` con SSR fetch + `CatalogGrid` chips de categoría sticky + `ProductCard` + `ProductPickerModal` autocontenido. `features/cart` con zustand+persist (key `pos-tercos-web-cart`, partialize items, hydration flag), `CartButton` con badge + total + placeholder estable, `CartDrawer` slide-right
- [x] **7.D checkout 1-página + status poller + mark-paid** (`18c928c`):
  - `CheckoutForm`: toggle pickup/delivery, phone con prefijo locked +57 + 10 dígitos, validación inline, idempotency-key uuid v4, post-success → router.push success URL + clear cart
  - `OrderStatusPoller` hook: poll cada 5s, detiene en estados terminales, expone `{live, reconnecting, stopped}`
  - `OrderStatusView`: header tonal por status, `PaymentSection` solo en PENDIENTE_PAGO con input opcional reference + botón "Ya pagué"
  - `/checkout` y `/checkout/success/[id]` pages con `force-dynamic`
- [x] **7.E POS drawer pedidos web** (`858cb50`):
  - dep `socket.io-client ^4.8.1` para POS
  - `getAccessTokenServer()` agregado a `features/auth` (extra para WS handshake cross-origin del `/ws/pos`)
  - `useWebOrdersSocket`: socket.io-client → `/ws/pos` con `handshake.auth.token` desde SSR, dedupe + sort por createdAt asc, sale del state cuando status != PENDIENTE_PAGO o evento `web-order.cancelled`
  - `WebOrdersDrawer` slide-right con header (count + ConnectionDot live) + lista con badge "Cliente avisó pago" emerald (si `customerPaidAt` no null) o "Pendiente confirmar" amber + botón "Confirmar pago"
  - `ConfirmWebPaymentModal`: load full Sale on open (para ítems), método NEQUI default, doble validación digital con monto auto-precargado al total, llama `confirmPayment` del feature sales (mismo endpoint `POST /sales/:id/confirm-payment`)
  - `WebOrdersAction` (topbar wrapper): badge contador (amber pending / emerald si cliente avisó) + animate-pulse 1.5s al recibir nueva orden
  - PosTopbar acepta `webOrdersInitial` + `wsToken`; layout SSR fetcha en paralelo con user/shift

  **Decisiones tomadas en FASE 7 (no re-discutir):**
  - Token HMAC con TTL 24h. Siempre en URL (no localStorage del cliente). HMAC-SHA256 con `WEB_ORDER_TOKEN_SECRET` (fallback `JWT_ACCESS_SECRET` en dev).
  - Checkout 1-página con toggle (no multi-step) — UX simple por defecto.
  - Notificación POS: namespace nuevo `/ws/pos` + room `pos.web-orders` (separado del `/ws/kds` que es solo COCINERO). Auth tri-modal igual.
  - "Ya pagué" del cliente NO cambia status del sale — solo audit `SALE_STATUS_CHANGED metadata.stage='customer-paid-claimed'`. El cajero verifica manualmente vía POS y llama el endpoint de confirmPayment normal.
  - Web orders no exigen shift abierto al `create` — el shift se asocia recién en `confirmPayment` del cajero (que sí debe tener turno abierto).
  - Status poller cliente cada 5s (no SSE) — evita conexiones colgadas en pestañas inactivas y rate-limit lo permite (120/60s).
  - El POS usa el endpoint `/sales/:id/confirm-payment` existente para órdenes web (no se crea endpoint dedicado) — el modal precarga `amountReceived = total` y obliga doble validación.

### FASE 4 ajustes (sweep) · ✅ COMPLETADA (8 sub-sprints, 13 de 18 items)

Documento canónico: `fase4-ajustes-pendientes.md`. Particionada en 8 sub-sprints:

- [x] **4adj.A** (`4439647`) — 2.3 + 2.4: backend valida `Math.abs(total - sum(items.total)) <= max(1% total, $1000)` + `iva <= total` con mensajes claros.
- [x] **4adj.B** (`3801874`) — 2.1: ProductForm soporta direct-resale full (toggle + 4 campos required + edit lock + banner).
- [x] **4adj.C** (`bc77a6b`) — 2.2: migration `ingredient.lastUnitCost` + `confirm()` lo actualiza + domain puro `computeProductCost`/`computeComboCost` recursivo + endpoint `expandedCost` extendido devuelve `{kind, totals, components, totalCost}` + UI ProductsTable muestra costo de combos.
- [x] **4adj.D** (`813539f`) — 2.5 + 2.12: actions específicos `INVOICE_UPLOADED|CONFIRMED|REJECTED|CLONED` (en vez del genérico `INVENTORY_MOVEMENT_PURCHASE` con metadata.stage). cloneFrom rechaza source con 0 items. Bug colateral: `@UsePipes` a nivel método aplicaba ZodValidationPipe a `@CurrentUser` también — refactor a pipe inline en `@Body`.
- [x] **4adj.E** (`1c5a8cd`) — 2.10: DELETE /invoices/:id solo PENDING_REVIEW + storage.delete idempotente + audit `INVOICE_DELETED`. UI con DeleteDraftButton.
- [x] **4adj.F** (`10524ac`) — 2.7 + 2.8: `SupplierProductSchema` polimórfico + endpoint GET /suppliers/:id/products + UI /suppliers/[id] con secciones "Productos comprados" + "Últimas facturas".
- [x] **4adj.G** (`b01b8fb`) — 2.6 + 2.9 + 2.11: GET /inventory/movements con filtros `source_type`/`source_id`. GET /invoices/:id/photo (binary, AdminAccess). UI /invoices/[id] con sección "Movimientos generados" (CONFIRMED) + foto thumbnail. CreateStockableInline warning amber si unitPurchase ≠ row.unit.
- [x] **4adj.H** (`7ddffe2`) — 2.13 + 2.14 + 2.15: lib/margin-thresholds (centralized) + lib/format (formatCop, formatNumber, formatDate). EditDraftScreen drop doble fetch on-mount.
- [x] **2.16** (`fc0c9d3`) — sidebar con iconos lucide-react.

**Skipped (deuda menor documentada):**
- 2.17 — tests automatizados FASE 4 (esfuerzo grande, no v1; testing-guide manual es suficiente por ahora).

### FASE 11 — Cierre de caja + Anti-fraude · ✅ COMPLETADA (5 sub-sprints)

Particionada según `fase5e-y-pendientes.md` sec 3.6.

- [x] **11.A** (`162bd19`) — Backend `POST /shifts/:id/close`: valida ownership + status OPEN, calcula `expectedCash = openingCash + sum(sales CASH PAGADOS+)`, `difference = counted - expected`. Audit `SHIFT_CLOSED` con metadata. Si `|diff| >= $5.000` (DISCREPANCY_THRESHOLD_COP) → audit adicional `SHIFT_DISCREPANCY_DETECTED` con TODO marker para WhatsApp alert (FASE 9).
- [x] **11.B** (`0e0b05c`) — UI POS `CloseShiftModal` con Z-report preview (apertura + ventas CASH + breakdown por método) + counted input con diff live tonal. `CloseShiftAction` en topbar. Admin `/shifts` page con tabla histórica + diff coloring por threshold. AdminSidebar item "Turnos".
- [x] **11.C** (`fac3d25`) — `POST /approvals/pin` cambió de OnlyDueno a AdminAccess (cada user con rol cambia su propio PIN). UI POS `ChangePinAction` (modal con PIN doble input + confirm matching + 6 dígitos validation). Renderea solo si user.role ∈ {ADMIN_OPERATIVO, DUENO}. Audit con metadata.role.
- [x] **11.D** (`6abe877`) — Reporte de anomalías por cajero (2σ histórico personal). Métricas: `|difference|` + `voidCount` + `noSaleCount` (CASH_DRAWER_OPENED_NO_SALE en ventana del shift). Baseline = top 30 shifts excluyendo el más reciente; si <5 shifts → "no baseline". Flags si métrica > avg + 2σ. UI `/reports/anomalies` con cards de baseline + tabla por cajero.
- [x] **11.E** (`788717d`) — Reconciliación CSV (NEQUI_CSV | BANCOLOMBIA_CSV) **stateless** por ahora (persistencia en FASE 14). Parser CSV minimalista + greedy matching contra sales digitales por monto + fecha ±24h. Flags: `matched` / `unmatched_csv` (red flag) / `unmatched_sale`. UI `/reports/reconciliation` con file upload + selector source + tabla resultado tonal.

**Decisiones tomadas en FASE 11 (no re-discutir):**
- DISCREPANCY_THRESHOLD_COP = $5.000 (hardcoded por ahora; UI muestra warning visual cuando se supera).
- WhatsApp alert al detectar descuadre queda como TODO marker en código — wirea en FASE 9.
- Reconciliación NO persiste reportes en DB en este sprint — endpoint stateless. Tabla `payment_reconciliations` se diferirá hasta que el dueño quiera histórico (FASE 14 hardening prod).
- 2σ requiere ≥5 shifts de baseline — si hay menos, se marca como "Sin baseline" sin error. Razonable: necesitás histórico personal para detectar desviación personal.
- Greedy match en reconciliation prioriza primer match por orden (CSV asc, sale asc) — no el "mejor match" temporal. Aceptable para v1; FASE 14 puede sofisticar con scoring por proximidad.

### FASE 8 — Mapbox + validación 3km · ✅ COMPLETADA en `main` / ELIMINADA en v2

> **En v2 (`refactor/v2-reorientacion`) todo el código de Mapbox y delivery geográfico fue eliminado (commit `385635d`).** `apps/api/src/adapters/maps/` no existe, `GET /web/geocode` no existe, `WEB_DELIVERY` no existe.

Historial en `main` (commits `0a4b09a 417204d`): implementó `MapsProvider` interface + `MapboxMapsAdapter` + `WebGeoController` + validación 3km + autocomplete en web checkout.

### FASE 12 — Promociones avanzadas + Auto-pedido IA · ✅ COMPLETADA (5 sub-sprints)

Particionada en 2 lados: promociones (12.A-12.B) y auto-pedido IA (12.C-12.E).

- [x] **12.A** (`6c15d38`) — Motor de promociones extendido en `@pos-tercos/domain`:
  - `PromotionTypeKind = 'PERCENT_OFF' | 'BOGO' | 'FIXED_OFF' | 'COMBO_OFF'`.
  - `applyPromotion` con switch-by-type: PERCENT (pct sobre línea), FIXED (cap a lineSubtotal), BOGO (sets completos × unitPrice), COMBO (gating por `isCombo`).
  - **Cambio breaking de selección de ganador**: antes "mayor discountPct", ahora "mayor descuento ABSOLUTO en COP" (única forma justa de comparar pct vs fixed vs bogo).
  - `ApplyPromotionInput` ganó `quantity` + `isCombo`. Callers actualizados (api SalesService, pos totals.ts, api PromotionsService.loadActiveAt).
  - 11/11 tests unit (cubren los 4 tipos + mixed types). Tests excluidos del build TS, ad-hoc con `pnpm dlx tsx`. Vitest formal queda para FASE 14.

- [x] **12.B backend** (`18bada3`) — Schema + Zod superRefine:
  - Migration `20260504203249`: agrega `discount_fixed`, `bogo_buy_qty`, `bogo_get_qty` a `promotions`. `discount_pct` ahora NULL.
  - 4 CHECK constraints (`chk_promo_pct/fixed/bogo/combo`) que enforce per-type a nivel DB. Smoke verificado: 6 inválidos rechazados, 3 válidos aceptados.
  - `PromotionSchema` (wire) — discountPct/Fixed/bogo* nullable.
  - `CreatePromotionSchema.superRefine` — switch-by-type con `rejectField` helper para enforce que cada type tenga solo sus campos.
  - `UpdatePromotionSchema` — drops `discountPct`. Decisión: campos por-tipo son inmutables; para cambiarlos se desactiva la promo y se crea una nueva. Mantiene la invariante de tipo sin re-validar XOR.
  - `PromotionsService.loadActiveAt` y `toPromotionDto` mapean los 4 fields. Audit metadata cambió `discountPct` → `type`.
  - Fix incidental: `PromotionSchema.productIds.default([])` causaba variance (output type opcional). Removido `.default([])`.

- [x] **12.B UI** (`a770e67`) — Admin `/promotions`:
  - `apps/admin/src/features/promotions/`: api/client + PromotionsTable (badge tipo + descuento renderizado per-type) + PromotionForm (selector tipo + campos condicionales + 7 chips días + time pickers + multi-select productos) + PromotionDetail (read-only + desactivar).
  - Pages `/promotions`, `/promotions/new`, `/promotions/[id]`. Sidebar item "Promociones" (icon Tag) en sección Catálogo.

- [x] **12.C** (`44ba01b`) — Backend purchase-suggestions:
  - Migration `20260504210021`: model `PurchaseSuggestion` polimórfico (xor ingredient/product) + enum `PurchaseSuggestionStatus` (PENDING, EVALUATED, ACCEPTED, REJECTED, STALE).
  - CHECK polimórfico (xor ingredient_id/product_id coherente con entity_type) + `suggested_qty > 0`.
  - `PurchaseSuggestionsService.runScan(systemUserId)`: idempotente. Lista stockables activos con `thresholdMin > 0`, batch-load `lastUnitCost`, dedupe contra PENDING/EVALUATED activas, crea nuevas + marca STALE las que ya no están bajo threshold.
  - Algoritmo qty: refill a 2× threshold, `ceil(deficit_stock / conversion_factor)`, mínimo 1 (en `unit_purchase`).
  - `@Cron EVERY_HOUR` non-throwing.
  - Endpoints: `GET /purchase-suggestions[?status=&limit=]`, `GET /:id`, `POST /:id/accept`, `POST /:id/reject` (Admin/Dueño); `POST /admin/scan` (Dueño-only).
  - Audit actions nuevos: `PURCHASE_SUGGESTION_CREATED/EVALUATED/ACCEPTED/REJECTED/STALE`.
  - Smoke E2E (3 ingredientes test): bajo-threshold detectado, dedupe, stale auto, accept/reject + audit log correctos.

- [x] **12.D** (`626adbb`) — LLM evaluación de sugerencias:
  - `LLMProvider.evaluatePurchaseSuggestion(req)` agregado a interface + impls Anthropic (Haiku 4.5) y OpenAI (gpt-4o-mini). max_tokens=256.
  - `PURCHASE_SUGGESTION_SYSTEM` prompt en español, máx 3 frases, tono directo.
  - `buildPurchaseSuggestionUserPrompt(input)` arma contexto: item + stock + threshold + sugerencia + costo + últimas 10 compras (date · supplier · qty · $/unidad).
  - `PurchaseSuggestionsService.evaluate(id, userId)`: carga últimos 10 invoice_items CONFIRMED del stockable (con supplier name), llama LLM, escribe `llmRationale + llmModel + llmEvaluatedAt`, transición → EVALUATED.
  - `evaluateAllPending(userId)`: batch sobre PENDING, no-throw, retorna `{evaluated, failed}`.
  - Endpoints Dueño-only: `POST /:id/evaluate`, `POST /admin/evaluate-all-pending`.
  - Smoke real verificado contra Anthropic Haiku 4.5: rationale 468 chars en español, audit log con `metadata.modelUsed + historySize + rationaleLen`.

- [x] **12.E** (`2cdf7f6`) — Admin `/purchase-suggestions`:
  - `apps/admin/src/features/purchase-suggestions/`: api/client + SuggestionsTable (StatusBadge tonal + emoji 🌾/📦 + indicador 🤖 si fue evaluada) + SuggestionDetail (panel rationale IA re-evaluable + acciones aceptar/rechazar con nota) + RunActionsBar (scan manual + evaluar pendientes en batch).
  - Page `/purchase-suggestions` con tabs de filtro por status (Abiertas / Sin evaluar / Evaluadas / Aceptadas / Rechazadas / Vencidas / Todas).
  - Page `/purchase-suggestions/[id]` SSR.
  - Sidebar item "Sugerencias IA" (icono Sparkles) en sección Compras.

  **Decisiones tomadas en FASE 12 (no re-discutir):**
  - Selección ganadora pasó de "mayor pct" a "mayor descuento absoluto en COP" — única forma justa de comparar 4 types.
  - UpdatePromotion no permite cambiar campos per-tipo (inmutable). Para cambiarlos: desactivar + crear nueva. Evita re-validación XOR + audit más limpio.
  - CHECK constraints DB defensivos espejan Zod superRefine (no confiar solo en validación app).
  - Cron de auto-evaluación LLM **NO existe**: el LLM se llama solo on-demand por el Dueño (cuesta $$). El cron solo detecta low-stock + crea PENDING.
  - Algoritmo de qty: refill a 2× threshold con ceiling. Sin lógica de "comprar más por descuento por volumen" — eso lo evalúa el LLM y lo comenta en el rationale.
  - LLM con max_tokens=256 → ~$0.0001 por eval con Haiku 4.5. Aceptable para uso diario.
  - Conversión de unidades en el prompt: actualmente puede confundir al LLM (mezcla `unit_stock` y `unit_purchase` sin conversion factor explícito). TODO menor: clarificar el prompt, pero no bloqueante.

### FASE 9 — WhatsApp wa.me semi-automático · ✅ COMPLETADA en `main` / SUPERSEDIDA en v2

> **En la rama v2 (`refactor/v2-reorientacion`) esta FASE fue reemplazada por el flujo OpenWA automático (commit `e739ef2`). El código de wa.me ya NO existe en v2.** El historial a continuación es para referencia del trabajo en `main`.

Implementación en `main` (commits `ee4a9f3 1bba4ea 990c9a3 44ed21b`):
- Helper puro `@pos-tercos/domain/whatsapp/` con 16/16 tests (wa.me builders).
- Endpoint `POST /sales/:id/whatsapp-clicked` (audit-only) — **eliminado en v2**.
- POS drawer: botón "Aceptar y contactar" (wa.me) — **reemplazado en v2** por llamada a `POST /sales/:id/accept`.
- KDS Next.js abría wa.me al "Marcar listo" — **KDS Next.js eliminado en v2**.
- Web: botón "Ya pagué" removido en FASE 14.A.

**En v2:** ver sec 4.10 y sec 7.v2 para el flujo actual con OpenWA.

### FASE 13 — Reportes y Dashboard · ✅ COMPLETADA (5 sub-sprints)

- [x] **13.A** (`8707725`) — Backend `SalesReportsService` (nuevo) con 6 métodos:
  - `getSalesSummary(from, to, granularity)`: serie temporal por bucket (daily o hourly) + breakdowns por type y por method + totales (count, revenue, discount, voidCount, avgTicket). Filtra ventas pagadas via `paidAt` y excluye PENDIENTE_PAGO/CANCELADO_NO_PAGO/VOID.
  - `getTopProducts(from, to, limit)`: groupBy SaleItem.productId con costo y margen estimados. Costo recursivo: combo (sum components × lastUnitCost), directResale (lastUnitCost), receta (sum recipeEdges directos × lastUnitCost/conversionFactor con merma; subproducts no expandidos).
  - `getHourHeatmap(from, to)`: matriz 7×24 dow × hour count + revenue.
  - `getWhatsAppMetrics(from, to)`: cobertura por stage desde audit log `WHATSAPP_LINK_OPENED`. eligible accepted = todos los web sales; confirmed = los con `paidAt`; ready = los en LISTO_DESPACHO+. coverage = sales únicas alcanzadas / eligible.
  - `getSuggestionsMetrics(from, to)`: counts por status + acceptedEstTotal (suma estTotal de las ACCEPTED).
  - `getDashboardSummary()`: resumen del día con WoW% + conteo en vivo de pedidos pendientes / en cocina / listos / stock bajo / sugerencias pendientes.
  - 6 endpoints `AdminAccess` en `ReportsController` con `parseDateRange` (YYYY-MM-DD → Date local 00:00/23:59, default 7 días, heatmap 30 días).
  - 7 schemas nuevos en `packages/types/reports.ts`.

- [x] **13.B** (`1bfc4fc`) — Dashboard home `/`:
  - 4 stat cards grandes (revenue + WoW%, ventas, pedidos web por aceptar, stock crítico).
  - 3 small cards tonales (en cocina blue, listos emerald, sugerencias purple).
  - Grid 2-cols con 5 links a reportes detalle.

- [x] **13.C** (`02cccba`) — UI `/reports/sales`:
  - `RangeFilter` reutilizable con presets (Hoy/7d/30d/90d) + date pickers + toggle granularity (daily/hourly). URL search params como fuente de verdad — router.push y SSR refetch.
  - `SalesSummaryView`: 4 stat cards (Revenue / Ventas / Ticket promedio / Anuladas) + gráfica horizontal de barras por bucket (sin lib externa, divs con width%) + 2 BreakdownTable (por tipo + por método) con count, revenue absoluto y % del total.

- [x] **13.D** (`806d55a`) — UI `/reports/products`:
  - `TopProductsTable`: ranking + name + qty + revenue + barra distribución + costo/margen/% margen estimados.
  - Margen colorizado: ≥50% emerald, ≥30% blue, ≥15% amber, <15% red, null gray. Footer informativo sobre limitaciones del cálculo.

- [x] **13.E** (`b2ffa61`) — UI `/reports/operations`:
  - `WhatsAppMetricsCard`: 3 progress bars por stage con cobertura % + reached/eligible + hint inline. Tone ≥80% emerald, ≥50% amber, <50% red.
  - `SuggestionsMetricsCard`: 5 pills por status + tarjeta destacada `acceptedEstTotal` en COP.
  - `HourHeatmap`: matriz 7×24 con cells coloreadas (interpolación RGB lineal blue-50 → blue-700 por ratio del pico). Tooltip muestra revenue. Sin lib externa.
  - Sidebar: nueva sección "Reportes" (Ventas/Productos/Operación/Anomalías/Reconciliación). Caja queda solo con Turnos.

  **Decisiones tomadas en FASE 13 (no re-discutir):**
  - Bucketization usa `paidAt` (no `createdAt`) para que el revenue caiga al día/hora del pago, no de la creación. Sales `PENDIENTE_PAGO` no aparecen en summary.
  - Costo de producto con receta es **aproximación** (subproducts no expandidos). El dueño aceptó la simplificación; expansión recursiva queda para FASE 14 si se vuelve relevante.
  - Sin libs de gráficas (recharts/victory). Barras y heatmap renderizados con divs/CSS para minimizar bundle. Cambiar después si el negocio pide funcionalidades complejas (zoom, drill-down).
  - Cobertura WhatsApp se mide en sales **únicas** con click registrado, no en total de clicks (para no inflar % si el cajero hace doble click).
  - WoW% se calcula contra el "mismo día de la semana pasada" (not 7-day rolling). Es lo que un dueño de restaurante intuitivamente compara.

### FASE 14 — RRHH + persistencia + Vitest + cleanup · ✅ COMPLETADA (5 sub-sprints)

- [x] **14.A** (`d30f83a`) — Cleanup deprecated wa.me:
  - `PublicWebOrderSchema`: drop `customerPaidAt` (siempre fue derivado del audit log, nunca DB column).
  - `MarkPaidSchema` + tipo `MarkPaid`: removidos.
  - `WebOrderEventNameEnum`: drop `web-order.customer-paid` (queda `created` y `cancelled`).
  - Backend: `WebOrdersController.markPaid` removido. Service drop `markPaid`/`readCustomerPaidAt`. AuditService + Logger no usados removidos. `buildPaymentInstructions` cambia footer a "Te vamos a contactar por WhatsApp".
  - Web: `api/mark-paid.ts` eliminado, exports actualizados.
  - POS: `lib/project.ts` drop `customerPaidAt: null`. `useWebOrdersSocket` drop subscription a `web-order.customer-paid`. `WebOrdersAction` drop `claimed` count y badge emerald conditional. `ConfirmWebPaymentModal` drop bloque "Cliente declaró pago" → "Verificá el comprobante en WhatsApp antes de confirmar".

- [x] **14.B** (`6302fca`) — Schema RRHH + endpoints:
  - Migration `20260504220000`: model `WorkerAttendance` (userId + checkIn + checkOut nullable + hoursWorked Decimal calculado + notes; CHECK checkOut > checkIn, hoursWorked >= 0); model `WorkerCommission` (userId + type enum + percent / fixedAmount + appliedAt + notes; CHECK per-type defensivos); enum `WorkerCommissionType` (PERCENT_OF_SHIFT | FIXED_PER_SALE).
  - Migración escrita a mano (Docker abajo durante el sprint). Aplicar con `pnpm prisma migrate deploy`.
  - `packages/types/workers.ts`: schemas DTO + `CheckIn` + `CheckOut` + `CreateCommission` con superRefine per-type + `PayrollPeriodEntry` + `PayrollPeriodReport`.
  - `WorkersService`: `checkIn` (rechaza si turno abierto), `checkOut` (calcula hoursWorked decimal), `createCommission` (siempre fila nueva, histórico inmutable), `getActiveCommission(userId, at)` (la más reciente con appliedAt <= at), `getPayrollPeriod` (agrupa por user con totalHours, attendanceDays, activeCommission, estimatedCommission).
  - Endpoints `AdminAccess`: `GET /workers/users` (candidatos), `GET /workers/attendance`, `POST /workers/:userId/check-in`, `POST /workers/attendance/:id/check-out`, `GET /workers/commissions`, `POST /workers/:userId/commission`, `GET /workers/payroll-period`.
  - Audit actions nuevos: `WORKER_CHECK_IN`, `WORKER_CHECK_OUT`, `WORKER_COMMISSION_CREATED`.

- [x] **14.C** (`a86541f`) — UI admin `/workers`:
  - `apps/admin/src/features/workers/`: api/client + WorkerOption type + AttendanceTable + CheckInForm + CommissionsList (form + tabla con TypeBadge tonal + footer "histórico inmutable") + PayrollPeriodTable (3 stat cards + tabla por trabajador con activeCommission + estimatedCommission emerald si >0).
  - Pages: `/workers` redirect, `/workers/attendance` (form + filtro Todos/Abiertos), `/workers/commissions`, `/workers/payroll` (RangeFilter default 14 días).
  - Sidebar: nueva sección "RRHH" con 3 items (UserCheck, Coins, Clock).

- [x] **14.D** (`13e0d67`) — Persistencia de reconciliation reports:
  - Migration `20260504220500`: model `PaymentReconciliation` (source, periodFrom/To strings, counts, reportJson snapshot, importedById, createdAt). Indexes (createdAt DESC) y (source, createdAt DESC). Inmutable.
  - `SavedReconciliation` + `SavedReconciliationDetail` schemas.
  - `ReconciliationService`: `saveReport` (audit `RECONCILIATION_IMPORTED`), `listSaved`, `getSavedDetail` (Zod-parse del JSON para integridad).
  - Endpoints `OnlyDueno`: `POST .../import?save=true` ahora persiste, `GET .../history`, `GET .../history/:id`.
  - UI: ReconciliationView agrega checkbox "Guardar en historial" (default on) + router.refresh post-save. Page `/reports/reconciliation` muestra 2 secciones (importar + histórico). Page `/reports/reconciliation/history/[id]` para detalle.

- [x] **14.E** (`2ead261`) — Vitest formal + costo TopProducts recursivo:
  - Vitest agregado a `@pos-tercos/domain` (^3.0.5) + vitest.config.ts.
  - 27 tests migrados de runner manual a describe/it/expect: 11 promotions + 16 wa.me. `pnpm -F @pos-tercos/domain test` → 27/27 pass.
  - `SalesReportsService.getTopProducts` reemplaza el cálculo inline aproximado por `RecipesService.expandedCost(productId)` que expande subproducts via `expandRecipe` + `computeProductCost`/`computeComboCost`. Trade-off N+1 (≤100 productos, admin-only).
  - ReportsModule importa RecipesModule.

  **Decisiones tomadas en FASE 14 (no re-discutir):**
  - Comisiones: histórico **inmutable** — un cambio crea nueva fila, jamás update. La vigente se calcula con `appliedAt <= ahora`. Permite auditar comisiones pasadas sin perder info.
  - Migration de RRHH y de reconciliations escritas a mano por Docker abajo durante el sprint. Cuando vuelva el server: `prisma migrate deploy` aplica ambas. Schema y SQL espejan estructura que `prisma migrate dev` generaría.
  - `payment_reconciliations.report_json` guarda el `ReconciliationReport` completo (incluyendo todas las rows). En grandes volúmenes esto crece — para v1 está bien; en hardening de FASE 15 evaluar normalizar a tabla hija.
  - TopProducts ahora hace N+1 queries pero es admin-only. Si se vuelve hot: pre-cargar TODOS los grafos en memoria una vez al arrancar el endpoint.
  - Reconciliation guardar es opt-in (default checked) — el dueño puede desactivar para tests sin contaminar histórico.

### FASE 15 — Hardening + Storage R2 + Print Agent + PWA + Deploy · ✅ COMPLETADA (5 sub-sprints + docs)

- [x] **15.A** (`e88b464`) — Hardening backend:
  - `buildDiscrepancyAlertLink()` puro en `@pos-tercos/domain` con 3 tests Vitest. Cuando se detecta `SHIFT_DISCREPANCY_DETECTED`, se construye wa.me URL al Dueño (env `OWNER_WHATSAPP_PHONE`) y se persiste en `audit.metadata.whatsappAlertUrl` para click desde `/audit`. Cero costo.
  - `StorageProvider.listKeys()` agregado a la interface + implementado en `LocalFilesystemStorageAdapter` (readdir).
  - `InvoicesService.sweepOrphanInvoiceFiles()` con `@Cron(EVERY_WEEK)` + endpoint `POST /invoices/admin/sweep-orphans` (Dueño-only) para trigger manual. Limpia archivos en storage no referenciados por ninguna invoice.
  - Doc fix: CLAUDE.md sec 4.8 R2StorageAdapter → FASE 15.B.

- [x] **15.B** (`949b0ed`) — `R2StorageAdapter` para producción:
  - Cloudflare R2 (S3-compatible) con `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`.
  - put/get/url/delete/listKeys implementados. Signed URLs TTL 1h o URL directa si `R2_PUBLIC_URL_BASE` (custom domain CF).
  - Factory lazy en `StorageModule`: `STORAGE_PROVIDER=r2` instancia el adapter (que valida vars en constructor); default `local`. Dev sigue funcionando sin tocar nada.
  - Keys idénticas en ambos adapters → no hay migration de datos al cutover local→R2.

- [x] **15.C** (`61b7e4e`) — ESC/POS + Print Agent:
  - `renderReceiptEscPos(receipt)` puro en `@pos-tercos/domain` retorna Buffer con secuencia ESC/POS para Epson TM-T20III (init, alignment, bold, double-height totals, partial cut). Latin1 encoding para acentos.
  - `DRAWER_KICK` constant para abrir cajón conectado al RJ-11.
  - 7 tests Vitest. Total domain: 37/37 pass.
  - Nuevo app `apps/print-agent`: HTTP server Node nativo en puerto **9120** (el código usa 9120 — `main.ts`; el 9100 original chocaba con Flutter DevTools). Endpoints `/print` (body `{escposBase64}` XOR `{receipt}`), `/drawer-open`, `/health`. Auth opcional `X-Agent-Secret`. Driver 4-modos (Windows spooler / USB libusb / device file / dump a disco en dev).
  - `EscPosPrinterAdapter` + `EscPosCashDrawerAdapter` en `apps/api/src/adapters/`: POSTean al print-agent. Backup HTML del recibo persiste igual que LocalFs (sirve como fallback si agent caído).
  - Factory lazy en `PrinterModule` y `CashDrawerModule`: `PRINTER_PROVIDER=escpos` activa ambos. Default `local`.

- [x] **15.D** (`b682f88`) — PWA en POS (y en el antiguo KDS Next.js):
  - `manifest.json` standalone landscape, theme color azul (POS), íconos SVG inline.
  - Service worker minimalista: online-first con fallback `/offline.html`, stale-while-revalidate para `/_next/static/*`, no cachea `/api/*`, no toca POSTs.
  - **En v2:** el KDS Next.js fue eliminado; el KDS Flutter es nativo (no necesita PWA). Solo el POS mantiene la PWA.

- [x] **15.E** (`8a51792`) — Deploy checklist `deploy.md`:
  - §1 Backend Railway: build/start con `prisma migrate deploy` embebido. Lista completa de env vars agrupadas por dominio.
  - §2 Frontends Vercel: 5 proyectos con build commands monorepo-aware.
  - §3 Print Agent en Raspberry Pi: hardware, instalación, systemd unit, conectividad via Cloudflare Tunnel o Tailscale.
  - §4 DNS Cloudflare: 8 records con SSL Full (strict).
  - §5 Migrations en prod: las 4 pendientes que aplica el deploy.
  - §6 Smoke test post-deploy: 8 pasos end-to-end.
  - §7 Backup Postgres: GitHub Actions cron 2 AM Colombia → R2.

  **Decisiones tomadas en FASE 15 (no re-discutir):**
  - Storage adapter selection lazy via factory en module (no Conditional providers de Nest) — evita instanciar R2 en dev cuando faltan env vars.
  - Print Agent es app separada (Node nativo, sin Nest) — corre en hardware modesto (Raspberry Pi 4 2GB), arranque instantáneo, sin overhead.
  - PRINTER_DEVICE default null → modo "dump a disco" para dev sin hardware. Cuando llegue la impresora, el dueño edita systemd para apuntar a `/dev/usb/lp0`.
  - HTML backup del recibo se mantiene aún con ESC/POS — sirve como fallback "imprimir desde browser" si el agent está caído. Costo: doble disk I/O por print, irrelevante.
  - Theme colors PWA: azul para POS (sigue admin). KDS Flutter ya no tiene PWA (es nativa).
  - Refresh JWT en KDS WS deferido a post-launch — token TTL 15min, tab reload trae fresco. Aceptable para 1 turno por día. Si en operación se vuelve fricción, agregar al hardening post-v1.
  - Migrations pendientes (4) NO se aplican en sesión local (Docker estaba abajo). Se aplican en prod via `prisma migrate deploy` que está en el start command de Railway — automático.

### Pendientes — FASE 10 (DESCARTADA en v2)

- **FASE 10** — Repartidor (DESCARTADA). `apps/repa` fue eliminado. El sistema solo soporta COUNTER y WEB_PICKUP. No hay planes de delivery propio para v1.

---

## 9. Skills Claude Code instaladas

Project-scoped en `.claude/skills/`. Activan al reiniciar Claude Code.

| Skill | Cuándo invocarla |
|---|---|
| `ui-ux-pro-max` | Cualquier decisión de UI: design system, color, tipografía, layout, accesibilidad, refactor visual. |
| `vercel-react-best-practices` | Antes de mergear código React/Next.js: 70 reglas de performance Vercel. |
| `find-skills` | Si aparece necesidad de tooling y dudás si hay skill que la cubra. |

---

## 10. NO hacer sin preguntarme

- Cambiar el alcance de v1 (definido en `pos-spec.v1.md`).
- Borrar migraciones aplicadas en producción.
- Tocar variables de entorno de producción.
- Aplicar migraciones a Railway directamente sin revisar.
- Agregar dependencias nuevas pesadas (>50KB minified) sin justificar.
- Codear features completas sin partir en submódulos verificables.
- Usar APIs externas reales en dev (OpenWA real, R2 real) — siempre por mock primero.
- Cambiar el modelo polimórfico stockables (`StockableType`).
- Conflar `lastUnitCost` con `basePrice` en producto.
- Saltar el banner amber de coste/venta en `InvoiceItemRow`.
- Eliminar el trigger insert-only de `inventory_movements` o `audit_log`.

---

## 11. Convenciones de commit

- Convencional commits: `feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `test:`.
- Mensaje en español o inglés — consistencia dentro del commit.
- Body opcional con bullets de cambios concretos.
- Tests: jest unit en `apps/api` (cuando hay), supertest e2e para endpoints críticos. Vitest en frontend si aplica.

---

## 12. Cómo arrancar dev local

```bash
# Instalar dependencias
pnpm install

# Levantar Postgres local
docker compose up -d postgres

# Aplicar migraciones (si arrancás cold)
cd apps/api && pnpm prisma migrate deploy && cd ../..

# Seed inicial (5 users, password dev12345)
cd apps/api && pnpm prisma db seed && cd ../..

# Dev de todas las apps en paralelo (Next.js apps + API)
pnpm dev

# O solo API + Admin
pnpm -F @pos-tercos/api dev   # localhost:3001
pnpm -F @pos-tercos/admin dev # localhost:3004

# KDS Flutter (requiere Flutter SDK + emulador Android o device físico)
# cd apps/kds-flutter && flutter run

# Validar antes de cada commit
pnpm typecheck     # todos los packages TypeScript
pnpm lint          # eslint funcional (sin ignoreDuringBuilds)
```

**Users seed:**
- `dueno@dev.local` / `dev12345` (acceso total)
- `admin@dev.local` / `dev12345`
- `cajero@dev.local` / `dev12345`
- `cocinero@dev.local` / `dev12345`
- `atencion@dev.local` / `dev12345`

> En v2 no existe usuario `repartidor@dev.local` (rol REPARTIDOR eliminado del enum).

**OpenWA en dev:**
- Sin las vars `OPENWA_*`, el backend usa `MockWhatsAppAdapter` — loggea los mensajes a consola, no envía nada. Las transiciones de negocio funcionan igual.
- Para probar envío real: seguir `openwa-setup.md` y configurar `OPENWA_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID` en `apps/api/.env.local`.

---

## 13. Próxima tarea sugerida

**v1 lista para desplegar.** FASES 0-9 + 11-15 cerradas. Solo queda FASE 10 (repartidor propio) que está diferida hasta que el dueño quiera operar delivery in-house.

**Para inaugurar:** seguir `deploy.md` checklist completo:
1. Crear servicios en Railway (api + Postgres) y Vercel (5 frontends).
2. Configurar DNS Cloudflare con 8 records.
3. Comprar hardware: tablets POS/KDS, impresora Epson TM-T20III, cajón monedero, Raspberry Pi 4.
4. Setear todas las env vars (`deploy.md §1.2` y `§2.1`).
5. Aplicar migrations en prod (`prisma migrate deploy` corre en start command de Railway).
6. Smoke test 8 pasos (`deploy.md §6`).
7. Backup Postgres con GitHub Actions cron (`deploy.md §7`).

**Variables env críticas (v2):**
- API: `JWT_*`, `WEB_ORDER_TOKEN_SECRET`, `ANTHROPIC_API_KEY`, `STORAGE_PROVIDER=r2` + `R2_*`, `PRINTER_PROVIDER=escpos` + `PRINT_AGENT_URL/SECRET`, `OWNER_WHATSAPP_PHONE`, `BUSINESS_NAME`, `BUSINESS_ADDRESS_SHORT`, `PAYMENT_INSTRUCTIONS_NEQUI/TRANSFER`, `OPENWA_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID`.
- Frontends Next.js: `JWT_ACCESS_SECRET` (POS edge middleware), `API_INTERNAL_URL`, `NEXT_PUBLIC_API_WS_URL`.
- KDS Flutter: `API_BASE_URL`, `WS_URL` en `app_config.dart` (compiladas en el build).
- Print Agent (Pi): `PRINTER_DEVICE=/dev/usb/lp0`, `PRINT_AGENT_PORT=9120`, `PRINT_AGENT_SECRET` (matches API).
- **Eliminadas en v2:** `MAPBOX_TOKEN`, `RESTAURANT_LAT/LNG`, `DELIVERY_RADIUS_KM`, `NEXT_PUBLIC_MAPBOX_TOKEN`. (`NEXT_PUBLIC_BUSINESS_NAME` SIGUE viva en apps/web — layout y checkout la usan; `NEXT_PUBLIC_SITE_URL` también es de apps/web para SEO).

**Operación día a día (post-launch):**
- Backup automático nocturno (GH Actions → R2).
- Logs Railway + Vercel para debug.
- Audit log en `/audit` accesible solo para Dueño.
- Dashboard `/` admin: revenue del día + WoW% + pedidos pendientes + stock crítico.
- Sugerencias IA (`/purchase-suggestions`) — el cron horario detecta low-stock; el Dueño revisa, evalúa con IA si quiere y acepta/rechaza.
- WhatsApp automático vía OpenWA — el backend envía solo. Las instrucciones de pago salen al crear el pedido web; "pago recibido" se dispara en `confirmPayment`; "listo para retirar" lo dispara el cajero con "Marcar listo" (`POST /sales/:id/mark-ready` → `SalesService.markWebReady`). El cajero confirma el pago (`POST /sales/:id/confirm-payment`) cuando valida el comprobante.

**FASE 10 (repartidor): DESCARTADA.** No hay plans de delivery propio en v1.

---

## 14. Pendientes externos (snapshot 2026-05-04)

Documento canónico actualizado: `pendientes-externos-y-deploy.md`. Resumen ejecutivo:

| Item | Estado | Fase | Notas |
|---|---|---|---|
| `.env` local con secrets | ✅ | Hoy | `JWT_*`, `WEB_ORDER_TOKEN_SECRET` listos |
| PIN Admin Operativo dev (`654321`) | ✅ | Hoy | Dueño dev sigue en `123456`, cambiar opcional |
| Cron diario backup Postgres → `~/backups/tercos/` | ✅ | Hoy | 2 AM, gzip; verificar Full Disk Access para `cron` en macOS |
| OpenAI fallback (`OPENAI_API_KEY`) | ⏳ | FASE 4 (ya activa) | Recomendado cargar $5 USD para failover Anthropic |
| Cuenta Mapbox + token | ❌ ELIMINADO v2 | — | Delivery descartado; Mapbox ya no se usa |
| WhatsApp Meta WABA | ❌ DESCARTADO | — | Reemplazado por OpenWA self-hosted (sec 4.10) |
| OpenWA gateway self-hosted | ⏳ | v2 | Seguir `openwa-setup.md`. Requiere VPS o machine local + número WA separado |
| Cloudflare R2 bucket `pos-tercos-prod` | ✅ | FASE 15 | Account ID `7f706ea0b23a5d402bab2ef03602ce15`, Account API Token creado, credenciales en password manager |
| Railway backend | ⏸️ Pausado | FASE 15 | Crear servicios cuando arranque deploy. Eliminar los 5 servicios de prueba creados antes |
| Vercel frontends (Next.js apps) | ⏸️ Pausado | FASE 15 | Admin, POS, web, public-display. KDS Flutter va en Play Store o APK directo. |
| Dominio + DNS Cloudflare | ⏳ | FASE 15 | Recomendado: comprar `tercosburgers.co` en Cloudflare Registrar |
| Hardware local (impresora, cajón, tablet POS, tablet KDS Android, Pi) | ⏳ | FASE 15 | KDS ahora en tablet Android nativa (Flutter). ~$2.5M COP versión económica |
| Print Agent en Raspberry Pi | ⏳ | FASE 15 | Deploy systemd service tras hardware |
| DIAN factura electrónica | ❌ DESCARTADO v1 | — | No aplica hasta superar umbral DIAN o decisión de negocio |
| Pasarela pagos online (Wompi, MP) | ❌ DESCARTADO v1 | — | Flujo Nequi/transfer manual con verificación cajero alcanza |
