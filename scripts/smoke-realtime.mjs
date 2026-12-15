/**
 * Prueba de humo del tiempo real, contra el Cloudflare de produccion.
 *
 * En local los Durable Objects estan simulados por wrangler. Que el WebSocket
 * funcione ahi no demuestra que funcione de verdad: la hibernacion, el
 * enrutado a una unica instancia global y el upgrade de protocolo detras del
 * borde solo existen en produccion. Esta prueba los ejercita de verdad.
 *
 * Que hace:
 *   1. Siembra en D1 un hogar de prueba: un libro, dos personas y sus sesiones.
 *   2. Abre dos WebSockets, uno por persona, como si fueran dos telefonos.
 *   3. Una registra un gasto por HTTP, sin tocar su WebSocket.
 *   4. Comprueba que a la OTRA le llega el aviso sola (y que vuelve a la
 *      primera, para que se actualicen sus otros dispositivos).
 *   5. Lo borra y comprueba que el aviso tambien llega.
 *   6. Borra todo lo sembrado, pase lo que pase.
 *
 * El hogar de prueba usa ids con prefijo __smoke__ y se borra al final. El
 * borrado en cascada se lleva personas, libro, movimientos y bitacora.
 *
 * Para probar el script sin tocar produccion:
 *   D1_ALCANCE=--local URL_APP=http://127.0.0.1:8805 node scripts/smoke-realtime.mjs
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const URL_APP = process.env.URL_APP;
const BASE = 'gastos-db';
// --remote en CI; --local permite validar el script antes de mandarlo.
const ALCANCE = process.env.D1_ALCANCE ?? '--remote';

if (!URL_APP) {
  console.error('Falta URL_APP');
  process.exit(1);
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('hex');

const HOGAR = `__smoke__${randomUUID().slice(0, 8)}`;
const ANA = `${HOGAR}__ana`;
const BETO = `${HOGAR}__beto`;
const LIBRO = `${HOGAR}__libro`;
const tokenAna = token();
const tokenBeto = token();

/** Ejecuta SQL contra la base remota via wrangler. */
function sql(texto, etiqueta) {
  const archivo = `/tmp/smoke-${randomUUID()}.sql`;
  writeFileSync(archivo, texto);
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', BASE, ALCANCE, `--file=${archivo}`, '-y'], {
      stdio: 'pipe', encoding: 'utf8',
    });
    console.log(`  ${etiqueta}: ok`);
  } finally {
    try { unlinkSync(archivo); } catch {}
  }
}

function sembrar() {
  const t = Date.now();
  const vence = t + 3_600_000;
  sql(`
    INSERT INTO household (id, name, currency, created_at)
      VALUES ('${HOGAR}', 'Prueba de humo', 'USD', ${t});
    INSERT INTO member (id, household_id, email, password_hash, password_salt, iterations, display_name, color, created_at, rol)
      VALUES ('${ANA}',  '${HOGAR}', '${ANA}@smoke.test',  'x', 'x', 1, 'Ana',  '#10b981', ${t}, 'dueno'),
             ('${BETO}', '${HOGAR}', '${BETO}@smoke.test', 'x', 'x', 1, 'Beto', '#6366f1', ${t}, 'miembro');
    INSERT INTO session (token_hash, member_id, created_at, expires_at, user_agent)
      VALUES ('${sha256(tokenAna)}',  '${ANA}',  ${t}, ${vence}, 'smoke'),
             ('${sha256(tokenBeto)}', '${BETO}', ${t}, ${vence}, 'smoke');
    INSERT INTO libro (id, household_id, nombre, tipo, creado_en)
      VALUES ('${LIBRO}', '${HOGAR}', 'Hogar de prueba', 'hogar', ${t});
    INSERT INTO permiso (member_id, libro_id) VALUES ('${BETO}', '${LIBRO}');
  `, 'sembrar datos de prueba');
}

function limpiar() {
  // Primero los movimientos (no cuelgan del libro en cascada), despues el
  // hogar, que se lleva personas, sesiones, libro, permisos y bitacora.
  sql(`DELETE FROM movimiento WHERE household_id = '${HOGAR}';
       DELETE FROM household WHERE id = '${HOGAR}';`, 'borrar datos de prueba');
}

/** Abre un WebSocket autenticado y espera a que el servidor salude. */
function conectar(nombre, tk) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${URL_APP.replace(/^http/, 'ws')}/api/live`, {
      headers: { Cookie: `gg_session=${tk}` },
    });
    const recibidos = [];
    const plazo = setTimeout(() => reject(new Error(`${nombre}: no llego el saludo`)), 20_000);

    ws.addEventListener('message', (ev) => {
      if (ev.data === 'pong') return;
      const e = JSON.parse(ev.data);
      recibidos.push(e);
      if (e.kind === 'hello') {
        clearTimeout(plazo);
        console.log(`  ${nombre}: conectado`);
        resolve({ ws, recibidos });
      }
    });
    ws.addEventListener('error', (e) => {
      clearTimeout(plazo);
      reject(new Error(`${nombre}: ${e.message ?? 'error de WebSocket'}`));
    });
  });
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let fallo = null;

  console.log('1. Sembrando hogar de prueba...');
  sembrar();

  let conexiones = [];
  try {
    console.log('\n2. Conectando los dos "telefonos"...');
    const ana = await conectar('Ana', tokenAna);
    const beto = await conectar('Beto', tokenBeto);
    conexiones = [ana.ws, beto.ws];

    // Le da un instante al Durable Object para registrar a los dos.
    await esperar(500);

    console.log('\n3. Ana registra un gasto por HTTP (sin tocar su WebSocket)...');
    const res = await fetch(`${URL_APP}/api/movimientos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `gg_session=${tokenAna}` },
      body: JSON.stringify({ libroId: LIBRO, tipo: 'gasto', monto: 12345, nota: 'Prueba de tiempo real' }),
    });

    if (!res.ok) throw new Error(`El alta fallo: HTTP ${res.status} ${await res.text()}`);
    const { movimiento } = await res.json();
    console.log(`  guardado: ${movimiento.id.slice(0, 8)}`);

    /** Espera un aviso de cambio hecho por Ana, a partir de cierta posicion. */
    const esperarAviso = async (quien, desde) => {
      const inicio = Date.now();
      while (Date.now() - inicio < 15_000) {
        const aviso = quien.recibidos.slice(desde).find((e) => e.kind === 'cambio' && e.by === ANA);
        if (aviso) return { aviso, demora: Date.now() - inicio };
        await esperar(200);
      }
      return null;
    };

    console.log('\n4. Esperando a que le llegue a Beto...');
    const llego = await esperarAviso(beto, 0);
    if (!llego) throw new Error('NO le llego a Beto: el tiempo real no funciona en produccion');
    console.log(`  LLEGO en ${llego.demora} ms: cambio en "${llego.aviso.que}"`);

    // Ana tambien tiene que recibirlo. No es redundante: es lo que hace que,
    // si tiene la app abierta en el celular y en la compu, las dos se
    // actualicen.
    const ecoEnAna = await esperarAviso(ana, 0);
    if (!ecoEnAna) throw new Error('El aviso no volvio a Ana: se romperia el multi-dispositivo');
    console.log('  tambien le vuelve a Ana (multi-dispositivo): correcto');

    console.log('\n5. Ana lo borra...');
    const antes = beto.recibidos.length;
    const del = await fetch(`${URL_APP}/api/movimientos/${movimiento.id}`, {
      method: 'DELETE', headers: { Cookie: `gg_session=${tokenAna}` },
    });
    if (!del.ok) throw new Error(`El borrado fallo: HTTP ${del.status}`);
    const baja = await esperarAviso(beto, antes);
    if (!baja) throw new Error('NO le llego la baja a Beto');
    console.log(`  la baja LLEGO en ${baja.demora} ms`);

    console.log('\n6. Comprobando presencia...');
    const presencia = beto.recibidos.filter((e) => e.kind === 'hello' || e.kind === 'presence').at(-1);
    console.log(`  en linea segun el servidor: ${presencia?.online?.length ?? 0} persona(s)`);

    console.log('\n══════════════════════════════════════════');
    console.log(' TIEMPO REAL CONFIRMADO EN PRODUCCION');
    console.log('══════════════════════════════════════════');
  } catch (e) {
    fallo = e;
    console.error(`\nFALLO: ${e.message}`);
  } finally {
    for (const ws of conexiones) { try { ws.close(); } catch {} }
    console.log('\n7. Limpiando...');
    try { limpiar(); } catch (e) { console.error(`  no se pudo limpiar: ${e.message}`); }
  }

  process.exit(fallo ? 1 : 0);
}

main();
