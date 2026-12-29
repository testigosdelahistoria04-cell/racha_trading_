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
| **Cuentas / Portafolios** | Capital base, riesgo por operación, interés compuesto, moneda, límites de drawdown, configuración opcional Axi Select (fase, multiplicador y Profit Share) y configuración opcional de Cuenta de Fondeo CFD (`prop_*`: fases, etapa, objetivos, días mínimos, DD, Profit Split, frecuencia y fee). **No guardan operaciones.** | `portfolios` |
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
  - **Asistente Visual de Cierre Diario** (en la parte superior): selector de fecha operativa (Bogotá, con día anterior/siguiente y «Hoy»), barra resumen con el progreso exacto de todos los sistemas R:R (`8/12`, `0/12`, en verde y con «Completado» al llegar a `12/12`) y tira de chips interactivos `01…N` del sistema seleccionado en orden intradía. Cada chip indica el estado del día (`✓ +0,50R` en verde, `✕ −1,00R` en coral, `— 0,00R` en neutro o «Pendiente»). Al tocar un chip pendiente se desplaza y resalta su tarjeta y se enfoca la acción «Ganada».
  - **Tarjetas de registro rápido por Activo + Sesión**: botones **Ganada** (+R:R del sistema), **BE** (0R) y **Perdida** (−1R) que guardan en la fecha operativa elegida con la misma mutación optimista de la Bitácora. Al registrar, la tarjeta queda con borde e insignia «Registrado hoy», el chip se actualiza y se resalta automáticamente el siguiente pendiente en orden intradía (con vuelta al `01` al terminar la jornada). Las tarjetas registradas muestran el R del día (suma si hay varios registros) y permiten editar o eliminar cada operación; los sistemas pausados no admiten registros nuevos.
  - **Buscador y filtros rápidos junto a las tarjetas**: Todos (`N`), Solo pendientes, Sesión Asia y Sesión Día/NY, con contadores. La clasificación prioriza la etiqueta de sesión (`Noche/Asia`, `Día/NY`…) y, si no dice nada (`Única`, `Apertura`…), usa el desplazamiento de jornada (+1d = Asia, 0d = Día/NY). El checklist diario solo usa operaciones reales y **no requiere cambios en Supabase**.
  - **Historial filtrado por Activo · Sesión**: en el listado histórico de `/bitacora`, un selector **«Activo · Sesión»** lista todas las sesiones configuradas del sistema activo en orden intradía (`Todos los activos/sesiones`, `01 XAUUSD · Noche (Asia)`…). El filtro es **estricto por `system_asset_id`** (sin respaldo por símbolo): `BTCUSD · Noche (Asia)` y `BTCUSD · Día (Europa/NY)` nunca se mezclan. Con una sesión seleccionada se listan **todas** sus operaciones visibles (no solo las últimas 12) y, justo encima, aparece una barra resumen con **Operaciones, Ganadas, Perdidas, BE, Win Rate (%) y PnL Neto (R)** calculados sobre el sistema y los filtros actuales del historial (reales/demo y corte de cuenta), con el botón **«Limpiar filtro»**. Cada tarjeta del Cierre Diario añade un acceso discreto **«Historial»** que activa esa sesión y desplaza suavemente hasta el resumen y sus operaciones. Sin cambios en Supabase.
- **Registro global «+ Registrar trade»**
  - Destino único: la Bitácora Maestra. No pide una cuenta.
  - Se elige **Sistema** y **Activo + Sesión** de los configurados. Si JP225 tiene Noche y Día en ese sistema, aparecen botones separados `JP225 · Noche` y `JP225 · Día`.
  - Botones rápidos adaptados al sistema: `+0.5R` vs `−1R` para 1:0.5; `+0.75R` vs `−1R` para 1:0.75; el campo libre admite cualquier resultado.
  - Fecha operativa automática de Bogotá según la sesión elegida: Noche con +1d y Día con 0d, editable.
  - Muestra en vivo qué cuentas leerán esa sesión al guardar.
  - Al editar una operación se preselecciona su `system_asset_id` exacto. Si una sesión histórica ya no existe, la migración la reconstruye; la UI conserva una fila de respaldo y bloquea guardar hasta reconfigurarla, sin cambiar en silencio el registro.
- **`/cuentas` — Cuentas / Portafolios**
  - Alta, edición y borrado con confirmación: nombre, capital, riesgo %, interés compuesto, moneda, drawdown diario/total y tipo estático/trailing.
  - **Tipo de cuenta** excluyente: Estándar / Personal, Axi Select o Cuenta de Fondeo (Prop Firm CFD). Al elegir Cuenta de Fondeo aparecen los presets rápidos (Estándar 2 Fases 8%/5%, Clásico 10%/5%, 1 Fase 10% Trailing y Fondeada Directa) y todos los parámetros editables: etapa actual, **Riesgo Evaluación (%)**, **Riesgo Fondeada (%)** (vacíos = usar el riesgo general de la cuenta), fases, objetivos %, días mínimos, Daily DD %, Max DD % estático/trailing, Profit Split %, frecuencia de pago, fee pagado y fecha de inicio.
  - **Matriz agrupada por Sistema R:R** con checkboxes por activo + sesión para marcar exactamente qué sesiones alimentan la cuenta. Se pueden combinar sistemas y prender `JP225 · Noche` sin `JP225 · Día`.
  - Tarjetas con las sesiones asignadas precedidas de su etiqueta (p. ej. `JP225 · Noche (Asia)`) y su estado; badge `Demo` para la cuenta demo.
  - **Axi Select nativo**: se elige como tipo de cuenta y muestra el selector rápido de fase (`Seed`, `Incubation`, `Acceleration`, `Pro`, `Pro 500`, `Pro M` o `Personalizada`), multiplicador de asignación y Profit Share editables con vista previa instantánea. La insignia de la cuenta resume `Axi Select · Fase X (25x · 50%)`.
  - **Cuenta de Fondeo CFD nativa**: insignia en la tarjeta con la etapa, el objetivo o el split y el riesgo vigente (`Prop Firm · Fase 1 (8% obj · Riesgo 1,5%)` / `Prop Firm · Fondeada · 80% Split · Riesgo 0,75%`); los DD propios se reflejan en los campos de drawdown de la cuenta para que Salud de Cuenta, Panel e Informes usen las mismas reglas. El riesgo de evaluación se aplica en Fase 1/2 y el de fondeada desde el primer trade fondeado. Los campos `prop_*` quedan inertes en cuentas no Prop Firm.
  - **Crear cuenta demo**: genera **120 operaciones demo** (60 por sistema base: 1:0.5 y 1:0.75; 4 por día hábil en 30 días) en la Bitácora Maestra y una cuenta demo que combina los 4 activos de ambos sistemas. Los datos demo quedan aislados por `es_demo`.
- **`/` — Panel**: selector de cuenta, chips del simulador por Activo + Sesión + Sistema R:R (ej. `JP225 · Noche (Asia)` y `JP225 · Día (Europa/NY)`), KPIs, curva, salud de prop firm, ADN de la cuenta, tarjeta de sesiones de la cuenta y últimas operaciones. En cuentas Axi Select muestra la insignia de fase y una tarjeta con PnL base, capital y PnL de asignación simulados y la **Ganancia Neta Retirable estimada**. En Cuentas de Fondeo CFD el motor aplica automáticamente el riesgo guardado de la etapa actual y la insignia muestra `Prop Firm · Fase X (Y% obj · Riesgo R%)` o `Prop Firm · Fondeada · Z% Split · Riesgo R%`; incluye barra y cifras de progreso hacia el objetivo de la etapa actual, días mínimos y medidores de **DD diario restante** y **DD total restante (Estático/Trailing)**. Si ya está fondeada muestra la **Ganancia Neta Retirable** (ganancia positiva × Profit Split). El simulador de riesgo en vivo sigue siendo editable: «Guardar en cuenta» persiste el valor en la columna de la etapa actual.
- **`/analitica` — Análisis**: los chips en vivo encienden o apagan cada sesión por separado y alimentan salud, edge, curva diaria R/$, Sharpe/Sortino, desgloses, rachas, análisis de día siguiente y Montecarlo. Incluye **desglose por activo y sesión** y un bloque comparativo **Sesión / Horario** (R neto, ops, días, acierto, expectativa, profit factor y mejor/peor R, agrupado por etiqueta + `desplazamiento_dia`), además del **gráfico de barras mensual con Recharts**.
- **`/fondeo` — Cuentas de Fondeo CFDs**: configurador totalmente editable con presets rápidos (Estándar 2 Fases 8%/5%, Clásico 10%/5%, 1 Fase 10% trailing y Personalizada): capital, sistema R:R, sesiones Activo + Sesión, **doble riesgo con presets** —Riesgo en Evaluación (%) para Fase 1 y Fase 2 y Riesgo en Cuenta Fondeada (%) desde su primer trade—, interés compuesto, 1/2 fases o directo a fondeada, objetivos, días mínimos, DD diario y total estático/trailing, profit split, payout quincenal/mensual/a demanda y fee refund. Incluye **selector destacado de fecha de inicio del challenge** (historial, primer día de cada trimestre, ±1 mes, mes aleatorio, día operativo aleatorio y fecha manual) y **curva diaria interactiva de balance** con líneas de capital/objetivos/límite de DD total, hitos de aprobación/retiros/quema, tooltip con fecha, balance, DD y evento, y conmutador evaluación/completa. Además: veredicto, línea de tiempo de aprobación, detalle de quema (día, activo y DD alcanzado), tabla de retiros con resumen anual y **buscador de riesgo óptimo** con matriz evaluación × fondeada y modos para fijar una etapa y variar la otra. El botón **«Guardar configuración como cuenta real»** crea en Supabase una Cuenta de Fondeo CFD con capital, activos, ambos riesgos, interés compuesto, reglas y fecha de inicio elegidos. Disponible en la navegación lateral y en el menú móvil completo.
- **`/calendario` — Calendario mensual**: cuadrícula de lunes a domingo con navegación entre meses, selector de cuenta activa y resumen del mes (Total R, Total $, días verdes vs. rojos y % de días ganadores). Cada día con operaciones se colorea según su resultado (verde, rojo o ámbar para 0R) y muestra R, $ y número de operaciones; al pulsar un día se despliega el listado exacto con activo, sistema R:R, resultado y notas. En móvil la barra inferior conserva 5 accesos y Ajustes está siempre visible como botón con engranaje junto al selector de tema de la cabecera.
- **`/informes` — Informes visuales**: infografías de rendimiento diario, semanal (lunes a domingo) y mensual con navegación por período, botón «Actual / Último con datos» y desglose por operación (diario) o por activo + sesión (semanal/mensual). Los tres períodos comparten el mismo layout estándar de la app (rail lateral normal de 254 px, mismo grid de configuración + vista previa y mismos anchos), sin colapso automático ni clases especiales para Mensual. El antiguo selector RESULTADOS PRINCIPALES (R / USD / Ambos) se eliminó: con **Cuenta activa** la infografía se genera siempre en modo **Ambos** (R y USD, más el equivalente en COP cuando la conversión está activa); con **Consolidado por Sistema** se mantiene en **R puro** (sin USD ni COP). En cuentas Axi Select la tarjeta principal y el pie de la infografía muestran el PnL de la cuenta base, el capital de asignación simulado, el PnL de asignación y la Ganancia Neta Retirable; si el período es negativo lo retirable es $0,00 y la pérdida queda en la cuenta base. En cuentas de Fondeo CFD fondeadas, el bloque «Cuenta activa» y la **infografía PNG** muestran la insignia de etapa y la **Ganancia Neta Retirable del período** (PnL positivo del período × Profit Split; en períodos negativos es $0,00), además del Profit Split, la ganancia del período y la frecuencia de pago. Se calculan en el navegador con las operaciones y los ajustes de riesgo en vivo de la cuenta activa y se descargan como PNG nativo a 2×/3× con nombre descriptivo. En **Mensual**, justo debajo de la vista previa aparece el botón «Ampliar a pantalla completa»: abre un visor inmersivo (`fixed inset-0 z-50`, fondo oscuro translúcido, cierre con Escape y foco atrapado) donde la panorámica de 1600 × 900 px se pinta a 3× (4800 × 2700 reales) y se expande al máximo (`max-w-[98vw]` y `max-h-[calc(100dvh-52px)]`, con solo `p-1 sm:p-2` de margen); una barra inferior ultra-compacta de 44 px (sin caja exterior ni espacio muerto) permite ir al **Mes anterior**, ver el indicador del mes (p. ej. «Diciembre 2026»), avanzar al **Mes siguiente** y **Volver a vista normal**, sin salir del visor. Un **doble clic** (escritorio) o **doble toque** (móvil) alterna entre la vista ajustada 1× y un zoom de **1,6×** que se recorre arrastrando, con el desplazamiento acotado para no perder la infografía. Funciona en temas Día/Noche (la paleta de la infografía sigue el tema resuelto) y en móvil/escritorio, incluido móvil horizontal.
- **Conversión USD → COP (preferencia local)**: con la conversión activa (por defecto, TRM inicial editable de 3.850 COP) `/informes` (cuenta activa, siempre en R y USD), la infografía PNG y el Reporte Ejecutivo PDF muestran el equivalente en COP debajo del resultado neto, de la Ganancia Neta Retirable de Axi Select y de Prop Firm, y el valor de 1R y el beneficio neto del PDF. La tarjeta «Conversión a Pesos Colombianos (COP)» de `/ajustes` y el chip `TRM: $3.850 COP` de `/informes` permiten activar/desactivar, editar la TRM o consultarla en línea (API pública, timeout corto y fallo silencioso). Se guarda solo en `localStorage` (`racha-cop-currency-v1`), sin cambios en Supabase; el módulo puro es [`currencyCop.ts`](src/lib/currencyCop.ts).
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

Simulador dedicado que lee los trades reales de la Bitácora Maestra y los rejuega en tu navegador. La configuración vive en la vista; cambiarla no modifica tus cuentas ni tus operaciones. El botón **«Guardar configuración como cuenta real»** es la única acción que escribe: crea una Cuenta de Fondeo CFD en `portfolios` (requiere la migración de la sección siguiente).

- **Configurador**: presets orientativos «Estándar 2 Fases 8% / 5%», «Clásico 10% / 5%», «1 Fase 10% trailing» y «Personalizada». Todos los campos son editables: capital, sistema R:R, checkboxes de Activo + Sesión (identidad `system_asset_id`), **riesgo en Evaluación (%)** y **riesgo en Cuenta Fondeada (%)** con presets rápidos propios (por defecto 1,5 % / 0,75 %), interés compuesto, fases (1, 2 o directo a fondeada), objetivos y días mínimos por fase, drawdown diario y total (estático o trailing), profit split, frecuencia de payout (quincenal cada 14 días, mensual cada 30 o a demanda al alcanzar X %), reembolso de matrícula y fecha de inicio inclusiva. Editar una regla marca el preset como «Personalizada»; aplicar un preset conserva capital, sistema, activos, ambos riesgos, fee y fecha.
- **Fecha de inicio del challenge**: control destacado en la parte superior del configurador, por encima del capital. Acepta fecha manual y atajos de un clic: «Inicio del historial» (primer día con trades de la selección actual), primer día de cada trimestre disponible (ene / abr / jul / oct agrupados por año), −1 mes / +1 mes (suma de meses naturales sin desbordar: 31 ene + 1 mes → 28/29 feb), «Mes aleatorio» (elige otro mes dentro del rango conservando el día del ancla) y «Día aleatorio» (sortea un día operativo exacto con trades reales de los activos elegidos, distinto del día ya seleccionado cuando hay más opciones). El filtro del motor es inclusivo: `fecha_operativa >= startDate`; las fechas inválidas o sin trades se informan en la validación y en el resumen de operaciones.
- **Filtro y orden** ([`src/lib/propFirmSimulator.ts`](src/lib/propFirmSimulator.ts)): solo trades reales (`es_demo = false`) del sistema elegido, de las sesiones marcadas y con `fecha_operativa >= inicio`. Rejuego canónico: fecha, orden intradía del par, `created_at`, `id`.
- **Dinero y doble riesgo**: cada trade produce `resultado_r × riesgo_en_$`. En Fase 1 y Fase 2 se usa `evaluationRiskPct`; desde el primer trade de la etapa Fondeada se usa automáticamente `fundedRiskPct` (también desde el inicio en Directo a Fondeada). La aprobación de la última fase se comprueba al cierre del día y la fondeada empieza al siguiente día operativo con balance reiniciado. Sin compuesto el riesgo es `riesgo de la etapa % × capital inicial`; con compuesto, `riesgo de la etapa % × equity inmediatamente anterior`. Un 0R no mueve el balance.
- **Drawdown**: la pérdida diaria se mide contra el equity del inicio del día operativo; la total es estática (suelo en el capital inicial de la etapa) o trailing (sobre el máximo equity de la etapa). Se comprueba tras cada operación: si se toca, la cuenta se quema en el acto, se guarda fecha, activo, día de la fase y drawdown alcanzado, y no se procesan más trades.
- **Fases**: cada fase empieza en el capital inicial; al pasar a fondeada también se reinicia (la ganancia de la evaluación no se arrastra). Se aprueba al cierre de un día operativo si el equity alcanza el objetivo y ya se cumplieron los días mínimos. «Día operativo» = fecha con al menos una operación de la selección.
- **Payouts**: los cortes programados vencen por calendario desde el inicio de la fondeada y se liquidan al cierre del primer día operativo que alcanza la fecha; «a demanda» se liquida al cierre del primer día con la ganancia objetivo. Solo se cobra si el balance supera el capital inicial; un ciclo en pérdidas o plano no paga y la pérdida se arrastra (la siguiente ganancia pagadera se mide contra el capital inicial). Después de cada retiro, balance y trailing vuelven al capital inicial. El profit split se aplica a la ganancia bruta y el fee se suma una sola vez al primer retiro.
- **Timeline diaria y gráfica**: `simulatePropFirm` devuelve `timeline`, un punto por día operativo con `balance` de cierre, `stage` (`fase-1`, `fase-2`, `fondeada` o `quemada`), `evaluation` y `phaseNumber`, los peores drawdowns diario/total del día, `totalLossFloor` (piso de DD total vigente, que sigue al máximo si es trailing), número de operaciones y `events` (`fase-aprobada`, `payout` o `quema`). En el día de aprobación el cierre es el de la fase aprobada (el reinicio al capital se aplica al abrir el siguiente día); en un día de retiro el cierre ya es el capital reiniciado. La curva Recharts, justo debajo de la línea de tiempo, dibuja el balance, líneas de referencia de capital inicial, objetivos Fase 1/Fase 2 (si existen) y el piso de DD total, hitos verdes/azules/dorados/corales, y un tooltip propio con «snap» al hito más cercano (fecha exacta, balance, DD diario, DD total y evento) para ratón y toque. El interruptor permite ver «Solo evaluación» o «Evolución completa» (fases + fondeada hasta el último trade disponible); en directo a fondeada queda deshabilitado.
- **Resultados**: veredicto, KPIs, línea de tiempo con fechas y días operativos por fase, detalle de quema, tabla de retiros con ganancia bruta / tu parte / reembolso / total / acumulado del año, resumen anual y **buscador de riesgo óptimo** que combina la matriz 5×5 de evaluación (0,5 / 1 / 1,5 / 2 / 2,5 %) × fondeada (0,25 / 0,5 / 0,75 / 1 / 1,5 %), con modos «Matriz completa», «Varía evaluación» (fija la fondeada) y «Varía fondeada» (fija la evaluación). La combinación actual siempre entra en la matriz. «Más rápida» es el menor tiempo hasta fondeo entre las combinaciones que siguen fondeadas al final del histórico; «Mayor retiro» es el mayor total neto retirado.
- **Alcance**: la simulación termina en tu último trade real filtrado; no proyecta operaciones futuras ni promete aprobación. Presets y cifras son orientativos: cada prop firm cambia reglas por promoción. Capturas de la revisión local en `docs/screenshots/fondeo-*.png`.

### Cuentas de Fondeo CFD reales: persistencia y seguimiento

Las cuentas reales de fondeo viven en `public.portfolios` con 14 columnas de configuración: `es_prop_firm`, `prop_fases` (0 = directo a fondeada, 1 = una fase, 2 = dos fases), `prop_fase_actual` (1 = Fase 1, 2 = Fase 2, 3 = Fondeada), `prop_objetivo_f1_pct`, `prop_objetivo_f2_pct`, `prop_dias_minimos`, `prop_dd_diario_pct`, `prop_dd_total_pct`, `prop_dd_tipo` (`static` / `trailing`), `prop_profit_split` (fracción 0–1), `prop_frecuencia_pago` (`biweekly` / `monthly` / `ondemand`), `prop_fee_monto`, **`prop_riesgo_evaluacion_pct`** y **`prop_riesgo_fondeada_pct`** (`numeric(6, 3)` nullable; `null` = usar `riesgo_por_operacion`, con check de rango > 0 y ≤ 100), más **`prop_fecha_inicio_etapa date` nullable** para el inicio de la etapa actual o del ciclo de retiro. En una base existente ejecuta [`supabase/migration_prop_firm_accounts.sql`](supabase/migration_prop_firm_accounts.sql) y [`supabase/migration_prop_firm_etapa.sql`](supabase/migration_prop_firm_etapa.sql): usan `ADD COLUMN IF NOT EXISTS`, `COMMENT`, `NOTIFY pgrst, 'reload schema'`, no borran ni reescriben datos y son reejecutables. Las cuentas existentes quedan con `es_prop_firm = false`, valores por defecto, ambos riesgos específicos en `null` y `prop_fecha_inicio_etapa = null`; las nuevas ya traen las columnas en `schema_supabase.sql`. La última migración también crea el índice `trades_user_system_asset_id_fecha_idx (user_id, system_asset_id, fecha_operativa)`, con nombre distinto al índice por `asset_id` para que `IF NOT EXISTS` no lo omita.

- **Alta y edición en `/cuentas`**: el campo «Tipo de cuenta» elige Estándar / Personal, Axi Select o Cuenta de Fondeo (Prop Firm CFD). Con Prop Firm aparece el bloque de reglas: presets «Estándar 2 Fases 8%/5%», «Clásico 10%/5%», «1 Fase 10% Trailing» y «Fondeada Directa» (cada uno carga también 1,5 % de riesgo de evaluación y 0,75 % de fondeada, editables); y campos editables para etapa actual (solo etapas válidas según las fases), **Riesgo Evaluación (%)**, **Riesgo Fondeada (%)**, fases, objetivos F1/F2, días mínimos, Daily DD %, Max DD %, tipo de DD total, Profit Split %, frecuencia de pago, fee pagado y la fecha de inicio operativa de la cuenta. La tarjeta «Inicio de la etapa actual» tiene el botón rápido **«Reiniciar etapa / Registrar corte de retiro desde hoy»**: al cambiar de etapa (Fase 1 → Fase 2 → Fondeada) la fecha se propone hoy automáticamente y, tras un retiro, el botón abre un ciclo nuevo. Vacía = usar `fecha_inicio` (COALESCE). Dejar un riesgo vacío guarda `null` y usa `riesgo_por_operacion`. Los presets de evaluación arrancan en Fase 1; Fondeada Directa deja la cuenta en etapa Fondeada y desactiva los campos de evaluación.
- **Guardar desde `/fondeo`**: la tarjeta «¿Es tu challenge real?» (encima de los resultados) proyecta la configuración simulada a la cuenta real: capital, moneda USD, sistema R:R, activos marcados (`portfolio_rules`), **riesgo de evaluación y riesgo de fondeada**, interés compuesto, fecha de inicio, DD diario/total, objetivos, Profit Split, frecuencia, fee y etapa inicial. La cuenta nueva arranca en Fase 1, o en Fondeada si es directa; desde el esquema se usa el nombre `Prop Firm · <R:R> · <capital>` con sufijo si ya existe y se puede editar después. `prop_dias_minimos` guarda el mínimo más exigente de las dos fases cuando hay dos; el retiro «a demanda» se registra como `ondemand`. `riesgo_por_operacion` toma el riesgo de evaluación como base genérica y los dos riesgos específicos se guardan en `prop_riesgo_evaluacion_pct` / `prop_riesgo_fondeada_pct`. Los DD propios se copian también a `max_daily_dd_pct`, `max_total_dd_pct` y `tipo_dd_total` para que el motor estadístico y Salud de Cuenta apliquen las mismas reglas.
- **Riesgo automático por etapa** ([`WorkspaceProvider`](src/components/providers/WorkspaceProvider.tsx)): cuando la cuenta activa es Prop Firm, el motor de análisis usa `prop_riesgo_evaluacion_pct` en Fase 1/2 y `prop_riesgo_fondeada_pct` en Fondeada; si la columna de esa etapa es `null`, usa `riesgo_por_operacion`. El simulador de riesgo en vivo del Panel sigue editable: el valor simulado se refleja en la insignia, `/informes` y el PNG, y «Guardar en cuenta» lo persiste en la columna `prop_riesgo_*` de la etapa actual sin pisar el riesgo de la otra etapa.
- **Seguimiento en vivo** ([`src/lib/propFirmAccount.ts`](src/lib/propFirmAccount.ts)): `buildPropFirmLiveProgress` usa el equity real del motor estadístico y la fecha efectiva `COALESCE(prop_fecha_inicio_etapa, fecha_inicio)`: progreso, días mínimos, drawdown diario/total y retirable solo cuentan trades desde el inicio de la etapa o ciclo vigente (no se arrastran fases anteriores). La ganancia de la etapa es `equity actual − capital base`; el progreso es esa ganancia frente al objetivo % de la etapa (F1 o F2). Muestra días operativos frente a días mínimos y calcula el margen restante del DD diario (sobre el equity de apertura del día) y del DD total (capital inicial si es estático; máximo alcanzado si es trailing). Si en algún momento del ciclo se tocó un límite, `breached` queda latched aunque el equity se recupere después, y el retirable pasa a $0. En etapa Fondeada, la **Ganancia Neta Retirable** es `max(0, ganancia de la etapa) × Profit Split` mientras no haya quiebre.
- **Panel e Informes**: la tarjeta [`PropFirmSummaryCard`](src/components/prop-firm/PropFirmSummaryCard.tsx) aparece en el Panel cuando la cuenta activa es Prop Firm, con la insignia de etapa y riesgo, barra de progreso, días mínimos y ambos medidores de DD restante, además del retirable si está fondeada. El selector de cuenta y las tarjetas de `/cuentas` muestran la insignia `Prop Firm · Fase X (Y% obj · Riesgo R%)` o `Prop Firm · Fondeada · Z% Split · Riesgo R%`. En `/informes`, `buildPropFirmReportSummary` arrastra el PnL acumulado del ciclo vigente (pérdidas anteriores incluidas) antes de calcular `max(0, ciclo) × Profit Split`; un período ganador no figura como retirable si aún no recupera el capital inicial. El quiebre del ciclo también se marca `breached` de forma persistente y anula el retirable. El progreso se mide desde `prop_fecha_inicio_etapa` o `fecha_inicio`: al pasar de fase se propone hoy y tras un retiro se usa el botón rápido de Cuentas.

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
3. **¿Ya tenías datos?:** si vienes del modelo anterior ejecuta [`supabase/migration_bitacora_maestra.sql`](supabase/migration_bitacora_maestra.sql) y después [`supabase/migration_multi_sesion.sql`](supabase/migration_multi_sesion.sql). Si tu base ya está en el modelo Bitácora Maestra previo a las sesiones, ejecuta solo la segunda. En cualquier base existente ejecuta además [`supabase/migration_fecha_inicio.sql`](supabase/migration_fecha_inicio.sql) para añadir `portfolios.fecha_inicio`, [`supabase/migration_axi_select.sql`](supabase/migration_axi_select.sql) para la configuración Axi Select, [`supabase/migration_prop_firm_accounts.sql`](supabase/migration_prop_firm_accounts.sql) para las Cuentas de Fondeo CFD reales y [`supabase/migration_prop_firm_etapa.sql`](supabase/migration_prop_firm_etapa.sql) para la fecha de etapa/ciclo y el índice por `system_asset_id`.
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
supabase/migration_prop_firm_accounts.sql   # Migración idempotente: cuentas de fondeo CFD reales (14 columnas prop_*, con doble riesgo)
supabase/migration_prop_firm_etapa.sql      # Migración idempotente: prop_fecha_inicio_etapa + índice por system_asset_id
supabase/patch_demo_cleanup.sql            # Parche opcional: trigger de limpieza demo atómica
src/
  types/trading.ts                          # Portfolio, System, SystemAsset, PortfolioRule, Trade
  lib/
    portfolio/selection.ts                  # Selectores por system_asset_id + respaldo legado + aislamiento demo
    portfolio/session.ts                    # Etiquetas, normalización y sufijo contextual de sesión
    dailyChecklist.ts                       # Progreso diario, chips, filtros y siguiente pendiente del checklist
    logbookHistory.ts                       # Filtro estricto por system_asset_id, opciones y resumen de sesión
    axiSelect.ts                            # Fases, normalización y proyección pura de Axi Select
    propFirmSimulator.ts                    # Motor puro de Cuentas de Fondeo CFDs (fases, DD, payouts, riesgo)
    propFirmAccount.ts                      # Cuentas Prop Firm: defaults, presets, mapeo desde /fondeo y seguimiento en vivo
    tradingAnalytics.ts                     # Motor estadístico (identidad por sesión) + desglose por Activo/Sesión
    trading/simulation.ts                   # Conversión y validación pura del % de riesgo en vivo
    calendar.ts                             # Cuadrícula mensual, navegación y resumen puro del calendario
    demo/demoPortfolio.ts                   # Generador demo de ambos sistemas
    data/workspace.ts                       # Lecturas server-side equivalentes (RLS)
  components/
    providers/WorkspaceProvider.tsx         # Estado cliente + mutaciones optimistas + derivaciones por cuenta
    bitacora/LogbookView.tsx                # Sistemas, activos por sistema, registro maestro
    bitacora/DailyClosingChecklist.tsx      # Asistente Visual de Cierre Diario y tarjetas de registro rápido
    bitacora/SessionHistorySummary.tsx      # Barra resumen de la sesión filtrada en el historial
    calendar/CalendarPageView.tsx           # Página /calendario: cabecera + selector de cuenta
    calendar/CalendarView.tsx               # Cuadrícula mensual, resumen y detalle del día
    analytics/MonthlyPerformanceChart.tsx   # Barras Recharts de rendimiento mensual (R/$/ops)
    settings/DemoDataCard.tsx               # Botón de emergencia «Limpiar datos demo residuales»
    portfolios/PortfoliosManager.tsx        # Cuentas + matriz de sesiones por sistema + demo
    portfolios/PropFirmAccountFieldsSection.tsx # Bloque editable de reglas Prop Firm (presets, etapa, DD, split, fee)
    prop-firm/PropFirmBadge.tsx             # Insignia de etapa / Profit Split de Cuenta de Fondeo
    prop-firm/PropFirmSummaryCard.tsx       # Panel: progreso, días mínimos, DD restante y retirable
    simulation/SimulationAssetChips.tsx     # Chips de simulación por sesión configurada
    simulation/LiveRiskControl.tsx          # Control de riesgo % + interés compuesto + guardar en cuenta
    simulation/SimulationMoneyKpis.tsx      # KPIs en dinero de la simulación en vivo
    trades/TradeFormDialog.tsx              # Alta/edición directa en la Bitácora Maestra
    reports/ReportsPageView.tsx             # Selector de período, moneda y cuenta para /informes
    reports/ReportInfographicCanvas.tsx     # Vista previa nativa y descarga PNG 2×/3×
    reports/ReportMonthlyLightbox.tsx       # Visor mensual a pantalla completa con navegación de meses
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
  dailyChecklist.test.mjs                   # Progreso diario, siguiente pendiente, filtros y formato del checklist
  logbookHistory.test.mjs                   # Filtro por system_asset_id, resumen de sesión y opciones del selector
  monthlyPerformance.test.mjs               # PnL mensual en $ y reconciliación con el motor
  csvExport.test.mjs                        # CSV (BOM, separador, fórmulas)
  multiSession.test.mjs                     # Noche/Día, fechas Bogotá, filtros, simulador y desgloses
  multiSessionMigration.test.mjs            # Garantías estáticas de esquema y migración SQL
  performanceReport.test.mjs                # Períodos, agrupaciones, R/USD, formato y nombres PNG
  axiSelect.test.mjs                        # Fases, PnL positivo/negativo, informes, PDF y SQL
  propFirmSimulator.test.mjs                # Reglas, orden, DD, payouts, fee, riesgo, timeline, atajos de fecha y /fondeo
  propFirmAccount.test.mjs                  # Cuentas Prop Firm reales: SQL, defaults, presets, live tracking, informes y UI
  reportsExperience.test.mjs                # Layout uniforme, sin selector, Ambos/R y contrato del visor mensual
  reportsLightbox.e2e.mjs                   # E2E real: layout uniforme, visor mensual, Escape, temas y móvil
```

---

## Scripts y verificación

```bash
npm test          # 314 pruebas unitarias + 7 e2e: motor, riesgo en vivo, CSV, demo, sesiones, SQL, calendario, checklist diario, historial por sesión, PnL mensual, tema, /informes (layout uniforme, Ambos y visor mensual), Axi Select, simulador, cuentas reales de Fondeo y conversión USD → COP
npm run typecheck # tsc --noEmit
npm run build     # build de producción Next.js 16
npm run dev       # desarrollo
npm run start     # servidor de producción
npm run icons     # regenerar iconos PWA
```

Estado verificado de esta evolución:

- `npm test` ✅ **314/314 unitarias + 7/7 e2e** (incluye pruebas de `/informes`: layout uniforme de Diario/Semanal/Mensual con el rail estándar de 254 px, ausencia del selector RESULTADOS PRINCIPALES, modo Ambos fijo en cuenta activa (R + USD + COP) y R puro en consolidado, visor mensual a pantalla completa con canvas 3× (4800 × 2700), tamaño máximo del canvas (`max-w-[98vw]` / `max-h-[calc(100dvh-52px)]`), barra compacta de 44 px, zoom 1,6× con doble clic/doble toque y arrastre, navegación de meses por botones y flechas, Escape, retorno de foco, temas Día/Noche, móvil vertical y móvil horizontal; pruebas del simulador de Cuentas de Fondeo CFDs: presets, validación, días mínimos, reset de fases y trailing, DD diario/total estático y trailing, orden intradía, quema en fondeada, payouts quincenal/mensual/a demanda, fee refund, arrastre de pérdidas, resumen anual, **doble riesgo evaluación → fondeada**, matriz 5×5 del buscador de riesgo y navegación, más atajos de fecha y timeline diaria con etapas, eventos, drawdowns y piso trailing; pruebas de cuentas Prop Firm reales: defaults y normalización PostgREST, presets y etapas, insignias con riesgo, progreso y días mínimos, DD restante estático/trailing y límites tocados, retirable Fondeada, mapeo desde /fondeo, informe de período, SQL/migración de 14 columnas, riesgo automático del proveedor, PNG y marcadores de UI; pruebas del checklist diario: progreso exacto por sistema, estados Ganada/Perdida/BE/Pendiente, exclusión de demo y otras fechas, varias operaciones por sesión, compatibilidad legada, orden intradía, sistemas sin activos, siguiente pendiente con vuelta, filtros Asia/Día-NY, búsqueda y formato compacto en R; pruebas del historial por sesión: filtrado estricto por `system_asset_id` con dos sesiones del mismo símbolo, sin respaldo legado, resumen de sesión con ganadas/perdidas/BE, Win Rate, PnL neto, redondeo y filtro + resumen integrados, además del orden 01..N y las etiquetas del selector; y pruebas de formato/conversión USD → COP, parseo de la preferencia, TRM en línea con timeout y equivalencias de Axi Select y Prop Firm).
- `npm run typecheck` ✅
- `npm run build` ✅ (rutas privadas estáticas `/`, `/bitacora`, `/calendario`, `/cuentas`, `/analitica`, `/fondeo`, `/historial`, `/ajustes`, `/activos`; `/login` se sirve dinámicamente).
- Revisión de `/fondeo` con Chrome headless y Supabase simulado local (fixture de prueba de 5.600 operaciones, 12 configuraciones de sesión): escritorio 1440 px y móvil 390 px, tema Día y Noche. Se comprobaron login, enlace lateral, menú móvil (Fondeo activo y barra inferior de 5 accesos), overflow horizontal 0, presets, cambio de sistema 1:0,5 ↔ 1:0,75, riesgo 2,5 % → quema con día/activo/DD, validación al quedarse sin activos, apertura de la metodología y ausencia de errores de consola. En la segunda iteración se verificaron además los atajos de fecha (inicio del historial, trimestres, ±1 mes con límites, mes aleatorio y fecha manual), la gráfica con sus líneas de referencia e hitos, el tooltip con snap en Fase 2 / retiro / quema (y sin robar el hover a días normales), el conmutador Solo evaluación ↔ completa (y su deshabilitado en directo a fondeada) y el tooltip táctil en móvil. Capturas: `docs/screenshots/fondeo-desktop-noche.png`, `fondeo-fecha-inicio.png`, `fondeo-curva-noche.png`, `fondeo-curva-dia.png`, `fondeo-payouts-noche.png`, `fondeo-quemada-noche.png`, `fondeo-movil-dia.png` y `fondeo-movil-tooltip.png`.
- Revisión de Cuentas de Fondeo CFD reales con Chrome headless y Supabase simulado local con escrituras en memoria (mismo fixture de 5.600 operaciones; cuenta Estándar + Prop Firm en Fase 1 con 26/30 días y 38 % del objetivo 8 %, más una cuenta Fondeada con split 80 %): escritorio 1440 px y móvil 390 px, tema Día y Noche. Se comprobaron las insignias de etapa en `/cuentas` y en el selector de cuenta, la precarga del formulario de edición, los 4 presets, el cambio de tipo excluyente, Fondeada Directa con campos de evaluación deshabilitados y el alta desde `/cuentas`. Editar la etapa de Fase 1 a Fase 2 actualizó el Panel al objetivo del 5 % y 60 % completado (26/30 días). Panel Fase 1: $3.000 / $8.000, 38 % completado, DD diario restante $5.150 y DD total estático restante $13.000; Panel Fondeada: Ganancia Neta Retirable $2.400 = $3.000 × 80 %, DD total trailing restante $6.700 sobre un máximo de $107.000. `/informes` mensual mostró Ganancia Neta Retirable $3.200 ($4.000 × 80 %). El botón de `/fondeo` creó una cuenta real con capital 10.000, 2 fases, 8/5 %, DD 4/8 %, fecha 2024-01-02, reglas de activos y activa; el alta de Fondeada Directa desde `/cuentas` guardó fases 0, etapa 3 y 12 pares. Overflow horizontal 0 en 1440/390 y sin errores de runtime, consola ni respuestas ≥ 400. Capturas: `docs/screenshots/fondeo-cuenta-panel-noche.png`, `fondeo-cuenta-panel-fondeada.png`, `fondeo-cuenta-panel-dia.png`, `cuentas-prop-firm-editar-dia.png`, `fondeo-guardar-cuenta-real.png`, `informes-prop-retiro.png` y `fondeo-cuenta-movil.png`.
- Revisión de «Día aleatorio» en Chrome con el fixture de 5.600 operaciones (700 días operativos de la selección por defecto): 24 pulsaciones consecutivas devolvieron fechas exactas `YYYY-MM-DD` con trades de la selección, ninguna repitió el día seleccionado anterior y aparecieron días de lunes a viernes y del 2 al 31 del mes; el botón queda junto a «Mes aleatorio», visible y sin overflow en 390 px, sin errores de consola.
- Revisión del Asistente Visual de Cierre Diario en Chrome headless con Supabase simulado local (2 sistemas × 12 sesiones, 8/12 registradas en el primero y 0/12 en el segundo): escritorio 1440 px, móvil 390 px y 320 px, temas Día y Noche. Se comprobaron los chips 01–12 con estados y colores, clic en chip pendiente con scroll/highlight y foco en «Ganada», registro rápido con insignia «Registrado hoy», auto-avance al siguiente pendiente, filtros Todos/Solo pendientes/Asia/Día-NY + buscador, cierre 12/12 en verde con «Completado», navegación de fecha y cambio de sistema, sin overflow horizontal ni errores de página/consola.
- Revisión del Historial por Activo · Sesión en Chrome headless con Supabase simulado local (2 sistemas × 12 sesiones, con BTCUSD · Noche y BTCUSD · Día compartiendo símbolo y HK50 · Londres sin operaciones): escritorio 1440 px, móvil 390 px y 320 px, temas Día y Noche. Se comprobaron las 13 opciones del selector en orden 01–12, el clic en «Historial» desde la tarjeta 02 con scroll suave hasta el resumen y la lista, 14 operaciones de BTCUSD · Noche sin mezclar las 3 de BTCUSD · Día, el resumen exacto (14 / 9 ganadas / 3 perdidas / 2 BE / Win Rate 64,3% / +1,50 R), el cambio a BTCUSD · Día (3 / 1 / 2 / 0 / 33,3% / −1,50 R), la inclusión de demo (15 / 10 / 64,3% → 66,7% / +2,00 R), «Limpiar filtro» volviendo a las últimas 12 de 22, la sesión vacía con resumen en ceros y mensaje, y el reinicio del filtro al cambiar de sistema, sin overflow horizontal ni errores de página/consola.
- Revisión con navegador real y Supabase simulado local: 2.200 operaciones, 2 cuentas, escritorio 1440 px y móvil 390 px, tema Día y Noche. Se comprobaron input/coma decimal, slider, presets, interés compuesto, Restaurar, inválidos, reinicio al cambiar de cuenta, navegación Panel↔Análisis↔Calendario, Montecarlo, guardado/recarga y ausencia de overflow horizontal.
- SQL ✅ en PostgreSQL efímero (PGlite 0.6.4): `schema_supabase.sql` completo + re-ejecución + bootstrap + segunda sesión/regla/trade; y `migration_multi_sesion.sql` sobre el esquema anterior real con 2/2 trades y 5/5 reglas conservadas, regla pausada intacta, configuración huérfana recreada y segunda ejecución sin cambios (ver arriba).
- SQL ✅ en PGlite: `migration_prop_firm_accounts.sql` ejecutada dos veces sobre una tabla `portfolios` previa deja los defaults pedidos (es_prop_firm false; fases 2; etapa 1; 8/5; 3 días; 5/10 DD; static; 80 % split; biweekly; fee 0), acepta una configuración personalizada y rechaza valores inválidos de fases, etapa, tipo de DD, frecuencia y Profit Split.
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
