# Gestor de gastos

La plata de Juan y su esposa en una sola app, en el teléfono: **sus cuentas**
—Juancito Ads (la agencia), Baby Caleb (la tienda de pañales), Hogar y las que
creen aparte, como una de ahorro—, con vista por mes, por año, por cuenta y
todo junto. Corre sobre Cloudflare, sin
Google ni servicios de terceros.

- **Registrar en tres toques.** Botón +, monto, cuenta, categoría. Listo.
- **Mover plata entre cuentas.** Botón + → *Mover*: baja en una cuenta y sube
  en la otra (al ahorro, por ejemplo). No es gasto ni ingreso, así que no toca
  la ganancia. Un pago fijo como *Ahorro empresa* puede marcarse para ir a otra
  cuenta: al tocar *Listo* la plata se mueve en vez de gastarse.
- **Ahorro del negocio o de ustedes.** Al crear una cuenta de ahorro se elige de
  quién es: de un negocio (su reserva) o de nosotros. La app etiqueta sola cada
  movimiento: dentro del mismo negocio es *transferencia*; de un negocio a lo de
  ustedes es *retiro de los dueños* (no es gasto ni baja la ganancia, pero queda
  contado: el Resumen dice cuánto sacaron de cada negocio en el mes y en el año).
- **Pagos fijos.** Mensuales, por quincena (el 15 y el 30) o anuales. Cada mes
  aparecen como pendientes; al tocar *Listo* se vuelven movimiento.
  *Esta quincena* muestra lo que falta pagar y cobrar.
- **Cierre de mes.** Se anota el saldo real del banco de cada cuenta, la app
  calcula el diezmo (12 %) y la generosidad (1 %), congela el mes y abre el
  siguiente. Solo Juan reabre.
- **Resumen.** Ingresos, gastos, ganancia y capital por cuenta; cambio contra el
  mes anterior; *a dónde va cada dólar*; el año completo.
- **Ajustar saldo de hoy.** En Inicio, junto a *En el banco*, Juan anota lo que
  dice el banco de cada cuenta sin cerrar el mes, y el estimado parte de ahí.
- **Deudas** con abonos, **ingresos esperados** y **renta**: Excel anual por
  cuenta con lo deducible y si tiene foto del recibo, para el contador.
- **Dos personas, cada una con su permiso.** Juan elige qué cuentas ve y
  registra su esposa (las cuentas nuevas las ven los dos); ella no borra lo que
  cargó otro ni cierra meses. Todo queda en la bitácora.
- **En vivo.** Lo que carga uno aparece en el teléfono del otro sin refrescar.
- **Desde Claude.** Un servidor MCP con una clave por persona: registrar,
  mover plata entre cuentas, consultar el resumen, marcar pagos, buscar
  movimientos, y cambiar o cancelar pagos fijos y clientes.
- **Instalable.** PWA: se agrega a la pantalla de inicio y abre como app.

El código nació del gestor de Abrinay
([abrinay1997-stack/Gestor-de-Gastor](https://github.com/abrinay1997-stack/Gestor-de-Gastor)),
usado con su permiso, y se rehízo para estas cuentas. Sus datos no vienen
con él. Las cuentas, categorías y pagos fijos salen de la planilla de Juan
(`worker/plantilla.ts`), y los cierres de agosto, octubre y noviembre de 2026
vienen importados del Excel.

URL: https://gestor-de-gastos.juanarrietabusiness.workers.dev

## Cómo está armado

| Pieza | Tecnología | Por qué |
|---|---|---|
| Frontend | React 19 + Vite + Tailwind 4 | Pensado primero para el teléfono |
| API + hosting | Cloudflare Workers | Un solo Worker sirve la app, la API y el MCP |
| Base de datos | Cloudflare D1 (SQLite) | Relacional, con integridad referencial real |
| Tiempo real | Durable Object + WebSocket | Una única instancia por hogar |
| Sesiones | PBKDF2 + cookie HttpOnly | Propio, sin proveedor de identidad externo |
| Pagos del mes | Cron diario | Deja listos los pendientes de cada mes |

```
shared/      Lo que usan cliente y servidor: tipos, quincenas, dinero, Excel
worker/      API, acceso por rol, plantilla de las cuentas, MCP, cron
  routes/      Una ruta por módulo: movimientos, recurrentes, deudas,
               resumen y cierre, renta, consejero
src/         Interfaz: Inicio, Movimientos, Resumen, Más (y sus secciones)
migrations/  Esquema de D1 (0014 agrega las cuentas sin borrar nada viejo; 0016, mover plata; 0017, de quién es un ahorro)
scripts/     Pruebas de punta a punta de cada fase
```

## Desplegar

La infraestructura ya está creada y los secretos ya están cargados. Para publicar
basta con apretar un botón.

```
push / pull request  ──>  Verificar  (tipos + tests + build)
                              │
botón "Run workflow"  ──>  Verificar  ──>  Publicar en Cloudflare
                                            (solo si lo anterior esta en verde)

botón "Run workflow"  ──>  Probar tiempo real  (contra producción, cuando quieras)
```

Hacer merge de un pull request **no publica**: solo verifica.

### Lo que ya esta hecho

| | Estado |
|---|---|
| Base de datos `gastos-db` | creada en la cuenta de Cloudflare de Juan (region ENAM) |
| `database_id` en `wrangler.toml` | escrito (`34985d23-c6cc-4c31-8005-da551781a9cc`) |
| Esquema (las migraciones) | lo aplica el workflow **Publicar** en cada despliegue |
| Workflows de CI y despliegue | listos |

### Los secretos

**Settings → Secrets and variables → Actions → pestaña Secrets →
*New repository secret***

| Nombre | De donde sale |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | panel de Cloudflare, ver abajo |
| `CLOUDFLARE_API_TOKEN` | panel de Cloudflare, ver abajo |
| `SETUP_KEY` | la inventas tú |

**`CLOUDFLARE_ACCOUNT_ID`**

1. [dash.cloudflare.com](https://dash.cloudflare.com)
2. Menú izquierdo → **Compute (Workers)**
3. A la derecha aparece **Account ID**, con botón de copiar

También está en la URL del panel:
`dash.cloudflare.com/`**`<esto es tu account id>`**`/workers`

**`CLOUDFLARE_API_TOKEN`**

1. [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens)
2. **Create Token**
3. Plantilla **Edit Cloudflare Workers** → **Use template**
4. Agrégale un permiso que la plantilla no siempre trae:
   **Account** → **D1** → **Edit**
5. *Account Resources*: tu cuenta. *Zone Resources*: todas, o ninguna si no
   vas a usar dominio propio
6. **Continue to summary** → **Create Token**
7. **Cópialo ahora**, Cloudflare no lo vuelve a mostrar

| Permiso | Para que |
|---|---|
| Account → Workers Scripts → Edit | publicar el Worker y el Durable Object |
| Account → D1 → Edit | aplicar futuras migraciones |
| Account → Account Settings → Read | que wrangler identifique la cuenta |
| Zone → Workers Routes → Edit | solo con dominio propio |

**`SETUP_KEY`**

La inventas tú. Habilita a crear el hogar la primera vez, y una sola vez:
después de creado, el endpoint de instalación rechaza cualquier intento. Que
sea larga y no la uses en ningun otro lado.

### Publicar

1. Pestaña **Actions**
2. **Publicar** en la lista de la izquierda
3. **Run workflow** → elige la rama → **Run workflow**

Corre los tests y, solo si pasan, publica y comprueba que la app responda. El
resumen de la corrida te muestra la URL.

### Crear el hogar

Entra a la URL. Te pide la `SETUP_KEY`, tu nombre, email y contraseña. Al
entrar, la app arma sola las tres cuentas con sus categorías y pagos fijos.
Después, en **Más → Personas**, le creas el usuario a tu esposa, eliges qué
cuentas ve y le pasas email y contraseña.

### Instalarla en el telefono

- iPhone: Safari → Compartir → *Agregar a inicio*
- Android: Chrome → menu → *Instalar aplicacion*

### Ajustes opcionales

**Pedir tu aprobacion antes de publicar.** Settings → Environments →
`produccion` → *Required reviewers*, agrégate. El workflow corre los tests y
después espera que toques *Approve*.

**Publicar al mergear a main.** En `.github/workflows/deploy.yml` descomenta:

```yaml
  # push:
  #   branches: [main]
```

Los tests siguen siendo obligatorios: la barrera es `needs: verificar`, no el
disparador.

**Usar otra base de datos.** Define la variable `CLOUDFLARE_D1_DATABASE_ID` en
Settings → Secrets and variables → Actions → pestaña *Variables*. El workflow
la prefiere sobre lo que diga `wrangler.toml`.

**Dominio propio.** Agrega al final de `wrangler.toml`:

```toml
[[routes]]
pattern = "gastos.tudominio.com"
custom_domain = true
```

## Desarrollo local

```bash
npm run db:init:local        # crea las tablas en la base local
echo 'SETUP_KEY = "clave-de-prueba"' > .dev.vars
npm run dev                  # http://localhost:8787
```

`npm run dev` levanta el Worker con D1 y Durable Objects simulados. Para
trabajar solo en la interfaz, `npm run dev:web` arranca Vite con recarga en
caliente y redirige `/api` al Worker.

```bash
npm test        # tests de quincenas, dinero, contraseñas y Excel
npm run lint    # tipos del cliente y del Worker
```

### Pruebas de punta a punta

Cada fase del plan tiene su prueba contra un `wrangler dev` local con la base
limpia (borrar `.wrangler/state` antes de cada una):

| Prueba | Qué comprueba |
|---|---|
| `prueba-fase1.mjs` | Cuentas, registro rápido y que la esposa no vea lo que no le toca |
| `prueba-fase2.mjs` | Pagos fijos y quincenas: diciembre da los mismos totales que el Excel |
| `prueba-fase3.mjs` | Cierre de diciembre: la fila del RESUMEN, diezmo, y enero abierto |
| `prueba-fase4.mjs` | El MCP: registrar un gasto y pedir el resumen desde Claude |
| `prueba-fase5.mjs` | El Excel anual de renta abre bien (openpyxl y LibreOffice) |
| `prueba-ajuste.mjs` | Ajustar el saldo de hoy: el estimado, los permisos y el cierre |
| `prueba-pagos-fijos.mjs` | Cambiar, cancelar y renombrar desde Claude, con el caso real de Juancito: sin duplicar lo ya cobrado |
| `prueba-cuentas.mjs` | Crear cuentas (como la de ahorro): sus categorías, el saldo de hoy, el patrimonio, que la vean los dos y los nombres repetidos |
| `prueba-traspasos.mjs` | Mover plata: los saldos de las dos cuentas, que no sea gasto ni toque la ganancia, permisos, cambiar y borrar, el pago fijo que va al ahorro (listo y deshacer), mes cerrado y `mover_plata` desde Claude |
| `prueba-retiros.mjs` | Ahorro del negocio o de ustedes: las etiquetas solas (transferencia, retiro, aporte), los retiros del mes y del año en el Resumen, que cambie la etiqueta al cambiar de quién es, el pago fijo que es retiro y Claude |
| `prueba-consejero.mjs` | El consejero contra un Claude de mentira, sin gastar |

```bash
npx wrangler d1 migrations apply gastos-db --local
npx wrangler dev --local --port 8805
node scripts/prueba-fase1.mjs http://127.0.0.1:8805
```

El consejero necesita la clave de mentira apuntando al servidor falso:
`npx wrangler dev --local --port 8860 --var ANTHROPIC_API_KEY:prueba
--var ANTHROPIC_BASE_URL:http://127.0.0.1:8861`.

### Comprobar el tiempo real

En local wrangler simula los WebSockets; lo que puede fallar de verdad (la
hibernación, que las dos personas caigan en la misma instancia del hogar, el
upgrade detrás del borde) solo existe en producción. Para eso está **Actions →
Probar tiempo real → Run workflow** (prueba la URL de workers.dev, o la que
pongas en la variable `URL_APP` si algún día usas dominio propio). Siembra un hogar de prueba con
prefijo `__smoke__`, abre dos WebSockets, registra y borra un gasto, comprueba
que el aviso llegue al otro lado, y borra todo.

### Publicar a mano

`npm run deploy` publica directo desde tu máquina, sin pasar por los tests. Es
una salida de emergencia: lo normal es el workflow **Publicar**, que verifica
antes.

## Decisiones que conviene conocer

**La plata se guarda en enteros.** Cada monto es un entero de centavos. En
JavaScript `0.1 + 0.2` no da `0.3`, y con plata ese error se acumula en
silencio.

**Las fechas son de Panamá.** «Hoy», la quincena y el mes se calculan en
UTC−5, así un gasto de las 9 de la noche no cae en el día siguiente.

**Los pagos fijos generan pendientes, no movimientos.** Un pago fijo es una
promesa; el movimiento existe recién cuando alguien toca *Listo*, con el monto
real. Si se pagó otro monto, se anota ese; *Deshacer* vuelve al planeado.

**La quincena reparte el centavo impar al 15.** $215.01 por quincena se parte
en $107.51 el 15 y $107.50 el 30, y la suma da exacta.

**Un mes cerrado no se toca.** Ni crear, ni editar, ni borrar, ni deshacer.
Para corregir, Juan reabre, corrige y vuelve a cerrar. Los meses que vinieron
del Excel conservan su fila aunque se reabran.

**El capital del mes en curso es estimado.** Sale de lo último que se anotó
del banco —un cierre o un *ajustar saldo de hoy*, lo más nuevo— más lo que
pasó después, y la app lo dice. Después de un ajuste cuenta lo que tiene fecha
posterior, o la misma fecha pero se registró después: un gasto de ayer que se
anota tarde ya estaba en el saldo del banco y no se descuenta otra vez. Un
cierre vale por el fin de su mes, así que manda sobre un ajuste hecho dentro
de ese mes.

**Las tablas viejas siguen ahí.** La migración 0014 solo agrega; lo de la
versión anterior queda intacto en la base.

## Claude por MCP

En **Más → Claude** cada persona crea su clave (se muestra una sola vez) y la
pega en Claude como conector, con la URL `…/mcp/<clave>`. Herramientas:
registrar movimiento, mover plata entre cuentas, ver resumen, ver cuentas
(`ver_libros`), pagos pendientes, marcar
pagado, ver pagos fijos, agregar pago fijo, cambiar o cancelar un pago fijo,
agregar cliente, renombrar o archivar cliente, buscar movimientos, deudas, y
—solo Juan— ajustar el saldo de hoy y cerrar mes. Cada clave ve lo mismo que
su dueño en la app, y lo que se registra queda a su nombre en la bitácora.
Los nombres de las herramientas y el parámetro `libro` siguen igual que antes
para no romper lo que ya está conectado; las descripciones dicen «cuenta».

Cambiar un pago fijo vale desde el mes en curso: lo pendiente se rehace con
los datos nuevos y lo ya pagado o cobrado se queda. Si pasa de "por quincena"
a "una vez al mes" (o al revés) con una parte ya cobrada, ese mes no se crea
el pago con la forma nueva, para no cobrarlo dos veces. Renombrar un cliente
también renombra sus pagos fijos que se llamaban igual.

## El consejero

**Más → Consejero** le pregunta a Claude sobre tu plata, en vivo. Lo que lo
hace útil no es el modelo: es que el Worker le manda **tus números ya
calculados** —los tres últimos meses por cuenta, lo pendiente y las deudas, con
las mismas funciones que dibujan el Resumen—, así que «¿Baby Caleb da o lo
estamos financiando?» se responde con tus montos. Cada persona solo le pasa
las cuentas que ve. Cuando una pregunta necesita el detalle, tiene una herramienta para
buscar movimientos en la base; no inventa el detalle a partir de los totales.

Para encenderlo hace falta una clave de la API de Claude, cargada **una sola
vez** como secreto de GitHub:

1. Crea la clave en [platform.claude.com](https://platform.claude.com) →
   *API Keys* → *Create Key*, y cárgale saldo en *Billing*.
2. En el repo: Settings → Secrets and variables → Actions → *New repository
   secret*, con el nombre `ANTHROPIC_API_KEY`.
3. Actions → **Publicar** → *Run workflow*. El workflow se la pasa a
   Cloudflare.

(Desde una terminal también sirve `wrangler secret put ANTHROPIC_API_KEY`.)

La clave nunca llega al navegador: el navegador le habla al Worker, y el Worker
le habla a Claude. Sin la clave la app funciona igual y la pestaña lo dice.

Cuesta plata por pregunta —es la API de Anthropic, no una suscripción—, aunque
poca: el contexto viaja marcado para caché, así que a partir del segundo turno
de una conversación se cobra una fracción. La conversación no se guarda en
ningún lado: vive mientras la pantalla esté abierta.

Orienta con principios —colchón antes que inversión, deuda cara antes que
inversión, los impuestos de un negocio son plata ajena— y no recomienda
productos ni predice mercados. No es un asesor matriculado, y lo dice.

## Privacidad

Los datos viven en tu propia base de D1, en tu cuenta de Cloudflare. No hay
analítica ni rastreadores. La única llamada a un servicio externo es la del
consejero, y solo cuando le preguntas algo: ahí van tus números resumidos a la
API de Anthropic. Sin la clave, esa llamada no existe. Nada se manda a la DGI.
La app no se puede indexar y no tiene registro público: las únicas dos cuentas
son las que creas tú.

Desde **Más → Renta** te llevas el Excel de cada cuenta cuando quieras.
