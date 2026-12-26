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
| **Bitácora Maestra** | Cada operación real **una vez**, por usuario + sesión configurada (Sistema R:R + Activo + Sesión), con fecha, resultado, plan, etiqueta, notas y captura. | `trades` |
| **Sistemas operativos** | Tipos de operativa R:R y las sesiones de cada activo, con su etiqueta (`Única`, `Noche (Asia)`…), desplazamiento de jornada y orden intradía. | `systems` + `system_assets` |
| **Cuentas / Portafolios** | Capital base, riesgo por operación, interés compuesto, moneda, límites de drawdown y configuración opcional Axi Select (fase, multiplicador y Profit Share). **No guardan operaciones.** | `portfolios` |
| **Reglas de cada Cuenta** | Sesiones (`system_asset_id`) que lee la cuenta y el interruptor `incluido_en_simulacion` para simular en vivo. | `portfolio_rules` |
| **Aislamiento demo** | `trades.es_demo` y `portfolios.es_demo`: las cuentas reales nunca leen operaciones demo y la cuenta demo solo lee datos demo. | columnas booleanas |

Una operación de `XAUUSD` en `Sistema 1:0.75` es distinta de `XAUUSD` en `Sistema 1:0.5`; y `JP225 · Noche (Asia)` (+1d) es distinta de `JP225 · Día (Europa/NY)` (0d) dentro del mismo sistema. `trades.system_asset_id` y `portfolio_rules.system_asset_id` apuntan a la fila concreta de `system_assets`: no hace falta inventar símbolos como `JP225_2`. El motor estadístico, los chips, el calendario y Montecarlo usan esa identidad, no solo el símbolo.

**Editar o borrar una operación de la Bitácora recalcula todas las cuentas que lean su sesión. Eliminar una cuenta real borra sus reglas, nunca sus operaciones.** Una sesión con trades no se puede borrar (FK `RESTRICT`): el historial nunca queda huérfano. Solo la cuenta demo elimina sus propias operaciones demo al borrarse.

---

## Qué incluye

- **Tema Día / Noche en toda la app**
  - Botón rápido Sol / Luna en la cabecera (barra lateral en escritorio y cabecera en móvil; también en `/login`) y acceso directo a **Ajustes** con engranaje junto a él en móvil.
  - En `/ajustes` → **Apariencia**: Modo noche (oscuro), Modo día (claro) y Automático (sistema). El oscuro es el tema por defecto.
  - La preferencia vive en `localStorage` (`racha-theme`), se aplica con un script inline en `<head>` antes de la primera pintura (sin flash) y sincroniza `<html data-theme>`, `color-scheme`, `<meta name="theme-color">` y el estilo de barra de estado de iOS. El `ThemeProvider` escucha cambios del sistema y sincroniza entre pestañas.
  - Paleta semántica con variables CSS (`--racha-*` + `@theme inline` de Tailwind 4): fondos, tarjetas, bordes, textos y estados financieros (esmeralda / coral / dorado) adaptados a claro y oscuro. Los gráficos Recharts consumen las mismas variables.
- **`/bitacora` — Bitácora Maestra (nueva sección principal)**
  - Pestañas rápidas entre sistemas R:R y botón **Nuevo sistema R:R** (nombre automático `Sistema 1:<R:R>`; R:R único por usuario).
  - Activar/pausar un sistema completo: un sistema pausado no alimenta cuentas ni acepta nuevas operaciones, pero conserva su histórico.
  - Gestión de activos y sesiones **por sistema**: añadir del catálogo (el mismo símbolo puede repetirse), crear un símbolo nuevo o editar la **Etiqueta de sesión** escribiéndola o eligiéndola entre `Única`, `Noche (Asia)`, `Día (Europa/NY)`, `Apertura`, `Noche` y `Día`, junto con su desplazamiento (mismo día / día siguiente) y orden intradía.
  - Renombrar una sesión conserva todos sus vínculos porque trades y reglas apuntan a `system_asset_id`. Una sesión sin operaciones se puede quitar (también se quitan sus reglas de cuenta); si tiene trades, la interfaz y la FK `RESTRICT` impiden borrarla para no perder el historial.
  - Registro maestro del sistema seleccionado, con resumen (operaciones, R acumulado, acierto), últimas operaciones, badge `Demo`, editar y eliminar.
  - **Por defecto solo muestra operaciones reales** (`es_demo = false`). El interruptor explícito **«Incluir demo»** enseña también las operaciones de prueba, con su conteo, sin mezclarlas con las métricas reales.
- **Registro global «+ Registrar trade»**
  - Destino único: la Bitácora Maestra. No pide una cuenta.
  - Se elige **Sistema** y **Activo + Sesión** de los configurados. Si JP225 tiene Noche y Día en ese sistema, aparecen botones separados `JP225 · Noche` y `JP225 · Día`.
  - Botones rápidos adaptados al sistema: `+0.5R` vs `−1R` para 1:0.5; `+0.75R` vs `−1R` para 1:0.75; el campo libre admite cualquier resultado.
  - Fecha operativa automática de Bogotá según la sesión elegida: Noche con +1d y Día con 0d, editable.
  - Muestra en vivo qué cuentas leerán esa sesión al guardar.
  - Al editar una operación se preselecciona su `system_asset_id` exacto. Si una sesión histórica ya no existe, la migración la reconstruye; la UI conserva una fila de respaldo y bloquea guardar hasta reconfigurarla, sin cambiar en silencio el registro.
- **`/cuentas` — Cuentas / Portafolios**
  - Alta, edición y borrado con confirmación: nombre, capital, riesgo %, interés compuesto, moneda, drawdown diario/total y tipo estático/trailing.
  - **Matriz agrupada por Sistema R:R** con checkboxes por activo + sesión para marcar exactamente qué sesiones alimentan la cuenta. Se pueden combinar sistemas y prender `JP225 · Noche` sin `JP225 · Día`.
  - Tarjetas con las sesiones asignadas precedidas de su etiqueta (p. ej. `JP225 · Noche (Asia)`) y su estado; badge `Demo` para la cuenta demo.
  - **Axi Select nativo**: interruptor «¿Es cuenta del programa Axi Select?», selector rápido de fase (`Seed`, `Incubation`, `Acceleration`, `Pro`, `Pro 500`, `Pro M` o `Personalizada`), multiplicador de asignación y Profit Share editables con vista previa instantánea. La insignia de la cuenta resume `Axi Select · Fase X (25x · 50%)`.
  - **Crear cuenta demo**: genera **120 operaciones demo** (60 por sistema base: 1:0.5 y 1:0.75; 4 por día hábil en 30 días) en la Bitácora Maestra y una cuenta demo que combina los 4 activos de ambos sistemas. Los datos demo quedan aislados por `es_demo`.
- **`/` — Panel**: selector de cuenta, chips del simulador por Activo + Sesión + Sistema R:R (ej. `JP225 · Noche (Asia)` y `JP225 · Día (Europa/NY)`), KPIs, curva, salud de prop firm, ADN de la cuenta, tarjeta de sesiones de la cuenta y últimas operaciones. En cuentas Axi Select muestra la insignia de fase y una tarjeta con PnL base, capital y PnL de asignación simulados y la **Ganancia Neta Retirable estimada**.
- **`/analitica` — Análisis**: los chips en vivo encienden o apagan cada sesión por separado y alimentan salud, edge, curva diaria R/$, Sharpe/Sortino, desgloses, rachas, análisis de día siguiente y Montecarlo. Incluye **desglose por activo y sesión** y un bloque comparativo **Sesión / Horario** (R neto, ops, días, acierto, expectativa, profit factor y mejor/peor R, agrupado por etiqueta + `desplazamiento_dia`), además del **gráfico de barras mensual con Recharts**.
- **`/fondeo` — Cuentas de Fondeo CFDs**: configurador totalmente editable con presets rápidos (Estándar 2 Fases 8%/5%, Clásico 10%/5%, 1 Fase 10% trailing y Personalizada): capital, sistema R:R, sesiones Activo + Sesión, riesgo por trade, interés compuesto, 1/2 fases o directo a fondeada, objetivos, días mínimos, DD diario y total estático/trailing, profit split, payout quincenal/mensual/a demanda y fee refund. Incluye **selector destacado de fecha de inicio del challenge** (historial, primer día de cada trimestre, ±1 mes, mes aleatorio y fecha manual) y **curva diaria interactiva de balance** con líneas de capital/objetivos/límite de DD total, hitos de aprobación/retiros/quema, tooltip con fecha, balance, DD y evento, y conmutador evaluación/completa. Además: veredicto, línea de tiempo de aprobación, detalle de quema (día, activo y DD alcanzado), tabla de retiros con resumen anual y buscador de riesgo óptimo (0,5 / 1 / 1,5 / 2 / 2,5 %). Disponible en la navegación lateral y en el menú móvil completo.
- **`/calendario` — Calendario mensual**: cuadrícula de lunes a domingo con navegación entre meses, selector de cuenta activa y resumen del mes (Total R, Total $, días verdes vs. rojos y % de días ganadores). Cada día con operaciones se colorea según su resultado (verde, rojo o ámbar para 0R) y muestra R, $ y número de operaciones; al pulsar un día se despliega el listado exacto con activo, sistema R:R, resultado y notas. En móvil la barra inferior conserva 5 accesos y Ajustes está siempre visible como botón con engranaje junto al selector de tema de la cabecera.
- **`/informes` — Informes visuales**: infografías de rendimiento diario, semanal (lunes a domingo) y mensual con navegación por período, botón «Actual / Último con datos», vista previa en R, en dinero o en ambos, y desglose por operación (diario) o por activo + sesión (semanal/mensual). En cuentas Axi Select la tarjeta principal y el pie de la infografía muestran el PnL de la cuenta base, el capital de asignación simulado, el PnL de asignación y la Ganancia Neta Retirable; si el período es negativo lo retirable es $0,00 y la pérdida queda en la cuenta base. Se calculan en el navegador con las operaciones y los ajustes de riesgo en vivo de la cuenta activa y se descargan como PNG nativo a 2×/3× con nombre descriptivo. En móvil, Informes y el resto de secciones están en el menú desplegable de la cabecera.
- **`/historial` — Historial de la cuenta activa**: operaciones de la Bitácora que coinciden con sus sesiones activas, con sistema R:R y sesión visibles, editar y eliminar.
- **`/ajustes` — Respaldo CSV y limpieza demo**: exporta las operaciones que alimentan la cuenta activa o todas las cuentas (cada cuenta filtrada por sus reglas). El CSV se genera en el navegador. Incluye el botón de emergencia **«Limpiar datos demo residuales»**, que borra en Supabase todas las operaciones `es_demo = true` y las cuentas demo, incluso si ya no existe su cuenta.
- **`/activos`** redirige a `/bitacora`: el catálogo de símbolos y su configuración operativa se gestionan ahora por Sistema R:R.
- PWA instalable, autenticación Supabase, RLS estricta por usuario, estados vacíos honestos y navegación 100% cliente con estado en memoria y mutaciones optimistas.

---

## Base de datos

Fuente de verdad para una **instalación nueva**: [`schema_supabase.sql`](schema_supabase.sql).

| Tabla | Campos clave |
| --- | --- |
| `portfolios` | `id`, `user_id`, `nombre`, `capital_base`, `riesgo_por_operacion`, `interes_compuesto`, `moneda`, `max_daily_dd_pct`, `max_total_dd_pct`, `tipo_dd_total`, `es_demo`, `fecha_inicio`, `es_axi_select`, `axi_fase`, `axi_multiplicador`, `axi_profit_share`, `created_at` |
| `assets` | `id`, `simbolo` (catálogo global de símbolos) |
| `systems` | `id`, `user_id`, `nombre`, `rr_objetivo numeric(8,3)`, `activo boolean`, `created_at`; único `(user_id, nombre)` y `(user_id, rr_objetivo)` |
| `system_assets` | `id`, `system_id`, `asset_id`, **`sesion`** (default `Única`, 1–60 caracteres, sin espacios extremos), `desplazamiento_dia`, `orden_intradia`, `created_at`; único `(system_id, asset_id, sesion)` |
| `portfolio_rules` | `id`, `portfolio_id`, `system_id`, `asset_id`, **`system_asset_id`**, `incluido_en_simulacion`, `created_at`; único `(portfolio_id, system_asset_id)` y FK `system_asset_id → system_assets(id)` con `ON DELETE CASCADE` |
| `trades` | `id`, `user_id`, `system_id`, `asset_id`, **`system_asset_id`**, `fecha_operativa`, `resultado_r`, `rr_planificado`, `etiqueta_ejecucion`, `notas`, `imagen_url`, `es_demo`, `created_at`. **Sin `portfolio_id`.** FK `system_asset_id → system_assets(id)` con `ON DELETE RESTRICT`. |

- **RLS activa** en todas las tablas. `systems`, `system_assets`, `portfolio_rules` y `trades` quedan aislados por `auth.uid()`; las reglas exigen que tanto la cuenta como el sistema sean del usuario. `assets` es un catálogo compartido de lectura/alta/edición para usuarios autenticados, sin `DELETE`.
- **Seed / bootstrap**: al ejecutar el esquema, para cada usuario existente y para cada usuario nuevo (trigger) se crean:
  - `Sistema 1:0.5` y `Sistema 1:0.75`, activos;
  - los 4 activos base en cada sistema, todos con sesión `Única`: `XAUUSD (1, orden 1)`, `JP225 (1, orden 2)`, `HK50 (1, orden 3)`, `UK100 (0, orden 4)` (desplazamiento, orden intradía);
  - `Cuenta Principal` con las 4 reglas del `Sistema 1:0.5`, incluidas en simulación por defecto.
  - CERO operaciones reales.
- El `schema_supabase.sql` es idempotente en una instalación nueva y respeta sistemas/activos/reglas que el usuario haya personalizado.

### Migrar una base de Bitácora Maestra actual a multi-sesión

Si tu proyecto ya usa el modelo de Bitácora Maestra (`systems`, `system_assets`, `portfolio_rules` y `trades`), ejecuta en el SQL Editor de Supabase el bloque completo de [`supabase/migration_multi_sesion.sql`](supabase/migration_multi_sesion.sql), **una vez por entorno** (puede repetirse sin efectos adicionales).

1. Añade `sesion` a `system_assets` con default `Única` y sustituye `UNIQUE(system_id, asset_id)` por `UNIQUE(system_id, asset_id, sesion)`.
2. Añade `system_asset_id` a `trades` y `portfolio_rules` y rellena cada fila con su configuración actual.
3. Si existían trades históricos de una configuración retirada en el pasado, recrea una configuración `Única` mínima (offset 0, orden 0) para que ningún trade o regla quede sin vínculo.
4. Valida que no falte ningún vínculo y que sistema/activo coincidan antes de aplicar `NOT NULL` y las nuevas FK; si algo no cuadra, lanza excepción y revierte toda la transacción, sin borrar datos.
5. `portfolio_rules.system_asset_id` usa `ON DELETE CASCADE` (quitar una sesión sin trades limpia sus reglas); `trades.system_asset_id` usa `ON DELETE RESTRICT` (una sesión con historial no se borra). Conserva `incluido_en_simulacion`, fechas, resultados, R:R y todas las cuentas.

La migración es **idempotente**: en una segunda ejecución no modifica filas, no cambia sesiones ya creadas y no duplica configuraciones, reglas ni trades. Verificado en PGlite con un fixture de 5 trades, 4 reglas, una configuración huérfana y una segunda sesión Noche/Día creada después: se conservaron 5/5 trades y 4/4 reglas, la huérfana se recuperó y la reejecución dejó los mismos datos.

### Fecha de inicio operativa por cuenta

Cada fila de `portfolios` tiene una columna opcional `fecha_inicio date` (nullable, por defecto `NULL`). En una base existente ejecuta una vez [`supabase/migration_fecha_inicio.sql`](supabase/migration_fecha_inicio.sql): es idempotente (`ADD COLUMN IF NOT EXISTS`) y no borra ni modifica operaciones. Para instalaciones nuevas la columna ya viene en `schema_supabase.sql`.

Cuando una cuenta tiene `fecha_inicio`, todos los selectores y el motor consideran solo operaciones con `fecha_operativa >= fecha_inicio` (el día indicado es inclusivo). El corte aplica a Panel, Salud de Cuenta, Calendario, Análisis de Cuenta, Montecarlo y Reporte Mensual; `meta.excludedBeforeStartTrades` informa cuántas quedaron fuera. Los trades anteriores **siguen intactos** en la Bitácora Maestra: la Bitácora y el Comparador de Sistemas los muestran (la Bitácora ofrece un filtro opcional para ocultarlos). Se configura en **Cuentas** con «Contar operaciones desde (Fecha de inicio)», «Desde hoy» o «Todo el historial (Sin corte)», y el Panel muestra una insignia con acceso rápido para ajustar o quitar el corte.

### Axi Select

Cada cuenta puede marcarse como parte del programa Axi Select. La ficha guarda `axi_fase`, `axi_multiplicador` (p. ej. 25 = 25x) y `axi_profit_share` como fracción (0.50 = 50 %). La proyección es: **capital de asignación = capital base × multiplicador**, **PnL de asignación = PnL de la cuenta base × multiplicador** y **Ganancia Neta Retirable = PnL de asignación × Profit Share**, únicamente cuando el PnL neto es positivo. Si el período cierra en negativo, la pérdida se queda en la cuenta base y lo retirable es $0,00; el PnL de asignación se muestra solo como referencia simulada.

En una base existente ejecuta una vez [`supabase/migration_axi_select.sql`](supabase/migration_axi_select.sql): usa `ADD COLUMN IF NOT EXISTS`, no borra ni reescribe datos y es reejecutable. Las cuentas existentes quedan con `es_axi_select = false` y los valores neutros por defecto. Para instalaciones nuevas las columnas ya están en `schema_supabase.sql`. Validada en PGlite ejecutándola dos veces: conserva la fila existente, acepta la configuración Axi y hace cumplir los `CHECK` de multiplicador y Profit Share. El cálculo puro vive en [`src/lib/axiSelect.ts`](src/lib/axiSelect.ts) y se comparte entre Panel, la infografía PNG de Informes y el Reporte Ejecutivo mensual (PDF).

### Cuentas de Fondeo CFDs (`/fondeo`)

Módulo dedicado que **no necesita migraciones ni escribe en Supabase**: lee los trades reales de la Bitácora Maestra y los rejuega en tu navegador. La configuración vive solo en la vista; cambiarla no modifica tus cuentas ni tus operaciones.

- **Configurador**: presets orientativos «Estándar 2 Fases 8% / 5%», «Clásico 10% / 5%», «1 Fase 10% trailing» y «Personalizada». Todos los campos son editables: capital, sistema R:R, checkboxes de Activo + Sesión (identidad `system_asset_id`), riesgo por trade, interés compuesto, fases (1, 2 o directo a fondeada), objetivos y días mínimos por fase, drawdown diario y total (estático o trailing), profit split, frecuencia de payout (quincenal cada 14 días, mensual cada 30 o a demanda al alcanzar X %), reembolso de matrícula y fecha de inicio inclusiva. Editar una regla marca el preset como «Personalizada»; aplicar un preset conserva capital, sistema, activos, riesgo, fee y fecha.
- **Fecha de inicio del challenge**: control destacado en la parte superior del configurador, por encima del capital. Acepta fecha manual y atajos de un clic: «Inicio del historial» (primer día con trades de la selección actual), primer día de cada trimestre disponible (ene / abr / jul / oct agrupados por año), −1 mes / +1 mes (suma de meses naturales sin desbordar: 31 ene + 1 mes → 28/29 feb) y «Mes aleatorio» (elige otro mes dentro del rango conservando el día del ancla). El filtro del motor es inclusivo: `fecha_operativa >= startDate`; las fechas inválidas o sin trades se informan en la validación y en el resumen de operaciones.
- **Filtro y orden** ([`src/lib/propFirmSimulator.ts`](src/lib/propFirmSimulator.ts)): solo trades reales (`es_demo = false`) del sistema elegido, de las sesiones marcadas y con `fecha_operativa >= inicio`. Rejuego canónico: fecha, orden intradía del par, `created_at`, `id`.
- **Dinero y riesgo**: cada trade produce `resultado_r × riesgo_en_$`. Sin compuesto el riesgo es `riesgo % × capital inicial de la etapa`; con compuesto, `riesgo % × equity inmediatamente anterior`. Un 0R no mueve el balance.
- **Drawdown**: la pérdida diaria se mide contra el equity del inicio del día operativo; la total es estática (suelo en el capital inicial de la etapa) o trailing (sobre el máximo equity de la etapa). Se comprueba tras cada operación: si se toca, la cuenta se quema en el acto, se guarda fecha, activo, día de la fase y drawdown alcanzado, y no se procesan más trades.
- **Fases**: cada fase empieza en el capital inicial; al pasar a fondeada también se reinicia (la ganancia de la evaluación no se arrastra). Se aprueba al cierre de un día operativo si el equity alcanza el objetivo y ya se cumplieron los días mínimos. «Día operativo» = fecha con al menos una operación de la selección.
- **Payouts**: los cortes programados vencen por calendario desde el inicio de la fondeada y se liquidan al cierre del primer día operativo que alcanza la fecha; «a demanda» se liquida al cierre del primer día con la ganancia objetivo. Solo se cobra si el balance supera el capital inicial; un ciclo en pérdidas o plano no paga y la pérdida se arrastra (la siguiente ganancia pagadera se mide contra el capital inicial). Después de cada retiro, balance y trailing vuelven al capital inicial. El profit split se aplica a la ganancia bruta y el fee se suma una sola vez al primer retiro.
- **Timeline diaria y gráfica**: `simulatePropFirm` devuelve `timeline`, un punto por día operativo con `balance` de cierre, `stage` (`fase-1`, `fase-2`, `fondeada` o `quemada`), `evaluation` y `phaseNumber`, los peores drawdowns diario/total del día, `totalLossFloor` (piso de DD total vigente, que sigue al máximo si es trailing), número de operaciones y `events` (`fase-aprobada`, `payout` o `quema`). En el día de aprobación el cierre es el de la fase aprobada (el reinicio al capital se aplica al abrir el siguiente día); en un día de retiro el cierre ya es el capital reiniciado. La curva Recharts, justo debajo de la línea de tiempo, dibuja el balance, líneas de referencia de capital inicial, objetivos Fase 1/Fase 2 (si existen) y el piso de DD total, hitos verdes/azules/dorados/corales, y un tooltip propio con «snap» al hito más cercano (fecha exacta, balance, DD diario, DD total y evento) para ratón y toque. El interruptor permite ver «Solo evaluación» o «Evolución completa» (fases + fondeada hasta el último trade disponible); en directo a fondeada queda deshabilitado.
- **Resultados**: veredicto, KPIs, línea de tiempo con fechas y días operativos por fase, detalle de quema, tabla de retiros con ganancia bruta / tu parte / reembolso / total / acumulado del año, resumen anual y comparativa con riesgos de 0,5 / 1 / 1,5 / 2 / 2,5 % sobre la misma selección. «Más rápida» es el menor tiempo hasta fondeo entre los riesgos que siguen fondeados al final del histórico; «Mayor retiro» es el mayor total neto retirado.
- **Alcance**: la simulación termina en tu último trade real filtrado; no proyecta operaciones futuras ni promete aprobación. Presets y cifras son orientativos: cada prop firm cambia reglas por promoción. Capturas de la revisión local en `docs/screenshots/fondeo-*.png`.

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
3. **¿Ya tenías datos?:** si vienes del modelo anterior ejecuta [`supabase/migration_bitacora_maestra.sql`](supabase/migration_bitacora_maestra.sql) y después [`supabase/migration_multi_sesion.sql`](supabase/migration_multi_sesion.sql). Si tu base ya está en el modelo Bitácora Maestra previo a las sesiones, ejecuta solo la segunda. En cualquier base existente ejecuta además [`supabase/migration_fecha_inicio.sql`](supabase/migration_fecha_inicio.sql) para añadir `portfolios.fecha_inicio` y [`supabase/migration_axi_select.sql`](supabase/migration_axi_select.sql) para la configuración Axi Select.
4. Crea tu usuario en Authentication → Users → Add user (Auto Confirm) o inicia sesión.
5. Abre la app, entra en **Bitácora** y registra tu primera operación; asígnale pares a tus cuentas en **Cuentas**.

La app no tiene pantalla de registro público: el acceso es solo para usuarios dados de alta en Supabase. Cada usuario nuevo recibe su espacio bootstrap automáticamente.

---

## Motor estadístico y filtrado

Archivo principal: [`src/lib/tradingAnalytics.ts`](src/lib/tradingAnalytics.ts). Funciones puras, deterministas, sin dependencias del navegador.

- **Universo**: solo operaciones cuya sesión configurada (`system_asset_id`, con respaldo legado `(system_id, asset_id, sesion)`) esté activa en la cuenta. `meta.excludedInactiveAssetTrades` informa las excluidas por sesiones pausadas o sistemas inactivos.
- **Multi-sesión**: `system_asset_id` identifica `JP225 · Noche (+1d)` y `JP225 · Día (0d)` por separado en reglas, trades, motor, calendario, reporte mensual y Montecarlo. `breakdowns.byAsset` mantiene el detalle por activo+sistema+sesión y `breakdowns.bySession` agrega por etiqueta de sesión + `desplazamiento_dia`.
- **Misma clave en todo el producto**: [`src/lib/portfolio/selection.ts`](src/lib/portfolio/selection.ts) contiene los selectores puros `selectPortfolioTrades`, `selectLogbookTrades`, `buildSimulationAssetsForRules`, `activePairKeysForPortfolio` y `assignedPairKeysForPortfolio`. Panel, Análisis, Calendario, Bitácora, Historial, CSV y WorkspaceProvider usan estas funciones; no hay filtros duplicados con criterios distintos.
- **Simulador en vivo**: `portfolio_rules.incluido_en_simulacion` se actualiza de forma optimista desde los chips de Panel y Análisis. Cada chip es una sesión configurada Activo + Sesión + Sistema R:R (p. ej. `JP225 · Noche (Asia) 1:0,75` o `XAUUSD 1:0,75`), no un activo suelto.
- **Riesgo por trade en vivo**: el control [`LiveRiskControl`](src/components/simulation/LiveRiskControl.tsx) aparece en Panel (`/`) y Análisis (`/analitica`). Acepta cualquier porcentaje entre 0,001 % y 100 % (input y slider táctil), presets de 0,5 / 1 / 1,5 / 2 %, interruptor de interés compuesto y «Restaurar». `WorkspaceProvider` expone `simulationPortfolio`, que parte del riesgo guardado de la cuenta activa y se reinicia al cambiar de cuenta. Sin pulsar «Guardar en cuenta» no se escribe nada; ese botón actualiza solo `riesgo_por_operacion` e `interes_compuesto` de la cuenta activa en Supabase, sin cambios de esquema.
- **Recálculo global**: Panel, Análisis, Calendario y Montecarlo consumen `simulationPortfolio`. El motor recalcula KPIs en dinero (`SimulationMoneyKpis`: capital actual, beneficio neto, valor de 1R y drawdown máximo en $ y %), salud de la cuenta, curva diaria en USD (ahora moneda por defecto), barras mensuales (USD por defecto, con toggle a R), calendario y el umbral de riesgo al que se habría violado el límite diario o total con el historial real (`accountHealth.riskThresholds`).
- **WorkspaceProvider** ([`src/components/providers/WorkspaceProvider.tsx`](src/components/providers/WorkspaceProvider.tsx)) carga en paralelo `portfolios`, `assets`, `systems`, `system_assets`, `portfolio_rules` y `trades` de la Bitácora. Deriva `portfolioTrades` (sesiones activas) y `assignedPortfolioTrades` (incluye pausadas para informar exclusiones), todo con aislamiento `es_demo`.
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
schema_supabase.sql                         # Esquema nuevo completo con sesiones (instalación nueva)
supabase/migration_bitacora_maestra.sql    # Migración del modelo antiguo a Bitácora Maestra
supabase/migration_multi_sesion.sql        # Migración segura e idempotente a sesiones por activo
supabase/migration_fecha_inicio.sql        # Migración idempotente: portfolios.fecha_inicio date
supabase/migration_axi_select.sql           # Migración idempotente: configuración Axi Select
supabase/patch_demo_cleanup.sql            # Parche opcional: trigger de limpieza demo atómica
src/
  types/trading.ts                          # Portfolio, System, SystemAsset, PortfolioRule, Trade
  lib/
    portfolio/selection.ts                  # Selectores por system_asset_id + respaldo legado + aislamiento demo
    portfolio/session.ts                    # Etiquetas, normalización y sufijo contextual de sesión
    axiSelect.ts                            # Fases, normalización y proyección pura de Axi Select
    propFirmSimulator.ts                    # Motor puro de Cuentas de Fondeo CFDs (fases, DD, payouts, riesgo)
    tradingAnalytics.ts                     # Motor estadístico (identidad por sesión) + desglose por Activo/Sesión
    trading/simulation.ts                   # Conversión y validación pura del % de riesgo en vivo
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
    portfolios/PortfoliosManager.tsx        # Cuentas + matriz de sesiones por sistema + demo
    simulation/SimulationAssetChips.tsx     # Chips de simulación por sesión configurada
    simulation/LiveRiskControl.tsx          # Control de riesgo % + interés compuesto + guardar en cuenta
    simulation/SimulationMoneyKpis.tsx      # KPIs en dinero de la simulación en vivo
    trades/TradeFormDialog.tsx              # Alta/edición directa en la Bitácora Maestra
    reports/ReportsPageView.tsx             # Selector de período, moneda y cuenta para /informes
    reports/ReportInfographicCanvas.tsx     # Vista previa nativa y descarga PNG 2×/3×
    funding/PropFirmPageView.tsx            # Página /fondeo: estado, presets y metodología
    funding/PropFirmConfigurator.tsx        # Configurador editable de reglas
    funding/PropFirmResults.tsx             # Veredicto, timeline, payouts, resumen anual y riesgo óptimo
    funding/PropFirmBalanceChart.tsx        # Curva diaria interactiva, referencias, hitos y tooltip
    funding/PropFirmFields.tsx              # Campos numéricos, grupos de opciones e interruptor táctiles
    layout/MobileNavMenu.tsx                # Menú móvil de cabecera con todas las secciones
    dashboard/, analytics/, history/, settings/, layout/, ui/
  app/(app)/
    page.tsx                                # Panel
    bitacora/page.tsx                       # Bitácora
    calendario/page.tsx                     # Calendario
    cuentas/page.tsx                        # Cuentas
    analitica/page.tsx                      # Análisis
    fondeo/page.tsx                         # Cuentas de Fondeo CFDs
    informes/page.tsx                       # Informes visuales
    historial/page.tsx                      # Historial
    ajustes/page.tsx                        # Ajustes
    activos/page.tsx                        # Redirección a /bitacora
tests/
  tradingAnalytics.test.mjs                 # Motor estadístico (compatibilidad + regresiones)
  simulationRisk.test.mjs                   # Conversión/validación del riesgo en vivo
  portfolioSelection.test.mjs               # Pares, pausas, demo y mismo activo con dos R:R
  demoPortfolio.test.mjs                    # 120 trades demo en ambos sistemas
  calendar.test.mjs                         # Cuadrícula lunes-domingo, navegación y resumen mensual
  monthlyPerformance.test.mjs               # PnL mensual en $ y reconciliación con el motor
  csvExport.test.mjs                        # CSV (BOM, separador, fórmulas)
  multiSession.test.mjs                     # Noche/Día, fechas Bogotá, filtros, simulador y desgloses
  multiSessionMigration.test.mjs            # Garantías estáticas de esquema y migración SQL
  performanceReport.test.mjs                # Períodos, agrupaciones, R/USD, formato y nombres PNG
  axiSelect.test.mjs                        # Fases, PnL positivo/negativo, informes, PDF y SQL
  propFirmSimulator.test.mjs                # Reglas, orden, DD, payouts, fee, riesgo, timeline, atajos de fecha y /fondeo
```

---

## Scripts y verificación

```bash
npm test          # 193 pruebas: motor, riesgo en vivo, CSV, demo, sesiones, SQL, calendario, PnL mensual, tema, Axi Select y Cuentas de Fondeo
npm run typecheck # tsc --noEmit
npm run build     # build de producción Next.js 16
npm run dev       # desarrollo
npm run start     # servidor de producción
npm run icons     # regenerar iconos PWA
```

Estado verificado de esta evolución:

- `npm test` ✅ **193/193** (incluye 31 pruebas de Cuentas de Fondeo CFDs: presets, validación, días mínimos, reset de fases y trailing, DD diario/total estático y trailing, orden intradía, quema en fondeada, payouts quincenal/mensual/a demanda, fee refund, arrastre de pérdidas, resumen anual, buscador de riesgo y navegación; más 6 nuevas de atajos de fecha y timeline diaria con etapas, eventos, drawdowns y piso trailing).
- `npm run typecheck` ✅
- `npm run build` ✅ (rutas privadas estáticas `/`, `/bitacora`, `/calendario`, `/cuentas`, `/analitica`, `/fondeo`, `/historial`, `/ajustes`, `/activos`; `/login` se sirve dinámicamente).
- Revisión de `/fondeo` con Chrome headless y Supabase simulado local (fixture de prueba de 5.600 operaciones, 12 configuraciones de sesión): escritorio 1440 px y móvil 390 px, tema Día y Noche. Se comprobaron login, enlace lateral, menú móvil (Fondeo activo y barra inferior de 5 accesos), overflow horizontal 0, presets, cambio de sistema 1:0,5 ↔ 1:0,75, riesgo 2,5 % → quema con día/activo/DD, validación al quedarse sin activos, apertura de la metodología y ausencia de errores de consola. En la segunda iteración se verificaron además los atajos de fecha (inicio del historial, trimestres, ±1 mes con límites, mes aleatorio y fecha manual), la gráfica con sus líneas de referencia e hitos, el tooltip con snap en Fase 2 / retiro / quema (y sin robar el hover a días normales), el conmutador Solo evaluación ↔ completa (y su deshabilitado en directo a fondeada) y el tooltip táctil en móvil. Capturas: `docs/screenshots/fondeo-desktop-noche.png`, `fondeo-fecha-inicio.png`, `fondeo-curva-noche.png`, `fondeo-curva-dia.png`, `fondeo-payouts-noche.png`, `fondeo-quemada-noche.png`, `fondeo-movil-dia.png` y `fondeo-movil-tooltip.png`.
- Revisión con navegador real y Supabase simulado local: 2.200 operaciones, 2 cuentas, escritorio 1440 px y móvil 390 px, tema Día y Noche. Se comprobaron input/coma decimal, slider, presets, interés compuesto, Restaurar, inválidos, reinicio al cambiar de cuenta, navegación Panel↔Análisis↔Calendario, Montecarlo, guardado/recarga y ausencia de overflow horizontal.
- SQL ✅ en PostgreSQL efímero (PGlite 0.6.4): `schema_supabase.sql` completo + re-ejecución + bootstrap + segunda sesión/regla/trade; y `migration_multi_sesion.sql` sobre el esquema anterior real con 2/2 trades y 5/5 reglas conservadas, regla pausada intacta, configuración huérfana recreada y segunda ejecución sin cambios (ver arriba).
- La revisión visual Día / Noche de fases anteriores se conserva como histórico en `docs/screenshots/tema-*.png`; las capturas `docs/screenshots/fondeo-*.png` documentan el módulo de Cuentas de Fondeo con el fixture local descrito arriba.

> Las capturas de `docs/screenshots` sin prefijo `tema-` pertenecen a fases anteriores de la interfaz y se conservan como histórico; la vista vigente es la descrita en este README. Las capturas `tema-*.png` documentan el selector Día / Noche (revisión local con datos demo).

---

## Seguridad, alcance y pendientes

- **RLS en todas las tablas nuevas** y defensa en profundidad con `REVOKE/GRANT`. Las funciones `security definer` de bootstrap tienen `search_path = ''` y ejecución revocada para `public/anon/authenticated`.
- **Sin `service_role` en el cliente**: login, carga y mutaciones usan la sesión del navegador.
- **Cuentas reales nunca borran trades**: al eliminar un portafolio solo se borran sus reglas (`ON DELETE CASCADE` sobre `portfolio_rules`). Las operaciones viven en `trades` con FK a usuario/sistema/activo.
- **`portfolio_rules` y `trades` no pueden apuntar a una sesión inexistente**: ambos usan FK a `system_assets(id)`. Una regla se elimina en cascada si se quita una sesión sin trades; si la sesión tiene operaciones, `trades.system_asset_id` con `ON DELETE RESTRICT` impide borrarla y el historial permanece intacto.
- El catálogo global `assets` sigue siendo compartido y editable por usuarios autenticados (sin DELETE); si en el futuro el proyecto se abre a más usuarios y se quiere propiedad por usuario, habría que añadir `user_id`/rol y ajustar políticas. `systems` y `system_assets` ya son privados por usuario.
- La sincronización cuenta + reglas se hace con varias llamadas REST, no con una RPC transaccional: si falla a medias, la UI avisa, refresca del servidor y permite reintentar; el alta intenta revertir la cuenta creada. Para atomicidad total habría que mover esa operación a una función RPC.
- Pendientes fuera de esta evolución: subida de capturas a Storage (`imagen_url` y bucket ya preparados), importación CSV y cálculo del tamaño de posición.
