/**
 * "Ajustar saldo de hoy": que el saldo del banco parta del número real sin
 * cerrar ningún mes.
 *
 *   node scripts/prueba-ajuste.mjs http://127.0.0.1:8805   (base limpia)
 */

import { Cliente, URL_BASE, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
const base = await juan.get('/api/base');
const id = (nombre) => base.libros.find((l) => l.nombre === nombre).id;
const J = id('Juancito Ads');
const BC = id('Baby Caleb');
const H = id('Hogar');

const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);
const siguiente = (() => { const [a, m] = mes.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; })();
const dia = Number(hoy.slice(8));
const antes = dia > 1 ? `${mes}-${String(dia - 1).padStart(2, '0')}` : null;
const despues = dia < 28 ? `${mes}-28` : null;

const banco = async (quien = juan, per = mes) => {
  const r = await quien.get(`/api/inicio?periodo=${per}`);
  return Object.fromEntries(r.filas.map((f) => [f.libroId, f.capital]));
};
const gasto = (libroId, monto, fecha, nota) => juan.post('/api/movimientos', { libroId, tipo: 'gasto', monto, fecha, nota });

console.log('1. Antes de ajustar, el estimado sale del cierre de noviembre del Excel');
let b = await banco();
igual([b[J], b[BC], b[H]], [58000, 123000, 0], 'Juancito $580, Baby Caleb $1,230, Hogar $0');
await gasto(J, 10000, hoy, 'Antes del ajuste');
b = await banco();
igual(b[J], 48000, 'un gasto de $100 de hoy lo baja a $480');

console.log('\n2. Quién puede');
await esposa.post('/api/ajustes', { saldos: { [H]: 5000 } }, { esperar: 403 });
comprobar(true, 'la esposa no puede ajustar (403)');
await juan.post('/api/ajustes', { saldos: {} }, { esperar: 400 });
comprobar(true, 'sin ningún saldo responde 400');

console.log('\n3. Juan ajusta Juancito a $1,000');
const r1 = await juan.post('/api/ajustes', { saldos: { [J]: 100000 } });
igual([r1.ajustes.length, r1.ajustes[0].saldo, r1.ajustes[0].antes, r1.ajustes[0].fecha], [1, 100000, 48000, hoy],
  'guarda el saldo, con lo que estimaba la app ($480) y la fecha de hoy');
let ini = await juan.get(`/api/inicio?periodo=${mes}`);
let fJ = ini.filas.find((f) => f.libroId === J);
igual([fJ.capital, fJ.capitalEstimado], [100000, true], '"En el banco" de Juancito ahora es $1,000');
igual(ini.ajustes.map((a) => [a.libroId, a.saldo]), [[J, 100000]], 'Inicio trae el último ajuste');
igual([fJ.ingresos, fJ.gastos], [0, 10000], 'los totales del mes no cambian');
b = await banco();
igual([b[BC], b[H]], [123000, 0], 'los otros libros siguen igual');

console.log('\n4. Lo que pasa después del ajuste');
await gasto(J, 2500, hoy, 'Almuerzo después del ajuste');
igual((await banco())[J], 97500, 'un gasto de hoy registrado después lo baja a $975');
if (antes) {
  await gasto(J, 5000, antes, 'Se me había olvidado');
  igual((await banco())[J], 97500, 'un gasto de ayer registrado después NO lo baja (ya estaba en el banco)');
}
if (despues) {
  await juan.post('/api/movimientos', { libroId: J, tipo: 'ingreso', monto: 20000, fecha: despues, nota: 'Cobro futuro' });
  igual((await banco())[J], 117500, 'un cobro con fecha del 28 lo sube a $1,175');
}
const esperado = 97500 + (despues ? 20000 : 0);
const sig = await banco(juan, siguiente);
igual(sig[J], esperado, `el mes siguiente parte de ahí (${esperado / 100})`);
const anio = await juan.get(`/api/resumen/anio?anio=${mes.slice(0, 4)}`);
igual(anio.filas.find((f) => f.libroId === J && f.periodo === mes).capital, esperado, 'la vista del año dice lo mismo');

console.log('\n5. La esposa ve el saldo ajustado de sus libros, no el de Juancito');
await juan.post('/api/ajustes', { saldos: { [H]: 30000 } });
const deElla = await esposa.get(`/api/inicio?periodo=${mes}`);
igual(deElla.filas.map((f) => f.libroId).sort(), [BC, H].sort(), 'ella solo ve Baby Caleb y Hogar');
igual(deElla.filas.find((f) => f.libroId === H).capital, 30000, 'y el Hogar ajustado a $300');
comprobar(!deElla.ajustes.some((a) => a.libroId === J), 'sin el ajuste de Juancito');
await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 1234, nota: 'Farmacia' });
igual((await banco(esposa))[H], 28766, 'su gasto de hoy lo baja a $287.66');

console.log('\n6. Ajustar otra vez y quitar');
const r2 = await juan.post('/api/ajustes', { saldos: { [J]: 90000 } });
igual((await banco())[J], 90000 + (despues ? 20000 : 0), 'el ajuste más nuevo manda (lo del 28 se sigue sumando)');
await esposa.del(`/api/ajustes/${r2.ajustes[0].id}`, { esperar: 403 });
comprobar(true, 'la esposa no puede quitarlo (403)');
await juan.del(`/api/ajustes/${r2.ajustes[0].id}`);
igual((await banco())[J], esperado, 'al quitarlo vuelve al ajuste anterior');
await juan.del('/api/ajustes/no-existe', { esperar: 404 });
comprobar(true, 'quitar uno que no existe responde 404');

console.log('\n7. Desde Claude (MCP)');
const { clave } = await juan.post('/api/claves', { nombre: 'Claude' });
const { clave: claveElla } = await esposa.post('/api/claves', { nombre: 'Claude de Yuli' });
const rpc = async (k, method, params) => (await (await fetch(`${URL_BASE}/mcp/${k}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
})).json());
const herramientas = (await rpc(clave, 'tools/list')).result.tools.map((t) => t.name);
comprobar(herramientas.includes('ajustar_saldo'), 'Juan tiene ajustar_saldo');
const deEllaMcp = (await rpc(claveElla, 'tools/list')).result.tools.map((t) => t.name);
comprobar(!deEllaMcp.includes('ajustar_saldo'), 'la esposa no');
const mcp = (await rpc(clave, 'tools/call', { name: 'ajustar_saldo', arguments: { saldos: { 'baby caleb': 1450.75 } } })).result;
const texto = mcp.content.map((c) => c.text).join('\n');
comprobar(!mcp.isError && texto.includes('Baby Caleb: $1,450.75') && texto.includes('la app estimaba $1,230.00'), `responde: ${texto.split('\n')[1]}`);
igual((await banco())[BC], 145075, 'Baby Caleb queda en $1,450.75');
const resumen = (await rpc(clave, 'tools/call', { name: 'ver_resumen', arguments: { libro: 'Baby Caleb' } })).result.content[0].text;
comprobar(resumen.includes('Capital en banco $1,450.75'), 'ver_resumen lo muestra');

console.log('\n8. Al cerrar el mes manda el cierre');
await juan.post('/api/cierres', { periodo: mes, capitales: { [J]: 111111, [BC]: 150000, [H]: 25000 } });
const tras = await banco(juan, siguiente);
igual([tras[J], tras[BC], tras[H]], [111111, 150000, 25000], 'el mes siguiente parte del saldo del cierre, no del ajuste');
await juan.post('/api/ajustes', { saldos: { [J]: 1 } }, { esperar: 409 });
comprobar(true, 'con el mes de hoy cerrado no se ajusta (409)');
await juan.del(`/api/ajustes/${r1.ajustes[0].id}`, { esperar: 409 });
comprobar(true, 'ni se quita un ajuste de un mes cerrado (409)');
await juan.post(`/api/cierres/${mes}/reabrir`);
const reab = await banco();
igual(reab[J], esperado, 'al reabrir, el ajuste vuelve a contar');

console.log('\n9. Queda en la bitácora');
const bit = (await juan.get('/api/bitacora')).entradas.map((e) => e.detalle);
comprobar(bit.some((x) => x === 'Ajustó el saldo de Juancito Ads a $1,000.00 (la app estimaba $480.00)'), 'el ajuste, con lo que estimaba la app');
comprobar(bit.some((x) => x.startsWith('Quitó el ajuste de saldo de Juancito Ads')), 'y cuando se quitó');

terminar();
