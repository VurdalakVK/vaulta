# Vaulta

Control financiero personal, **local-first**. Una app para entender en qué se va el
dinero: cuentas, movimientos, presupuestos, objetivos e informes. Todo se guarda en
tu navegador — sin registro, sin servidor y sin telemetría.

Inspirada en la experiencia de [Whisper Money](https://whisper.money/dashboard).

![Resumen](docs/dashboard.png)

## Puesta en marcha

```bash
pnpm install
pnpm dev
```

Abre `http://localhost:5178`.

Para compilar la versión de producción:

```bash
pnpm build     # genera dist/
pnpm preview   # sirve dist/
```

## Qué incluye

**Resumen** — patrimonio neto con gráfica y selector de rango, variación mensual,
ingresos y gastos del mes, tasa de ahorro, reparto por categoría, tarjetas de cuentas,
presupuestos en curso, últimos movimientos, flujo de caja de 6 meses y objetivos.

**Transacciones** — búsqueda por texto, filtros por mes, cuenta, categoría y tipo,
ordenación, agrupación por día con el neto de cada jornada, selección múltiple para
categorizar o eliminar en bloque, edición en línea, paginación y exportación a CSV.

**Presupuestos** — límite mensual por categoría con barra de progreso, marca de ritmo
esperado, proyección de cierre y aviso de exceso. Los gastos sin presupuesto se listan
aparte para asignarles un límite.

**Informes** — flujo de caja de 12 meses, comparativa por categoría frente al mes
anterior, comercios con más gasto, patrón por día de la semana, gasto diario y
exportación del informe.

**Cuentas** — corrientes, ahorro, tarjetas, inversión, inmuebles y préstamos. Saldo
actual, evolución de 60 días, uso del crédito, ocultar del resumen y archivar.

**Tarjetas** — cada tarjeta tiene su ciclo (día de corte y de vencimiento). Los gastos
se agrupan por estado de cuenta, se ve cuánto hay que pagar del último corte, lo que
va en curso y las compras a meses sin intereses. Ver más abajo.

**Intereses de ahorro** — las cuentas de ahorro pueden devengar un interés anual con
la frecuencia de abono que elijas (diaria, semanal, mensual, trimestral o anual). El
saldo solo cambia cuando toca el abono, y los intereses cuentan como ingreso del mes
en que se acreditan. Ver más abajo.

**Objetivos** — metas con fecha límite, progreso, aportación mensual necesaria y
registro de aportaciones (también retiradas).

**Reglas** — categorización automática por descripción o comercio (contiene, empieza
por, es exactamente), con vista previa de cuántos movimientos coinciden.

**Categorías** — icono, color y límite propios, separadas en gastos e ingresos.

**Ajustes** — tema claro/oscuro/sistema, moneda, modo privacidad, exportar e importar
JSON, restaurar los datos de ejemplo o empezar de cero.

## Detalles que quizá te interesen

- **Modo privacidad**: sustituye todos los importes por `•••••`. Está implementado en
  el formateador, no en los componentes, así que ninguna pantalla puede filtrar una
  cifra por descuido.
- **Persistencia**: el estado vive en `localStorage` bajo `vaulta.state.v1`. Debounce
  de 120 ms para no golpear el almacenamiento en cada pulsación.
- **Datos de ejemplo**: 11 meses deterministas (~550 movimientos) con nómina,
  hipoteca, tarjeta que se liquida cada mes y variaciones de mercado *excluidas* de
  las estadísticas pero incluidas en el saldo.
- **Transferencias**: no cuentan como ingreso ni como gasto; mueven las dos cuentas.
- **Atajos**: `N` nuevo movimiento, `P` modo privacidad, `/` buscar, `Esc` cerrar.

## Intereses de ahorro

En una cuenta de tipo *Ahorro* puedes activar «Generar intereses» e indicar el
porcentaje anual, si es **nominal (TIN)** o **efectivo (TAE)**, cada cuánto se abona y
desde qué fecha devenga.

El cálculo es **virtual**: no crea movimientos, se recalcula al vuelo a partir del
saldo real de cada día.

![Intereses en una cuenta de ahorro](docs/intereses.png)

- **Devengo diario**: cada día el saldo genera `saldo × tipo/365` (o
  `saldo × ((1+TAE)^(1/365) − 1)`). Una aportación a mitad de periodo empieza a rentar
  desde el día siguiente.
- **Abono según la frecuencia**: lo devengado se suma al saldo al cerrar el periodo
  (diario, semanal, mensual, trimestral o anual) y desde ahí capitaliza.
- **Cuenta como ingreso** del mes en que se abona, en la categoría *Intereses*.

Con 18.400 € al 7 % durante un año:

| Frecuencia | Interés | Equivale a |
|---|---|---|
| Abono anual | 1.288,00 € | 7,00 % TAE |
| Abono mensual | 1.330,14 € | 7,23 % TAE |
| Abono diario | 1.334,00 € | 7,25 % TAE |
| 7 % TAE con abono diario | 1.287,98 € | 7,00 % TAE |

Como no son movimientos, no aparecen en el listado de Transacciones: ahí verás una nota
con lo generado en el mes, y en *Cuentas* cada cuenta muestra su tipo, su TAE
equivalente y el total acumulado. El saldo de la cuenta, el patrimonio neto y las
gráficas sí los incluyen.

## Tarjetas de crédito

En la cuenta de tipo *Tarjeta* se configuran el **día de corte** y el **día de
vencimiento**. Con eso, los gastos se agrupan en estados de cuenta en lugar de meses:
un periodo va desde el día siguiente al corte anterior hasta el corte actual
(inclusive). En el detalle de periodos se ve el cargo de cada corte, si está pagado y
el desglose de cada compra.

Los pagos se imputan al corte pendiente más antiguo, de modo que cada periodo cuadra:
`cargos − pagado = pendiente`.

Tres cifras, siempre distintas y siempre visibles:

| Cifra | Qué es |
|---|---|
| **A pagar** | El saldo al corte pendiente: lo que vence el día de vencimiento |
| **En curso** | Lo cargado desde el último corte; irá al siguiente estado |
| **Deuda total** | Todo lo que debes, incluidas las cuotas que aún no se han cargado |

### Compras a meses sin intereses

Al registrar un gasto en una tarjeta aparece «A meses sin intereses». La deuda completa
se registra en el momento de la compra —el patrimonio refleja lo que debes de verdad— y
el motor de estados de cuenta cobra una cuota por periodo desde el corte en que cae la
compra. La última cuota absorbe el redondeo, así que la suma siempre da el importe
exacto.

En el listado de movimientos la compra se marca como `12× sin intereses`, y el detalle
de periodos muestra cada cuota como `3/12`.

## Stack

React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · Recharts · React Router ·
lucide-react.
