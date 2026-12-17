/**
 * Mover plata entre cuentas: baja en una, sube en la otra, y no es gasto ni
 * ingreso. También desde un pago fijo ("Ahorro empresa" que va al ahorro) y
 * desde Claude.
 *
 *   node scripts/prueba-traspasos.mjs http://127.0.0.1:8805   (base limpia)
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
const [anio, m] = mes.split('-').map(Number);
const mesAnterior = m === 1 ? `${anio - 1}-12` : `${anio}-${String(m - 1).padStart(2, '0')}`;

let base = await juan.get('/api/base');
const id = (nombre) => base.libros.find((l) => l.nombre === nombre).id;
const J = id('Juancito Ads');
const B = id('Baby Caleb');
const H = id('Hogar');
const { id: A } = await juan.post('/api/libros', {
  nombre: 'Ahorro', tipo: 'ahorro', color: '#0ea5e9', icono: 'piggy-bank', diezmoBase: null, diezmoBp: 1200, generosidadBp: 0,
});
base = await juan.get('/api/base');

const fila = async (libro, quien = juan) => (await quien.get(`/api/inicio?periodo=${mes}`)).filas.find((f) => f.libroId === libro);
const capital = async (libro, quien = juan) => (await fila(libro, quien))?.capital;

console.log('1. Lo que hay hoy en cada cuenta');
await juan.post('/api/ajustes', { saldos: { [J]: 100000, [A]: 50000, [H]: 20000 } });
igual([await capital(J), await capital(A), await capital(H)], [100000, 50000, 20000], 'Juancito $1,000 · Ahorro $500 · Hogar $200');
const venta = base.categorias.find((c) => c.libroId === J && c.tipo === 'ingreso');
await juan.post('/api/movimientos', { libroId: J, tipo: 'ingreso', monto: 40000, fecha: hoy, categoriaId: venta.id, nota: 'Cliente' });
igual(await capital(J), 140000, 'entra una venta de $400: Juancito queda en $1,400');

console.log('2. Juan mueve $300 de Juancito Ads al ahorro');
const { traspaso: t1 } = await juan.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: A, monto: 30000, fecha: hoy, nota: 'Ahorro de la quincena' });
comprobar(t1?.id && t1.desdeLibroId === J && t1.haciaLibroId === A && t1.monto === 30000, 'queda guardado');
let fJ = await fila(J);
let fA = await fila(A);
igual([fJ.capital, fA.capital], [110000, 80000], 'Juancito baja a $1,100 y Ahorro sube a $800');
igual([fJ.ingresos, fJ.gastos, fJ.ganancia], [40000, 0, 40000], 'la ganancia de Juancito no cambia (sigue en $400, sin gasto)');
igual([fA.ingresos, fA.gastos], [0, 0], 'y en el ahorro no aparece como ingreso');
igual([fJ.traspasos, fA.traspasos], [-30000, 30000], 'cada cuenta dice cuánto se movió (−$300 / +$300)');
const resumen = await juan.get(`/api/resumen?periodo=${mes}`);
const gastosResumen = resumen.filas.reduce((s, f) => s + f.gastos, 0);
igual(gastosResumen, 0, 'el resumen del mes no lo cuenta como gasto');
comprobar(!JSON.stringify(resumen).includes('Ahorro de la quincena'), 'ni aparece en "a dónde va cada dólar"');

console.log('3. Se ve en las listas');
let lista = await juan.get(`/api/movimientos?periodo=${mes}`);
comprobar(lista.traspasos.some((t) => t.id === t1.id), 'Movimientos lo trae junto con lo demás');
igual(lista.movimientos.length, 1, 'y no crea un gasto ni un ingreso');
lista = await juan.get(`/api/movimientos?periodo=${mes}&tipo=gasto`);
igual(lista.traspasos.length, 0, 'si se filtran solo gastos, no sale');
lista = await juan.get(`/api/movimientos?q=ahorro`);
comprobar(lista.traspasos.some((t) => t.id === t1.id), 'la búsqueda lo encuentra por el nombre de la cuenta');
lista = await juan.get(`/api/traspasos?libro=${A}`);
igual(lista.traspasos.length, 1, 'y al mirar solo el ahorro también');
const inicio = await juan.get(`/api/inicio?periodo=${mes}`);
comprobar(inicio.traspasosRecientes.some((t) => t.id === t1.id), 'Inicio lo muestra en "Lo último"');

console.log('4. Lo que no se puede');
await juan.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: J, monto: 100 }, { esperar: 400 });
comprobar(true, 'no se mueve a la misma cuenta');
await juan.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: A, monto: 0 }, { esperar: 400 });
comprobar(true, 'ni un monto en cero');
await esposa.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: A, monto: 1000 }, { esperar: 403 });
comprobar(true, 'Yuli no puede sacar de Juancito Ads (no la tiene a la vista)');
await esposa.put(`/api/traspasos/${t1.id}`, { desdeLibroId: J, haciaLibroId: A, monto: 1 }, { esperar: 403 });
await esposa.del(`/api/traspasos/${t1.id}`, { esperar: 403 });
comprobar(true, 'ni cambiar o borrar lo que movió Juan');

console.log('5. Yuli mueve de Hogar al ahorro');
const { traspaso: t2 } = await esposa.post('/api/traspasos', { desdeLibroId: H, haciaLibroId: A, monto: 5000, fecha: hoy });
igual([await capital(H), await capital(A)], [15000, 85000], 'Hogar baja a $150 y Ahorro sube a $850');
const deElla = await esposa.get(`/api/movimientos?periodo=${mes}`);
comprobar(deElla.traspasos.some((t) => t.id === t1.id) && deElla.traspasos.some((t) => t.id === t2.id),
  'ella ve los dos movimientos del ahorro');
await esposa.put(`/api/traspasos/${t2.id}`, { desdeLibroId: H, haciaLibroId: A, monto: 6000, fecha: hoy });
igual(await capital(A), 86000, 'puede corregir el suyo ($60): Ahorro queda en $860');

console.log('6. Cambiar y borrar');
await juan.put(`/api/traspasos/${t1.id}`, { desdeLibroId: J, haciaLibroId: A, monto: 25000, fecha: hoy, nota: 'Ahorro de la quincena' });
igual([await capital(J), await capital(A)], [115000, 81000], 'Juan lo cambia a $250 y los dos saldos se ajustan');
await juan.del(`/api/traspasos/${t1.id}`);
igual([await capital(J), await capital(A)], [140000, 56000], 'al borrarlo, la plata vuelve a Juancito');

console.log('7. Un pago fijo que va al ahorro');
const dia = Number(hoy.slice(8, 10));
const planAntes = (await fila(J)).plan.gastos;
await juan.post('/api/recurrentes', {
  libroId: J, tipo: 'ingreso', nombre: 'Mal', monto: 100, frecuencia: 'mensual', dia, haciaLibroId: A,
}, { esperar: 400 });
comprobar(true, 'un cobro no puede ir a otra cuenta');
await juan.post('/api/recurrentes', {
  libroId: J, tipo: 'gasto', nombre: 'Mal', monto: 100, frecuencia: 'mensual', dia, haciaLibroId: J,
}, { esperar: 400 });
comprobar(true, 'ni a la misma cuenta');
await esposa.post('/api/recurrentes', {
  libroId: H, tipo: 'gasto', nombre: 'Mal', monto: 100, frecuencia: 'mensual', dia, haciaLibroId: J,
}, { esperar: 403 });
comprobar(true, 'Yuli no puede mandar un pago a una cuenta que no ve');
await juan.post('/api/recurrentes', {
  libroId: J, tipo: 'gasto', nombre: 'Fondo de emergencia', monto: 70000, frecuencia: 'mensual', dia, haciaLibroId: A,
});
const rec = (await juan.get('/api/recurrentes')).recurrentes.find((r) => r.nombre === 'Fondo de emergencia');
igual(rec?.haciaLibroId, A, 'queda marcado para ir al ahorro');
const pago = () => juan.get(`/api/pagos?periodo=${mes}`).then((r) => r.pagos.find((p) => p.nombre === 'Fondo de emergencia'));
let p = await pago();
igual([p?.haciaLibroId, p?.estado], [A, 'pendiente'], 'aparece en la quincena como pendiente, con su destino');
igual((await fila(J)).plan.gastos, planAntes, 'no se suma a los gastos planeados');

await juan.post(`/api/pagos/${p.id}/listo`);
p = await pago();
comprobar(p.estado === 'pagado' && p.traspasoId && !p.movimientoId, 'al marcarlo listo, queda hecho como plata movida');
fJ = await fila(J);
igual([fJ.capital, await capital(A)], [70000, 126000], 'Juancito baja $700 y el ahorro sube $700');
igual([fJ.gastos, fJ.ganancia], [0, 40000], 'sin gasto: la ganancia sigue en $400');
lista = await juan.get(`/api/movimientos?periodo=${mes}`);
comprobar(lista.traspasos.some((t) => t.id === p.traspasoId && t.nota === 'Fondo de emergencia'), 'en Movimientos sale con el nombre del pago fijo');

await juan.post(`/api/pagos/${p.id}/deshacer`);
p = await pago();
igual([p.estado, p.traspasoId], ['pendiente', null], 'deshacer lo deja pendiente');
igual([await capital(J), await capital(A)], [140000, 56000], 'y la plata vuelve');

await juan.post(`/api/pagos/${p.id}/listo`, { monto: 65000 });
p = await pago();
igual(await capital(A), 121000, 'marcado con otro monto ($650), mueve eso');
await juan.del(`/api/traspasos/${p.traspasoId}`);
p = await pago();
igual([p.estado, p.monto, p.traspasoId], ['pendiente', 70000, null], 'borrar lo movido deja el pago pendiente otra vez, con su monto');

await juan.put(`/api/recurrentes/${rec.id}`, { ...rec, haciaLibroId: null });
p = await pago();
igual(p?.haciaLibroId, null, 'si se le quita el destino, vuelve a ser un gasto normal');
igual((await fila(J)).plan.gastos, planAntes + 70000, 'y cuenta en lo planeado');
await juan.put(`/api/recurrentes/${rec.id}`, { ...rec, haciaLibroId: A });

console.log('8. Desde Claude');
const { clave: claveJuan } = await juan.post('/api/claves', { nombre: 'Claude de Juan' });
const { clave: claveEsposa } = await esposa.post('/api/claves', { nombre: 'Claude de Yuli' });
const mcp = (clave) => {
  let n = 0;
  return async (name, args = {}) => {
    const res = await fetch(`${URL_BASE}/mcp/${clave}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }),
    });
    const r = (await res.json()).result;
    return { texto: r.content.map((c) => c.text).join('\n'), error: r.isError };
  };
};
const claude = mcp(claveJuan);
const claudeElla = mcp(claveEsposa);
const r1 = await claude('mover_plata', { desde: 'Juancito Ads', hacia: 'ahorro', monto: 50, nota: 'Desde Claude' });
comprobar(!r1.error && /moví \$50\.00 de Juancito Ads a Ahorro/.test(r1.texto) && /No cuenta como gasto/.test(r1.texto),
  'mover_plata mueve $50 y aclara que no es gasto');
comprobar(/Saldo ahora: Juancito Ads \$1,350\.00/.test(r1.texto), 'y dice cómo quedan los saldos');
igual(await capital(A), 61000, 'el ahorro sube a $610');
const r2 = await claudeElla('mover_plata', { desde: 'Juancito Ads', hacia: 'Ahorro', monto: 10 });
comprobar(r2.error, 'la Claude de Yuli no puede sacar de Juancito Ads');
const r3 = await claude('ver_resumen', { libro: 'Ahorro' });
comprobar(/Movido entre cuentas: \+\$110\.00/.test(r3.texto), 'ver_resumen dice lo movido en el mes ($60 de Yuli + $50)');
const r4 = await claude('ver_pagos_fijos', {});
comprobar(/Fondo de emergencia.*se mueve a Ahorro/.test(r4.texto), 'ver_pagos_fijos dice que el fondo de emergencia se mueve');
const r5 = await claude('pagos_pendientes', {});
comprobar(/Fondo de emergencia.*→ se mueve a Ahorro/.test(r5.texto), 'pagos_pendientes también');
const r6 = await claude('marcar_pagado', { nombre: 'fondo de emergencia' });
comprobar(/se movió de Juancito Ads a Ahorro\. No cuenta como gasto/.test(r6.texto), 'marcar_pagado lo mueve');
igual(await capital(A), 131000, 'y el ahorro sube $700');
const r7 = await claude('agregar_recurrente', { libro: 'Hogar', nombre: 'Ahorro de la casa', monto: 100, dia, mover_a: 'Ahorro' });
comprobar(!r7.error, 'agregar_recurrente acepta mover_a');
const r8 = await claude('cambiar_pago_fijo', { nombre: 'Ahorro de la casa', mover_a: '' });
comprobar(!r8.error && !(await juan.get('/api/recurrentes')).recurrentes.find((r) => r.nombre === 'Ahorro de la casa').haciaLibroId,
  'cambiar_pago_fijo con mover_a vacío lo vuelve gasto normal');

console.log('9. Mes cerrado');
if (!(await juan.get(`/api/resumen?periodo=${mesAnterior}`)).cerrado) {
  await juan.post('/api/cierres', { periodo: mesAnterior, capitales: Object.fromEntries([J, B, H, A].map((l) => [l, 0])) });
}
await juan.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: A, monto: 1000, fecha: `${mesAnterior}-10` }, { esperar: 409 });
comprobar(true, 'no se mueve plata con fecha de un mes cerrado');
const { traspaso: t3 } = await juan.post('/api/traspasos', { desdeLibroId: J, haciaLibroId: A, monto: 1000, fecha: hoy });
await juan.put(`/api/traspasos/${t3.id}`, { desdeLibroId: J, haciaLibroId: A, monto: 1000, fecha: `${mesAnterior}-10` }, { esperar: 409 });
comprobar(true, 'ni se pasa uno a ese mes');
igual([await capital(J), await capital(A)], [64000, 132000], 'el cierre no cambia los saldos de hoy (los ajustes son de este mes)');

console.log('10. Queda en la bitácora');
const { entradas } = await juan.get('/api/bitacora');
comprobar(entradas.some((e) => /Movió \$300\.00 de Juancito Ads a Ahorro \(Ahorro de la quincena\)/.test(e.detalle ?? '')),
  'dice quién movió cuánto y de dónde a dónde');
comprobar(entradas.some((e) => /Borró lo movido: \$250\.00 de Juancito Ads a Ahorro/.test(e.detalle ?? '')), 'y lo borrado también');

terminar();
