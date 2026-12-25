<div align="center">

<img src="public/icons/icon-192.png" width="88" height="88" alt="Racha" />

# Racha

### Tu diario de trading, en claro.

PWA mobile-first para registrar operaciones reales **una sola vez** y analizarlas desde varias cuentas que combinan sistemas R:R como un portafolio cuantitativo.
Next.js (App Router) · TypeScript · Tailwind CSS · Recharts · Supabase.

**La base arranca con 0 operaciones reales.** La cuenta demo solo se crea si pulsas el botón en `/cuentas` y sus datos quedan aislados de las cuentas reales.

</div>

---

## Arquitectura: Bitácora Maestra → Cuentas

| Nivel | Qué guarda | Dónde |
| --- | --- | --- |
| **Bitácora Maestra** | Cada operación real **una vez**, por usuario + Sistema (R:R) + Activo, con fecha, resultado, plan, etiqueta, notas y captura. | `trades` |
| **Sistemas operativos** | Tipos de operativa R:R (1:0.5, 1:0.75, 1:1…) y los activos que operan en cada uno, con su desplazamiento de jornada y orden intradía. | `systems` + `system_assets` |
| **Cuentas / Portafolios** | Capital base, riesgo por operación, interés compuesto, moneda y límites de drawdown. **No guardan operaciones.** | `portfolios` |
| **Reglas de cada Cuenta** | Pares `(system_id, asset_id)` que lee la cuenta y el interruptor `incluido_en_simulacion` para simular en vivo. | `portfolio_rules` |
| **Aislamiento demo** | `trades.es_demo` y `portfolios.es_demo`: las cuentas reales nunca leen operaciones demo y la cuenta demo solo lee datos demo. | columnas booleanas |

Una operación de `XAUUSD` en `Sistema 1:0.75` es un par distinto de `XAUUSD` en `Sistema 1:0.5`. El motor estadístico usa la clave `(system_id, asset_id)`, no solo el activo, así que ambos mundos conviven sin mezclarse.

**Editar o borrar una operación de la Bitácora recalcula todas las cuentas que lean su par. Eliminar una cuenta real borra sus reglas, nunca sus operaciones.** Solo la cuenta demo elimina sus propias operaciones demo al borrarse.

---

## Qué incluye

- **Tema Día / Noche en toda la app**
  - Botón rápido Sol / Luna en la cabecera (barra lateral en escritorio y cabecera en móvil; también en `/login`).
  - En `/ajustes` → **Apariencia**: Modo noche (oscuro), Modo día (claro) y Automático (sistema). El oscuro es el tema por defecto.
  - La preferencia vive en `localStorage` (`racha-theme`), se aplica con un script inline en `<head>` antes de la primera pintura (sin flash) y sincroniza `<html data-theme>`, `color-scheme`, `<meta name="theme-color">` y el estilo de barra de estado de iOS. El `ThemeProvider` escucha cambios del sistema y sincroniza entre pestañas.
  - Paleta semántica con variables CSS (`--racha-*` + `@theme inline` de Tailwind 4): fondos, tarjetas, bordes, textos y estados financieros (esmeralda / coral / dorado) adaptados a claro y oscuro. Los gráficos Recharts consumen las mismas variables.
- **`/bitacora` — Bitácora Maestra (nueva sección principal)**
  - Pestañas rápidas entre sistemas R:R y botón **Nuevo sistema R:R** (nombre automático `Sistema 1:<R:R>`; R:R único por usuario).
  - Activar/pausar un sistema completo: un sistema pausado no alimenta cuentas ni acepta nuevas operaciones, pero conserva su histórico.
  - Gestión de activos **por sistema**: añadir del catálogo, crear un símbolo nuevo, editar desplazamiento de jornada (mismo día / día siguiente) y orden intradía, o quitar el activo del sistema. Quitar un activo del sistema no borra las operaciones históricas.
  - Registro maestro del sistema seleccionado, con resumen (operaciones, R acumulado, acierto), últimas operaciones, badge `Demo`, editar y eliminar.
  - **Por defecto solo muestra operaciones reales** (`es_demo = false`). El interruptor explícito **«Incluir demo»** enseña también las operaciones de prueba, con su conteo, sin mezclarlas con las métricas reales.
- **Registro global «+ Registrar trade»**
  - Destino único: la Bitácora Maestra. No pide una cuenta.
  - Se elige **Sistema** (1:0.5 / 1:0.75 / los que crees) y **Activo** de los configurados en ese sistema.
  - Botones rápidos adaptados al sistema: `+0.5R` vs `−1R` para 1:0.5; `+0.75R` vs `−1R` para 1:0.75; el campo libre admite cualquier resultado.
  - Fecha operativa automática de Bogotá según el `desplazamiento_dia` del par, editable.
  - Muestra en vivo qué cuentas leerán el par al guardar.
  - Si un activo fue retirado del sistema, al editar una operación histórica se conserva como «activo histórico» para no cambiar en silencio el registro.
- **`/cuentas` — Cuentas / Portafolios**
  - Alta, edición y borrado con confirmación: nombre, capital, riesgo %, interés compuesto, moneda, drawdown diario/total y tipo estático/trailing.
  - **Matriz agrupada por Sistema R:R** con checkboxes por activo para marcar exactamente qué pares alimentan la cuenta. Se pueden combinar sistemas (p. ej. XAUUSD 1:0.75 + JP225 1:0.5 + el resto de 1:0.5).
  - Tarjetas con los pares asignados y su estado; badge `Demo` para la cuenta demo.
  - **Crear cuenta demo**: genera **120 operaciones demo** (60 por sistema base: 1:0.5 y 1:0.75; 4 por día hábil en 30 días) en la Bitácora Maestra y una cuenta demo que combina los 4 activos de ambos sistemas. Los datos demo quedan aislados por `es_demo`.
- **`/` — Panel**: selector de cuenta, chips del simulador por par Activo + Sistema R:R, KPIs, curva, salud de prop firm, ADN de la cuenta, pares de la cuenta y últimas operaciones.
- **`/analitica` — Análisis**: el mismo filtro por pares y chips en vivo alimentan salud, edge, curva diaria R/$, Sharpe/Sortino, desgloses, rachas y análisis de día siguiente. Incluye un **gráfico de barras mensual con Recharts** (esmeralda para meses ≥ 0R, coral para meses < 0R) con tooltip de mes, R, $ y total de operaciones.
- **`/calendario` — Calendario mensual**: cuadrícula de lunes a domingo con navegación entre meses, selector de cuenta activa y resumen del mes (Total R, Total $, días verdes vs. rojos y % de días ganadores). Cada día con operaciones se colorea según su resultado (verde, rojo o ámbar para 0R) y muestra R, $ y número de operaciones; al pulsar un día se despliega el listado exacto con activo, sistema R:R, resultado y notas. En móvil la barra inferior conserva 5 accesos (Ajustes sigue en el avatar de la cabecera).
- **`/historial` — Historial de la cuenta activa**: operaciones de la Bitácora que coinciden con sus pares activos, con sistema R:R visible, editar y eliminar.
- **`/ajustes` — Respaldo CSV y limpieza demo**: exporta las operaciones que alimentan la cuenta activa o todas las cuentas (cada cuenta filtrada por sus reglas). El CSV se genera en el navegador. Incluye el botón de emergencia **«Limpiar datos demo residuales»**, que borra en Supabase todas las operaciones `es_demo = true` y las cuentas demo, incluso si ya no existe su cuenta.
- **`/activos`** redirige a `/bitacora`: el catálogo de símbolos y su configuración operativa se gestionan ahora por Sistema R:R.
- PWA instalable, autenticación Supabase, RLS estricta por usuario, estados vacíos honestos y navegación 100% cliente con estado en memoria y mutaciones optimistas.

---

## Base de datos

Fuente de verdad para una **instalación nueva**: [`schema_supabase.sql`](schema_supabase.sql).

| Tabla | Campos clave |
| --- | --- |
| `portfolios` | `id`, `user_id`, `nombre`, `capital_base`, `riesgo_por_operacion`, `interes_compuesto`, `moneda`, `max_daily_dd_pct`, `max_total_dd_pct`, `tipo_dd_total`, `es_demo`, `created_at` |
| `assets` | `id`, `simbolo` (catálogo global de símbolos) |
| `systems` | `id`, `user_id`, `nombre`, `rr_objetivo numeric(8,3)`, `activo boolean`, `created_at`; único `(user_id, nombre)` y `(user_id, rr_objetivo)` |
| `system_assets` | `id`, `system_id`, `asset_id`, `desplazamiento_dia`, `orden_intradia`, `created_at`; único `(system_id, asset_id)` |
| `portfolio_rules` | `id`, `portfolio_id`, `system_id`, `asset_id`, `incluido_en_simulacion`, `created_at`; único `(portfolio_id, system_id, asset_id)` y FK compuesta a `system_assets(system_id, asset_id)` |
| `trades` | `id`, `user_id`, **`system_id`**, `asset_id`, `fecha_operativa`, `resultado_r`, `rr_planificado`, `etiqueta_ejecucion`, `notas`, `imagen_url`, `es_demo`, `created_at`. **Sin `portfolio_id`.** |

- **RLS activa** en todas las tablas. `systems`, `system_assets`, `portfolio_rules` y `trades` quedan aislados por `auth.uid()`; las reglas exigen que tanto la cuenta como el sistema sean del usuario. `assets` es un catálogo compartido de lectura/alta/edición para usuarios autenticados, sin `DELETE`.
- **Seed / bootstrap**: al ejecutar el esquema, para cada usuario existente y para cada usuario nuevo (trigger) se crean:
  - `Sistema 1:0.5` y `Sistema 1:0.75`, activos;
  - los 4 activos base en cada sistema: `XAUUSD (1, orden 1)`, `JP225 (1, orden 2)`, `HK50 (1, orden 3)`, `UK100 (0, orden 4)` (desplazamiento, orden intradía);
  - `Cuenta Principal` con las 4 reglas del `Sistema 1:0.5`, incluidas en simulación por defecto.
  - CERO operaciones reales.
- El `schema_supabase.sql` es idempotente en una instalación nueva y respeta sistemas/activos/reglas que el usuario haya personalizado.

### Migrar tu base de datos actual (sin perder tablas)

Si ya tienes Racha con operaciones, **no uses el esquema nuevo como si fuera una instalación vacía**. Ejecuta una vez:

[`supabase/migration_bitacora_maestra.sql`](supabase/migration_bitacora_maestra.sql)

Antes de ejecutarla, haz un backup en Supabase (Database → Backups o `pg_dump`). Todo el script corre en **una transacción**: si cualquier comprobación falla, se revierte completo y la base queda como estaba.

La migración:

1. Añade `es_demo` a `portfolios` y `trades`.
2. Crea `systems`, `system_assets` y `portfolio_rules` con RLS, permisos y triggers nuevos.
3. Crea los dos sistemas base con sus 4 activos para cada usuario y deja `Cuenta Principal` leyendo `Sistema 1:0.5` (sin re-activar reglas que ya estuvieran pausadas).
4. Asigna a **cada trade histórico** su `system_id` según el dueño del portafolio y el `rr_objetivo` del activo antiguo. Si había otros R:R (p. ej. 1:2), crea automáticamente su sistema con nombre `Sistema 1:<R:R>`.
5. Convierte cada `portfolio_assets` antiguo en una regla `portfolio_rules`, respetando `activo_en_simulacion` como `incluido_en_simulacion`.
6. Comprueba que **ningún trade quedó sin sistema**; solo entonces pone `system_id NOT NULL`, añade la FK, elimina `trades.portfolio_id` y crea las nuevas políticas de `trades`.
7. **No borra tablas ni operaciones**: `portfolio_assets` se conserva marcada como `LEGACY` (la app ya no la usa) y también se conservan las columnas antiguas de `assets` como evidencia (la app ya no las lee; `rr_objetivo` pierde el `NOT NULL` para permitir símbolos nuevos).

Después de migrar puedes ejecutar, si quieres, el parche opcional [`supabase/patch_demo_cleanup.sql`](supabase/patch_demo_cleanup.sql): añade un trigger que borra las operaciones `es_demo = true` del usuario en la misma transacción en que se elimina su cuenta demo (red de seguridad a nivel de base de datos; la app ya limpia y verifica por sí sola).

Limitación honesta: el modelo anterior guardaba el R:R en el activo, no en un sistema separado. Si un mismo usuario tenía dos sistemas con el mismo R:R, el histórico se asigna al sistema único con ese R:R que crea la migración; no se pierde ninguna operación.

### Migración verificada

El esquema nuevo, su re-ejecución idempotente, el bootstrap, las políticas RLS y la migración completa se probaron en un PostgreSQL efímero (PGlite) con un fixture que contenía: dos usuarios, dos cuentas para el primero, un activo extra con R:R 1:2, una regla pausada y operaciones en ambos modelos. Resultado: 4/4 trades conservados, `portfolio_id` eliminado, `system_id` rellenado, sistemas base + sistema extra 1:2 creados con sus activos, reglas migradas y RLS bloqueando escrituras ajenas. Esta prueba no toca tu proyecto alojado.

---

## Puesta en marcha

Requisitos: Node.js ≥ 20.9, npm y un proyecto Supabase.

```bash
npm install
cp .env.example .env.local   # añade NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev
```

1. Crea el proyecto en Supabase.
2. **Instalación nueva:** SQL Editor → New query → pega [`schema_supabase.sql`](schema_supabase.sql) completo → Run.
3. **¿Ya tenías datos?:** ejecuta en su lugar [`supabase/migration_bitacora_maestra.sql`](supabase/migration_bitacora_maestra.sql).
4. Crea tu usuario en Authentication → Users → Add user (Auto Confirm) o inicia sesión.
5. Abre la app, entra en **Bitácora** y registra tu primera operación; asígnale pares a tus cuentas en **Cuentas**.

La app no tiene pantalla de registro público: el acceso es solo para usuarios dados de alta en Supabase. Cada usuario nuevo recibe su espacio bootstrap automáticamente.

---

## Motor estadístico y filtrado

Archivo principal: [`src/lib/tradingAnalytics.ts`](src/lib/tradingAnalytics.ts). Funciones puras, deterministas, sin dependencias del navegador.

- **Universo**: solo operaciones cuyo par `(system_id, asset_id)` esté en `assets` (pares activos de la cuenta). `meta.excludedInactiveAssetTrades` informa las excluidas por pares pausados o sistemas inactivos.
- **Misma clave en todo el producto**: [`src/lib/portfolio/selection.ts`](src/lib/portfolio/selection.ts) contiene los selectores puros `selectPortfolioTrades`, `selectLogbookTrades`, `buildSimulationAssetsForRules`, `activePairKeysForPortfolio` y `assignedPairKeysForPortfolio`. Panel, Análisis, Calendario, Bitácora, Historial, CSV y WorkspaceProvider usan estas funciones; no hay filtros duplicados con criterios distintos.
- **Simulador en vivo**: `portfolio_rules.incluido_en_simulacion` se actualiza de forma optimista desde los chips de Panel y Análisis. Cada chip es un par Activo + Sistema R:R (p. ej. `XAUUSD 1:0,75`), no un activo suelto.
- **WorkspaceProvider** ([`src/components/providers/WorkspaceProvider.tsx`](src/components/providers/WorkspaceProvider.tsx)) carga en paralelo `portfolios`, `assets`, `systems`, `system_assets`, `portfolio_rules` y `trades` de la Bitácora. Deriva `portfolioTrades` (pares activos) y `assignedPortfolioTrades` (incluye pausados para informar exclusiones), todo con aislamiento `es_demo`.
- **Dinero y salud**: 1R = equity × riesgo si hay interés compuesto; si no, capital base × riesgo. Curva diaria en R y $, drawdown diario/total estático o trailing, Sharpe/Sortino anualizados con √252, percentiles y salud a la fecha de hoy en `America/Bogota`.
- **Orden canónico**: `fecha_operativa ↑`, `orden_intradia` del par ↑, `created_at ↑`, `id ↑`. El orden intradía ahora es propio del par en `system_assets`.

---

## Demo

`Crear cuenta demo con datos` (en `/cuentas`):

- capital 10.000 USD, riesgo 1 %, interés compuesto, drawdown 3 % diario / 8 % total trailing;
- crea **120 operaciones demo** en la Bitácora Maestra: **60 por cada sistema base** (1:0.5 y 1:0.75), 15 por cada uno de los 4 activos, en los últimos 30 días hábiles (2 por sistema y día), con 43 ganadoras / 17 perdedoras por sistema, slippage, días planos y rachas;
- la cuenta demo incluye los 8 pares de ambos sistemas;
- `trades.es_demo = true` y `portfolios.es_demo = true`: **ninguna cuenta real ve estos datos**, y la cuenta demo no ve operaciones reales;
- si falla cualquier paso se limpian las operaciones demo y la cuenta temporal;
- al eliminar la cuenta demo se eliminan **todas** las operaciones `es_demo = true` de Supabase (nunca las reales) y se comprueba que quedan en cero antes de borrar la cuenta; si la limpieza falla, la cuenta no se borra y el error se muestra en pantalla. La demo se reconoce por la bandera `es_demo` o por su nombre histórico;
- **«Limpiar datos demo residuales»** en `/ajustes` es la vía de emergencia: borra las operaciones `es_demo = true` y las cuentas demo que hayan quedado huérfanas, sin tocar nada real;
- una demo nueva limpia restos demo huérfanos antes de empezar.

El generador puro y sus pruebas están en [`src/lib/demo/demoPortfolio.ts`](src/lib/demo/demoPortfolio.ts) y [`tests/demoPortfolio.test.mjs`](tests/demoPortfolio.test.mjs).

---

## Estructura relevante

```text
schema_supabase.sql                         # Esquema nuevo completo (instalación nueva)
supabase/migration_bitacora_maestra.sql    # Migración segura desde el esquema anterior
supabase/patch_demo_cleanup.sql            # Parche opcional: trigger de limpieza demo atómica
src/
  types/trading.ts                          # Portfolio, System, SystemAsset, PortfolioRule, Trade
  lib/
    portfolio/selection.ts                  # Selectores por par (system_id, asset_id) + aislamiento demo
    tradingAnalytics.ts                     # Motor estadístico (clave compuesta sistema + activo)
    calendar.ts                             # Cuadrícula mensual, navegación y resumen puro del calendario
    demo/demoPortfolio.ts                   # Generador demo de ambos sistemas
    data/workspace.ts                       # Lecturas server-side equivalentes (RLS)
  components/
    providers/WorkspaceProvider.tsx         # Estado cliente + mutaciones optimistas + derivaciones por cuenta
    bitacora/LogbookView.tsx                # Sistemas, activos por sistema, registro maestro
    calendar/CalendarPageView.tsx           # Página /calendario: cabecera + selector de cuenta
    calendar/CalendarView.tsx               # Cuadrícula mensual, resumen y detalle del día
    analytics/MonthlyPerformanceChart.tsx   # Barras Recharts de rendimiento mensual (R/$/ops)
    settings/DemoDataCard.tsx               # Botón de emergencia «Limpiar datos demo residuales»
    portfolios/PortfoliosManager.tsx        # Cuentas + matriz de pares por sistema + demo
    simulation/SimulationAssetChips.tsx     # Chips de simulación por par
    trades/TradeFormDialog.tsx              # Alta/edición directa en la Bitácora Maestra
    dashboard/, analytics/, history/, settings/, layout/, ui/
  app/(app)/
    page.tsx                                # Panel
    bitacora/page.tsx                       # Bitácora
    calendario/page.tsx                     # Calendario
    cuentas/page.tsx                        # Cuentas
    analitica/page.tsx                      # Análisis
    historial/page.tsx                      # Historial
    ajustes/page.tsx                        # Ajustes
    activos/page.tsx                        # Redirección a /bitacora
tests/
  tradingAnalytics.test.mjs                 # Motor estadístico (compatibilidad + regresiones)
  portfolioSelection.test.mjs               # Pares, pausas, demo y mismo activo con dos R:R
  demoPortfolio.test.mjs                    # 120 trades demo en ambos sistemas
  calendar.test.mjs                         # Cuadrícula lunes-domingo, navegación y resumen mensual
  monthlyPerformance.test.mjs               # PnL mensual en $ y reconciliación con el motor
  csvExport.test.mjs                        # CSV (BOM, separador, fórmulas)
```

---

## Scripts y verificación

```bash
npm test          # 62 pruebas: motor, CSV, demo, selección por par, calendario, PnL mensual y tema
npm run typecheck # tsc --noEmit
npm run build     # build de producción Next.js 16
npm run dev       # desarrollo
npm run start     # servidor de producción
npm run icons     # regenerar iconos PWA
```

Estado verificado de esta evolución:

- `npm test` ✅ **62/62** (incluye 10 pruebas de tema: preferencia por defecto, resolución sistema/oscuro/claro, script anti-flash, `theme-color`, contraste ≥ 4.5:1 de la paleta clara y ausencia de colores fijos en las vistas).
- `npm run typecheck` ✅
- `npm run build` ✅ (rutas privadas estáticas `/`, `/bitacora`, `/calendario`, `/cuentas`, `/analitica`, `/historial`, `/ajustes`, `/activos`; `/login` se sirve dinámicamente).
- Revisión visual Día / Noche ✅ (escritorio 1440×1000 y móvil 390×844, sobre build de producción y datos demo locales): todas las vistas, modal de registro, tooltips y gráficos Recharts; sin desbordamiento horizontal y con el botón de tema visible en cada vista. Capturas: `docs/screenshots/tema-*.png`.
- Anti-flash ✅: con preferencia clara guardada, `<html data-theme="light">` y `<meta name="theme-color">` ya están aplicados en `document.readyState === "interactive"` (antes de la hidratación).
- SQL ✅ en PostgreSQL efímero: esquema nuevo + re-ejecución + bootstrap + RLS + migración de una base antigua con datos (ver arriba).

> Las capturas de `docs/screenshots` sin prefijo `tema-` pertenecen a fases anteriores de la interfaz y se conservan como histórico; la vista vigente es la descrita en este README. Las capturas `tema-*.png` documentan el selector Día / Noche (revisión local con datos demo).

---

## Seguridad, alcance y pendientes

- **RLS en todas las tablas nuevas** y defensa en profundidad con `REVOKE/GRANT`. Las funciones `security definer` de bootstrap tienen `search_path = ''` y ejecución revocada para `public/anon/authenticated`.
- **Sin `service_role` en el cliente**: login, carga y mutaciones usan la sesión del navegador.
- **Cuentas reales nunca borran trades**: al eliminar un portafolio solo se borran sus reglas (`ON DELETE CASCADE` sobre `portfolio_rules`). Las operaciones viven en `trades` con FK a usuario/sistema/activo.
- **`portfolio_rules` no puede apuntar a un par inexistente**: FK compuesta a `system_assets`, que se elimina en cascada si se quita el activo del sistema; las operaciones históricas permanecen porque `trades` no referencia `system_assets`.
- El catálogo global `assets` sigue siendo compartido y editable por usuarios autenticados (sin DELETE); si en el futuro el proyecto se abre a más usuarios y se quiere propiedad por usuario, habría que añadir `user_id`/rol y ajustar políticas. `systems` y `system_assets` ya son privados por usuario.
- La sincronización cuenta + reglas se hace con varias llamadas REST, no con una RPC transaccional: si falla a medias, la UI avisa, refresca del servidor y permite reintentar; el alta intenta revertir la cuenta creada. Para atomicidad total habría que mover esa operación a una función RPC.
- Pendientes fuera de esta evolución: subida de capturas a Storage (`imagen_url` y bucket ya preparados), importación CSV y cálculo del tamaño de posición.
