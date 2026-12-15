/**
 * Prueba de la fase 3: resumen y cierre de mes.
 *
 * Cerrar un diciembre de prueba deja la fila del RESUMEN (ingresos, gastos y
 * capital por libro, con diezmo y generosidad) y abre enero con sus pagos.
 *
 *   node scripts/prueba-fase3.mjs http://127.0.0.1:8805   (base limpia)
 */

import { Cliente, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const DIC = '2026-12';
const ENE = '2027-01';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
const base = await juan.get('/api/base');
const hh = base.hogar.id;
const J = `${hh}:juancito`;
const B = `${hh}:babycaleb`;
const H = `${hh}:hogar`;

console.log('1. Diciembre de prueba: todos los pagos fijos marcados');
for (const p of (await juan.get(`/api/pagos?periodo=${DIC}`)).pagos) await juan.post(`/api/pagos/${p.id}/listo`);
const varios = base.categorias.find((c) => c.libroId === H && c.nombre === 'Varios');
const { movimiento: suelto } = await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 1000, fecha: '2026-12-14', categoriaId: varios.id, nota: 'Helado' });
await esposa.del(`/api/movimientos/${suelto.id}`);
comprobar(true, 'se puede registrar y borrar mientras el mes está abierto');

console.log('\n2. Quién puede cerrar');
await esposa.post('/api/cierres', { periodo: DIC, capitales: { [J]: 58000, [B]: 123000, [H]: 0 } }, { esperar: 403 });
comprobar(true, 'la pareja no puede cerrar el mes (403)');
await juan.post('/api/cierres', { periodo: DIC, capitales: { [J]: 58000, [B]: 123000 } }, { esperar: 400 });
comprobar(true, 'sin el saldo de un libro no se cierra (400)');
await juan.post('/api/cierres', { periodo: '2027-02', capitales: { [J]: 0, [B]: 0, [H]: 0 } }, { esperar: 400 });
comprobar(true, 'no se puede cerrar un mes que no empezó');

console.log('\n3. Juan cierra diciembre');
const cierre = await juan.post('/api/cierres', { periodo: DIC, capitales: { [J]: 58000, [B]: 123000, [H]: 0 } });
const c = (id) => cierre.cierres.find((x) => x.libroId === id);
igual(cierre.siguiente, ENE, 'queda abierto enero');
igual([c(J).ingresos, c(J).gastos, c(J).capital, c(J).diezmo], [230000, 218900, 58000, 0], 'RESUMEN Juancito Ads: 2,300 · 2,189 · capital 580');
igual([c(B).ingresos, c(B).gastos, c(B).capital, c(B).diezmo], [61200, 163600, 123000, 14760], 'RESUMEN Baby Caleb: 612 · 1,636 · capital 1,230 · diezmo 147.60 (12 % del capital)');
igual([c(H).ingresos, c(H).gastos, c(H).diezmo, c(H).generosidad], [70000, 126400, 8400, 700], 'RESUMEN Hogar: 700 · 1,264 · diezmo 84 · generosidad 7');
await juan.post('/api/cierres', { periodo: DIC, capitales: { [J]: 1, [B]: 1, [H]: 1 } }, { esperar: 409 });
comprobar(true, 'cerrarlo dos veces no se puede (409)');

const dic = await juan.get(`/api/resumen?periodo=${DIC}`);
comprobar(dic.cerrado, 'el resumen de diciembre dice "cerrado"');
igual(dic.filas.map((f) => [f.ingresos, f.gastos, f.capital, f.capitalEstimado]),
  [[230000, 218900, 58000, false], [61200, 163600, 123000, false], [70000, 126400, 0, false]],
  'las filas del mes son las del cierre, con el capital real del banco');

console.log('\n4. El mes cerrado queda congelado');
const unMov = (await juan.get(`/api/movimientos?periodo=${DIC}&libro=${encodeURIComponent(H)}`)).movimientos[0];
await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 500, fecha: '2026-12-20', categoriaId: varios.id }, { esperar: 409 });
comprobar(true, 'no se puede registrar con fecha de diciembre (409)');
await juan.put(`/api/movimientos/${unMov.id}`, { ...unMov, monto: unMov.monto + 100 }, { esperar: 409 });
comprobar(true, 'ni cambiar un movimiento de diciembre');
await juan.del(`/api/movimientos/${unMov.id}`, { esperar: 409 });
comprobar(true, 'ni borrarlo');
await juan.post(`/api/pagos/${unMov.pagoId}/deshacer`, {}, { esperar: 409 });
comprobar(true, 'ni deshacer un pago de diciembre');
await juan.put(`/api/movimientos/${unMov.id}`, { ...unMov, fecha: '2027-01-02' }, { esperar: 409 });
comprobar(true, 'ni sacarlo de diciembre cambiándole la fecha');

console.log('\n5. Enero arranca solo');
const ene = await juan.get(`/api/pagos?periodo=${ENE}`);
comprobar(ene.pagos.length > 30, `enero ya tiene sus pagos fijos (${ene.pagos.length})`);
igual(ene.atrasados.length, 0, 'sin atrasados');
igual(ene.pagos.filter((p) => p.nombre === 'Curso Meta AI').length, 0, 'sin el Curso Meta AI (terminó en diciembre)');
igual(ene.pagos.filter((p) => p.nombre === 'Diezmo').map((p) => p.monto), [8400], 'con el diezmo de Hogar');
const resEne = await juan.get(`/api/resumen?periodo=${ENE}`);
const fe = (id) => resEne.filas.find((f) => f.libroId === id);
igual([fe(J).capital, fe(J).capitalEstimado], [58000, true], 'el banco estimado de enero parte del saldo del cierre');
igual(fe(J).plan.gastos, 218900 - 6500, 'el plan de gastos de Juancito en enero es 2,189 − 65 del curso');
const { movimiento: eneMov } = await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 1500, fecha: '2027-01-03', categoriaId: varios.id, nota: 'Farmacia' });
const resEne2 = await juan.get(`/api/resumen?periodo=${ENE}`);
igual(resEne2.filas.find((f) => f.libroId === H).capital, -1500, 'y se mueve con lo que se gasta en enero');
await esposa.del(`/api/movimientos/${eneMov.id}`);

console.log('\n6. Año y bitácora');
const anio = await juan.get('/api/resumen/anio?anio=2026');
const filaAnio = (id, per) => anio.filas.find((f) => f.libroId === id && f.periodo === per);
igual([filaAnio(J, '2026-08').ingresos, filaAnio(J, '2026-10').gastos, filaAnio(J, DIC).gastos], [225000, 199900, 218900],
  'el año junta agosto, octubre y noviembre del Excel con diciembre de la app');
igual(filaAnio(J, '2026-09').ingresos, 0, 'septiembre (no está en el Excel) queda en cero');
const bit = (await juan.get('/api/bitacora')).entradas;
comprobar(bit.some((e) => e.accion === 'mes.cerrar' && e.detalle.includes('banco $580.00')), 'la bitácora guarda el cierre con los saldos');

console.log('\n7. Reabrir (solo Juan)');
await esposa.post(`/api/cierres/${DIC}/reabrir`, {}, { esperar: 403 });
comprobar(true, 'la pareja no puede reabrir (403)');
await juan.post(`/api/cierres/${DIC}/reabrir`);
const dic2 = await juan.get(`/api/resumen?periodo=${DIC}`);
comprobar(!dic2.cerrado && dic2.cierres.length === 0, 'Juan reabre diciembre y se quitan sus cierres');
const { movimiento: tarde } = await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 500, fecha: '2026-12-20', categoriaId: varios.id, nota: 'Olvidado' });
comprobar(!!tarde, 'ya se puede registrar lo que faltaba en diciembre');
const cierre2 = await juan.post('/api/cierres', { periodo: DIC, capitales: { [J]: 58000, [B]: 123000, [H]: 0 } });
igual(cierre2.cierres.find((x) => x.libroId === H).gastos, 126900, 'al cerrar de nuevo, el cierre incluye lo agregado');

console.log('\n8. Un mes del Excel se puede reabrir sin perder su fila');
await juan.post('/api/cierres/2026-11/reabrir');
const nov = await juan.get('/api/resumen?periodo=2026-11');
igual(nov.filas.find((f) => f.libroId === J).gastos, 239000, 'noviembre reabierto conserva los números del Excel');
const ini = await juan.get(`/api/inicio?periodo=${DIC}`);
igual(ini.anteriorSinCerrar, '2026-11', 'Inicio le recuerda a Juan que noviembre quedó sin cerrar');
const iniEsposa = await esposa.get(`/api/inicio?periodo=${DIC}`);
igual(iniEsposa.anteriorSinCerrar, null, '…a la pareja no (ella no cierra meses)');
await juan.post('/api/cierres', { periodo: '2026-11', capitales: { [J]: 58000, [B]: 123000, [H]: 0 } });
await juan.post('/api/cierres/2026-11/reabrir');
const nov2 = await juan.get('/api/resumen?periodo=2026-11');
igual(nov2.filas.find((f) => f.libroId === J).gastos, 239000, 'aunque se cierre y se reabra otra vez');
await juan.post('/api/cierres', { periodo: '2026-11', capitales: { [J]: 58000, [B]: 123000, [H]: 0 } });

terminar();
