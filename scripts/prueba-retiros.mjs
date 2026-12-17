/**
 * Ahorro de un negocio o de los dueños, y retiros de los dueños.
 *
 * Una cuenta de ahorro puede ser de un negocio (su reserva) o de los dueños.
 * Lo movido se etiqueta solo: de un negocio a una cuenta de los dueños es un
 * retiro; dentro del mismo negocio, una transferencia; de los dueños a un
 * negocio, un aporte. Nada de eso es gasto ni ingreso.
 *
 *   node scripts/prueba-retiros.mjs http://127.0.0.1:8805   (base limpia)
 */

import { Cliente, URL_BASE, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');

const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);
const dia = Number(hoy.slice(8, 10));

let base = await juan.get('/api/base');
const id = (nombre) => base.libros.find((l) => l.nombre === nombre).id;
const J = id('Juancito Ads');
const B = id('Baby Caleb');
const H = id('Hogar');
const cuenta = (extra) => ({ color: '#0ea5e9', icono: 'piggy-bank', diezmoBase: null, diezmoBp: 1200, generosidadBp: 0, ...extra });

console.log('1. Dos ahorros: uno de los dueños y otro de Baby Caleb');
const { id: A } = await juan.post('/api/libros', cuenta({ nombre: 'Ahorro', tipo: 'ahorro' }));
const { id: AB } = await juan.post('/api/libros', cuenta({ nombre: 'Ahorro Baby Caleb', tipo: 'ahorro', deLibroId: B }));
base = await juan.get('/api/base');
const libro = (x) => base.libros.find((l) => l.id === x);
igual([libro(A).deLibroId, libro(AB).deLibroId], [null, B], 'el ahorro sin dueño es de los dueños; el otro es de Baby Caleb');
igual([libro(J).deLibroId, libro(H).deLibroId], [null, null], 'los negocios y la casa no tienen dueño aparte');
const { libros: deElla } = await esposa.get('/api/base');
comprobar(deElla.some((l) => l.id === AB && l.deLibroId === B), 'Yuli ve el ahorro de Baby Caleb y de quién es');

console.log('2. Lo que no se puede');
await juan.post('/api/libros', cuenta({ nombre: 'Mal 1', tipo: 'ahorro', deLibroId: H }), { esperar: 400 });
comprobar(true, 'un ahorro no puede ser de la casa como si fuera negocio (Hogar no es negocio)');
await juan.post('/api/libros', cuenta({ nombre: 'Mal 2', tipo: 'ahorro', deLibroId: A }), { esperar: 400 });
comprobar(true, 'ni de otro ahorro');
await juan.post('/api/libros', cuenta({ nombre: 'Mal 3', tipo: 'ahorro', deLibroId: 'no-existe' }), { esperar: 400 });
comprobar(true, 'ni de una cuenta que no existe');
const { id: casa2 } = await juan.post('/api/libros', cuenta({ nombre: 'Casa de playa', tipo: 'hogar', deLibroId: B }));
igual((await juan.get('/api/base')).libros.find((l) => l.id === casa2).deLibroId, null, 'una casa no lleva dueño aunque se mande');
await juan.put(`/api/libros/${AB}`, cuenta({ nombre: 'Ahorro Baby Caleb', tipo: 'ahorro', deLibroId: AB }), { esperar: 400 });
comprobar(true, 'un ahorro no puede ser de sí mismo');
await juan.put(`/api/libros/${B}`, { nombre: 'Baby Caleb', tipo: 'hogar', color: '#ec4899', icono: 'baby' }, { esperar: 409 });
comprobar(true, 'Baby Caleb no puede dejar de ser negocio mientras tenga un ahorro suyo');
await esposa.post('/api/libros', cuenta({ nombre: 'De Yuli', tipo: 'ahorro', deLibroId: B }), { esperar: 403 });
comprobar(true, 'Yuli no crea cuentas (como antes)');

const fila = async (x) => (await juan.get(`/api/resumen?periodo=${mes}`)).filas.find((f) => f.libroId === x);
await juan.post('/api/ajustes', { saldos: { [B]: 200000, [A]: 0, [AB]: 0, [H]: 10000, [J]: 50000 } });
const venta = base.categorias.find((c) => c.libroId === B && c.tipo === 'ingreso');
await juan.post('/api/movimientos', { libroId: B, tipo: 'ingreso', monto: 50000, fecha: hoy, categoriaId: venta.id });

console.log('3. Se etiqueta solo');
const mover = async (desde, hacia, monto, nota = null, quien = juan) =>
  (await quien.post('/api/traspasos', { desdeLibroId: desde, haciaLibroId: hacia, monto, fecha: hoy, nota })).traspaso;
const t1 = await mover(B, AB, 30000, 'Reserva');
igual(t1.clase, 'transferencia', 'de Baby Caleb a su ahorro: transferencia');
const t2 = await mover(B, A, 70000, 'Ahorro empresa');
igual(t2.clase, 'retiro', 'de Baby Caleb al ahorro de los dueños: retiro');
const t3 = await mover(AB, A, 10000);
igual(t3.clase, 'retiro', 'del ahorro de Baby Caleb al de los dueños: también retiro');
const t4 = await mover(A, B, 5000);
igual(t4.clase, 'aporte', 'de los dueños a Baby Caleb: aporte');
const t5 = await mover(J, B, 2000);
igual(t5.clase, 'entre_negocios', 'de Juancito Ads a Baby Caleb: entre negocios');
const t6 = await mover(H, A, 1000);
igual(t6.clase, 'transferencia', 'de la casa al ahorro de los dueños: transferencia');

console.log('4. No es gasto, pero queda contado como retiro');
let fB = await fila(B);
igual([fB.ingresos, fB.gastos, fB.ganancia], [50000, 0, 50000], 'la ganancia de Baby Caleb no baja ($500, sin gastos)');
igual(fB.traspasos, -30000 - 70000 + 5000 + 2000, 'lo movido sigue sumando entero en su saldo');
igual([fB.retiros, fB.aportes], [70000, 5000], 'retiros $700 y aportes $50 aparte');
igual(fB.capital, 200000 + 50000 - 93000, 'el banco de Baby Caleb baja con todo lo que salió');
const fAB = await fila(AB);
igual([fAB.retiros, fAB.traspasos], [10000, 20000], 'el retiro desde su ahorro se cuenta en ese ahorro');
const fA = await fila(A);
igual([fA.retiros, fA.aportes, fA.ingresos], [0, 0, 0], 'al ahorro de los dueños solo le llega plata movida, no ingreso');
const resumen = await juan.get(`/api/resumen?periodo=${mes}`);
igual(resumen.filas.reduce((s, f) => s + f.gastos, 0), 0, 'el mes no tiene ni un gasto');
const delAnio = Object.fromEntries((resumen.retirosAnio ?? []).map((r) => [r.libroId, r.total]));
igual([delAnio[B], delAnio[AB]], [70000, 10000], 'lo retirado en el año, por cuenta');
const anio = await juan.get(`/api/resumen/anio?anio=${hoy.slice(0, 4)}`);
igual(anio.filas.filter((f) => f.periodo === mes).reduce((s, f) => s + f.retiros, 0), 80000, 'y la vista del año lo suma ($800)');

console.log('5. En las listas');
let lista = await juan.get(`/api/traspasos?periodo=${mes}`);
const clase = (t) => lista.traspasos.find((x) => x.id === t.id)?.clase;
igual([clase(t1), clase(t2), clase(t4), clase(t5)], ['transferencia', 'retiro', 'aporte', 'entre_negocios'], 'cada uno trae su etiqueta');
lista = await juan.get(`/api/movimientos?periodo=${mes}`);
comprobar(lista.traspasos.find((t) => t.id === t2.id)?.clase === 'retiro', 'Movimientos también');
const inicio = await juan.get(`/api/inicio?periodo=${mes}`);
comprobar(inicio.traspasosRecientes.find((t) => t.id === t2.id)?.clase === 'retiro', 'y "Lo último" en Inicio');
lista = await esposa.get(`/api/traspasos?periodo=${mes}`);
comprobar(lista.traspasos.find((t) => t.id === t5.id)?.clase === 'entre_negocios',
  'Yuli ve bien la etiqueta aunque no vea Juancito Ads');

console.log('6. Si se cambia, la etiqueta cambia');
await juan.put(`/api/traspasos/${t2.id}`, { desdeLibroId: B, haciaLibroId: AB, monto: 70000, fecha: hoy, nota: 'Ahorro empresa' });
fB = await fila(B);
igual(fB.retiros, 0, 'si va al ahorro de Baby Caleb ya no es retiro');
await juan.put(`/api/traspasos/${t2.id}`, { desdeLibroId: B, haciaLibroId: A, monto: 70000, fecha: hoy, nota: 'Ahorro empresa' });
igual((await fila(B)).retiros, 70000, 'y vuelve a serlo');
await juan.put(`/api/libros/${AB}`, cuenta({ nombre: 'Ahorro Baby Caleb', tipo: 'ahorro', deLibroId: null }));
lista = await juan.get(`/api/traspasos?periodo=${mes}`);
igual([clase(t1), clase(t3)], ['retiro', 'transferencia'], 'si el ahorro pasa a ser de los dueños, lo movido se ve con su dueño nuevo');
await juan.put(`/api/libros/${AB}`, cuenta({ nombre: 'Ahorro Baby Caleb', tipo: 'ahorro', deLibroId: B }));

console.log('7. Un pago fijo que va al ahorro de los dueños');
await juan.post('/api/recurrentes', {
  libroId: B, tipo: 'gasto', nombre: 'Ahorro de los dueños', monto: 40000, frecuencia: 'mensual', dia, haciaLibroId: A,
});
const pago = () => juan.get(`/api/pagos?periodo=${mes}`).then((r) => r.pagos.find((p) => p.nombre === 'Ahorro de los dueños'));
await juan.post(`/api/pagos/${(await pago()).id}/listo`);
const p = await pago();
lista = await juan.get(`/api/traspasos?periodo=${mes}`);
igual(lista.traspasos.find((t) => t.id === p.traspasoId)?.clase, 'retiro', 'al marcarlo listo queda como retiro');
fB = await fila(B);
igual([fB.retiros, fB.gastos], [110000, 0], 'Baby Caleb suma $1,100 en retiros y sigue sin gastos');

console.log('8. Desde Claude');
const { clave } = await juan.post('/api/claves', { nombre: 'Claude de Juan' });
let n = 0;
const claude = async (name, args = {}) => {
  const res = await fetch(`${URL_BASE}/mcp/${clave}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }),
  });
  const r = (await res.json()).result;
  return { texto: r.content.map((c) => c.text).join('\n'), error: r.isError };
};
const r1 = await claude('ver_libros');
comprobar(/## Ahorro Baby Caleb\nAhorro de Baby Caleb \(reserva del negocio\)/.test(r1.texto), 'ver_libros dice de quién es cada ahorro');
comprobar(/## Ahorro\nAhorro de los dueños/.test(r1.texto), 'y cuál es de los dueños');
const r2 = await claude('mover_plata', { desde: 'Baby Caleb', hacia: 'Ahorro', monto: 25 });
comprobar(!r2.error && /Queda como retiro de los dueños: sacaron esa plata de Baby Caleb/.test(r2.texto), 'mover_plata avisa que es retiro');
const r3 = await claude('mover_plata', { desde: 'Baby Caleb', hacia: 'Ahorro Baby Caleb', monto: 25 });
comprobar(!r3.error && !/retiro/.test(r3.texto), 'dentro de Baby Caleb no dice nada de retiro');
const r4 = await claude('ver_resumen', { libro: 'Baby Caleb' });
comprobar(/retiros de los dueños: \$1,125\.00/.test(r4.texto), 'ver_resumen dice cuánto retiraron ($1,125)');

console.log('9. Queda en la bitácora');
const { entradas } = await juan.get('/api/bitacora');
comprobar(entradas.some((e) => /Creó la cuenta Ahorro Baby Caleb \(ahorro de Baby Caleb\)/.test(e.detalle ?? '')),
  'al crear el ahorro dice de quién es');
comprobar(entradas.some((e) => /ahora es ahorro de los dueños/.test(e.detalle ?? '')), 'y cuando cambia de dueño');
comprobar(entradas.some((e) => /Movió \$700\.00 de Baby Caleb a Ahorro \(Ahorro empresa\) · retiro de los dueños/.test(e.detalle ?? '')),
  'lo movido como retiro dice que fue retiro');
comprobar(entradas.some((e) => /Movió \$300\.00 de Baby Caleb a Ahorro Baby Caleb \(Reserva\)$/.test(e.detalle ?? '')),
  'una transferencia no lleva etiqueta');

terminar();
