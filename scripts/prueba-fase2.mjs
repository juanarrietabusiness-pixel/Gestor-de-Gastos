/**
 * Prueba de la fase 2: pagos fijos, quincenas, ingresos esperados y deudas.
 *
 * La prueba de fuego: diciembre da los mismos totales que el Excel.
 *
 *   node scripts/prueba-fase2.mjs http://127.0.0.1:8805
 *
 * Necesita una base limpia y usa `wrangler d1 execute --local` para simular el
 * hogar de Juan, que se creó con la versión anterior (sin libros).
 */

import { execFileSync } from 'node:child_process';
import { Cliente, comprobar, derivar, igual, terminar, usd } from './cliente-prueba.mjs';

const DIC = '2026-12';
const ENE = '2027-01';

function sql(comando) {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'gastos-db', '--local', '--command', comando], { stdio: 'pipe' });
}

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');

console.log('Preparando el hogar');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
let base = await juan.get('/api/base');
const hh = base.hogar.id;
const J = `${hh}:juancito`;
const B = `${hh}:babycaleb`;
const H = `${hh}:hogar`;

console.log('\n1. Un hogar creado con la versión anterior recibe la plantilla al entrar');
// Se borra todo lo nuevo del hogar: queda como el de Juan en producción.
sql(`DELETE FROM pago WHERE household_id = '${hh}';
     DELETE FROM movimiento WHERE household_id = '${hh}';
     DELETE FROM recurrente WHERE household_id = '${hh}';
     DELETE FROM cierre WHERE household_id = '${hh}';
     DELETE FROM mes_cerrado WHERE household_id = '${hh}';
     DELETE FROM permiso WHERE libro_id LIKE '${hh}:%';
     DELETE FROM fuente WHERE libro_id LIKE '${hh}:%';
     DELETE FROM categoria WHERE libro_id LIKE '${hh}:%';
     DELETE FROM libro WHERE household_id = '${hh}';`);
base = await juan.get('/api/base');
igual(base.libros.map((l) => l.nombre), ['Juancito Ads', 'Baby Caleb', 'Hogar'], 'vuelven a aparecer los tres libros');
const baseEsposa = await esposa.get('/api/base');
igual(baseEsposa.libros.map((l) => l.nombre).sort(), ['Baby Caleb', 'Hogar'], 'la pareja ve otra vez Baby Caleb y Hogar');
const nov = await juan.get('/api/resumen?periodo=2026-11');
comprobar(nov.cerrado, 'noviembre llega cerrado, con el RESUMEN del Excel');
const fNov = (id) => nov.filas.find((f) => f.libroId === id);
igual([fNov(J).ingresos, fNov(J).gastos, fNov(J).capital], [230000, 239000, 58000], 'noviembre Juancito: 2300 / 2390 / capital 580');
igual([fNov(B).ingresos, fNov(B).gastos, fNov(B).capital], [61200, 94100, 123000], 'noviembre Baby Caleb: 612 / 941 / capital 1230');
igual([fNov(H).ingresos, fNov(H).gastos], [140000, 134800], 'noviembre Hogar: 1400 / 1348');
const ago = await juan.get('/api/resumen?periodo=2026-08');
igual(ago.filas.find((f) => f.libroId === H).gastos, 168180, 'agosto Hogar: 1681.80');

console.log('\n2. El plan de diciembre es el del Excel');
const plan = async (per) => {
  const r = await juan.get(`/api/resumen?periodo=${per}`);
  return Object.fromEntries(r.filas.map((f) => [f.libroId, f.plan]));
};
let p = await plan(DIC);
igual([p[J].ingresos, p[J].gastos], [230000, 218900], 'Juancito Ads: ingresos 2,300 · gastos 2,189');
igual([p[B].ingresos, p[B].gastos], [61200, 163600], 'Baby Caleb: ingresos 612 · gastos 1,636');
igual([p[H].ingresos, p[H].gastos], [70000, 126400], 'Hogar: ingresos 700 · gastos 1,264 (con diezmo)');

const { pagos } = await juan.get(`/api/pagos?periodo=${DIC}`);
const de = (libro, nombre) => pagos.filter((x) => x.libroId === libro && x.nombre === nombre);
const honorarios = de(J, 'Honorarios Juan');
igual(honorarios.map((x) => [x.quincena, x.fecha, x.monto]), [[1, '2026-12-15', 60000], [2, '2026-12-30', 60000]],
  'Honorarios Juan: $600 el 15 y $600 el 30');
igual(de(H, 'Alquiler').map((x) => x.monto), [21500, 21500], 'Alquiler: $215 por quincena');
igual(de(H, 'Diezmo').map((x) => x.monto), [8400], 'Diezmo de Hogar: $84 (12 % de 700)');
igual(de(H, 'Seguro de salud').map((x) => x.fecha), ['2026-12-26'], 'Seguro de salud vence el 26');
igual(de(J, 'Claude').map((x) => x.fecha), ['2026-12-04'], 'Claude vence el 4');
igual(de(J, 'Curso Meta AI').length, 1, 'Curso Meta AI se paga en diciembre');
const enero = await juan.get(`/api/pagos?periodo=${ENE}`);
igual(enero.pagos.filter((x) => x.nombre === 'Curso Meta AI').length, 0, '…y en enero ya no (terminaba en diciembre)');
comprobar(enero.atrasados.length > 0, 'en enero, lo que quedó pendiente de diciembre sale como atrasado');
const pagosEsposa = (await esposa.get(`/api/pagos?periodo=${DIC}`)).pagos;
comprobar(pagosEsposa.length > 0 && pagosEsposa.every((x) => x.libroId !== J), 'la pareja no ve los pagos de Juancito Ads');

console.log('\n3. Listo, deshacer y saltar');
const luz = de(H, 'Luz')[0];
await juan.post(`/api/pagos/${luz.id}/listo`);
let movs = (await juan.get(`/api/movimientos?periodo=${DIC}&libro=${encodeURIComponent(H)}`)).movimientos;
const movLuz = movs.find((m) => m.pagoId === luz.id);
comprobar(movLuz && movLuz.monto === 2000 && movLuz.nota === 'Luz', '"Listo" crea el gasto de $20 con la nota Luz');
comprobar(movLuz?.categoriaId === base.categorias.find((c) => c.libroId === H && c.nombre === 'Luz')?.id, '…en la categoría Luz');
await juan.post(`/api/pagos/${luz.id}/listo`, {}, { esperar: 409 });
comprobar(true, 'marcarlo dos veces no duplica (409)');
await juan.post(`/api/pagos/${luz.id}/deshacer`);
movs = (await juan.get(`/api/movimientos?periodo=${DIC}&libro=${encodeURIComponent(H)}`)).movimientos;
comprobar(!movs.some((m) => m.pagoId === luz.id), '"Deshacer" borra el gasto y el pago vuelve a pendiente');
await juan.post(`/api/pagos/${luz.id}/omitir`);
p = await plan(DIC);
igual(p[H].gastos, 124400, '"Este mes no va" lo saca del plan (1,264 − 20)');
await juan.post(`/api/pagos/${luz.id}/deshacer`);
p = await plan(DIC);
igual(p[H].gastos, 126400, 'deshacer el salto lo devuelve al plan');
await juan.post(`/api/pagos/${luz.id}/listo`, { monto: 2350 });
movs = (await juan.get(`/api/movimientos?periodo=${DIC}&libro=${encodeURIComponent(H)}`)).movimientos;
igual(movs.find((m) => m.pagoId === luz.id)?.monto, 2350, 'se puede pagar otro monto ($23.50 de luz)');
await juan.post(`/api/pagos/${luz.id}/deshacer`);
// El monto vuelve a ser el del pago fijo al dejarlo pendiente otra vez.
const luzOtraVez = (await juan.get(`/api/pagos?periodo=${DIC}`)).pagos.find((x) => x.id === luz.id);
igual(luzOtraVez.monto, 2000, 'al deshacer, el pago vuelve a su monto de siempre');

const comida = de(H, 'Comida')[0];
await esposa.post(`/api/pagos/${comida.id}/listo`);
comprobar(true, 'la pareja marca Comida (Hogar) como pagada');
const claude = de(J, 'Claude')[0];
const r = await esposa.post(`/api/pagos/${claude.id}/listo`, {}, { esperar: 403 }).catch((e) => e);
comprobar(!(r instanceof Error), 'la pareja no puede marcar pagos de Juancito Ads (403)');

console.log('\n4. Pagos fijos nuevos, cambiados y cancelados');
const { id: netflix } = await juan.post('/api/recurrentes', { libroId: H, tipo: 'gasto', nombre: 'Netflix', monto: 1500, frecuencia: 'mensual', dia: 10 });
p = await plan(DIC);
igual(p[H].gastos, 127900, 'agregar Netflix $15 sube el plan de Hogar');
const recs = (await juan.get('/api/recurrentes')).recurrentes;
const rNetflix = recs.find((x) => x.id === netflix);
await juan.put(`/api/recurrentes/${netflix}`, { ...rNetflix, monto: 1800 });
p = await plan(DIC);
igual(p[H].gastos, 128200, 'subirlo a $18 cambia el pago del mes');
await juan.put(`/api/recurrentes/${netflix}`, { ...rNetflix, monto: 1800, activo: false });
p = await plan(DIC);
igual(p[H].gastos, 126400, 'cancelarlo lo quita del plan');
const resDic = await juan.get(`/api/resumen?periodo=${DIC}`);
igual(resDic.suscripciones.map((s) => s.tipo).sort(), ['cambiar', 'cancelar', 'crear'], 'el resumen del mes lista: nuevo, cambió y cancelado');
comprobar(resDic.suscripciones.some((s) => s.detalle.includes('$15.00 → $18.00')), '…con el cambio de monto');

const { id: ayudante } = await juan.post('/api/recurrentes', { libroId: J, tipo: 'gasto', nombre: 'Ayudante', monto: 30001, frecuencia: 'quincenal' });
const pAyud = (await juan.get(`/api/pagos?periodo=${DIC}`)).pagos.filter((x) => x.recurrenteId === ayudante);
igual(pAyud.map((x) => x.monto), [15001, 15000], 'quincenal impar: el centavo de más va el 15');
const rAyud = (await juan.get('/api/recurrentes')).recurrentes.find((x) => x.id === ayudante);
await juan.put(`/api/recurrentes/${ayudante}`, { ...rAyud, activo: false });
const { id: anual } = await juan.post('/api/recurrentes', { libroId: J, tipo: 'gasto', nombre: 'Renovación dominio', monto: 1200, frecuencia: 'anual', dia: 20, mes: 3 });
const marzo = (await juan.get('/api/pagos?periodo=2027-03')).pagos.filter((x) => x.recurrenteId === anual);
const febrero = (await juan.get('/api/pagos?periodo=2027-02')).pagos.filter((x) => x.recurrenteId === anual);
comprobar(marzo.length === 1 && marzo[0].fecha === '2027-03-20' && febrero.length === 0, 'un pago anual sale solo en su mes (20 de marzo)');
const rAnual = (await juan.get('/api/recurrentes')).recurrentes.find((x) => x.id === anual);
await juan.put(`/api/recurrentes/${anual}`, { ...rAnual, activo: false });
await esposa.post('/api/recurrentes', { libroId: J, tipo: 'gasto', nombre: 'X', monto: 100 }, { esperar: 403 });
comprobar(true, 'la pareja no puede crear pagos fijos en Juancito Ads');

console.log('\n5. Diciembre completo da los totales del Excel');
const todos = (await juan.get(`/api/pagos?periodo=${DIC}`)).pagos.filter((x) => x.estado === 'pendiente');
for (const x of todos) await juan.post(`/api/pagos/${x.id}/listo`);
const fin = await juan.get(`/api/resumen?periodo=${DIC}`);
const f = (id) => fin.filas.find((x) => x.libroId === id);
igual([f(J).ingresos, f(J).gastos], [230000, 218900], `Juancito Ads: ${usd(f(J).ingresos)} / ${usd(f(J).gastos)} = Excel 2,300 / 2,189`);
igual([f(B).ingresos, f(B).gastos], [61200, 163600], `Baby Caleb: ${usd(f(B).ingresos)} / ${usd(f(B).gastos)} = Excel 612 / 1,636`);
igual([f(H).ingresos, f(H).gastos], [70000, 126400], `Hogar: ${usd(f(H).ingresos)} / ${usd(f(H).gastos)} = Excel 700 / 1,264`);
igual(f(J).ganancia, 11100, 'ganancia Juancito Ads: 111');
const enero2 = await juan.get(`/api/pagos?periodo=${ENE}`);
igual(enero2.atrasados.length, 0, 'con todo pagado, enero no arrastra atrasados');
const porCat = fin.categorias.find((c) => c.libroId === H && c.categoriaId === base.categorias.find((x) => x.libroId === H && x.nombre === 'Alquiler')?.id);
igual(porCat?.total, 43000, '"A dónde va cada dólar": Alquiler $430');

console.log('\n6. Deudas con abonos');
const { id: deuda } = await juan.post('/api/deudas', { libroId: J, direccion: 'me_deben', persona: 'Cliente Demo', monto: 30000, concepto: 'Campaña de noviembre' });
await juan.post(`/api/deudas/${deuda}/abonos`, { monto: 10000 });
let ds = (await juan.get('/api/deudas')).deudas;
igual(ds.find((d) => d.id === deuda).saldo, 20000, 'debe 300, abona 100: quedan 200');
await juan.post(`/api/deudas/${deuda}/abonos`, { monto: 20000 });
ds = (await juan.get('/api/deudas')).deudas;
igual(ds.find((d) => d.id === deuda).saldo, 0, 'con el segundo abono queda saldada');
const abono = ds.find((d) => d.id === deuda).abonos[0];
await juan.del(`/api/abonos/${abono.id}`);
ds = (await juan.get('/api/deudas')).deudas;
comprobar(ds.find((d) => d.id === deuda).saldo > 0, 'borrar un abono devuelve el saldo');
await esposa.post('/api/deudas', { libroId: H, direccion: 'debo', persona: 'Mamá', monto: 5000 });
const dsEsposa = (await esposa.get('/api/deudas')).deudas;
comprobar(dsEsposa.length === 1 && dsEsposa[0].persona === 'Mamá', 'la pareja ve la deuda de Hogar y no la de Juancito');

console.log('\n7. Aviso de gasto que se repite');
const auto = base.categorias.find((c) => c.libroId === H && c.nombre.startsWith('Auto'));
await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 2500, fecha: '2026-12-20', categoriaId: auto.id, nota: 'Gasolina' });
await esposa.post('/api/movimientos', { libroId: H, tipo: 'gasto', monto: 2600, fecha: '2027-01-05', categoriaId: auto.id, nota: 'gasolina' });
let ini = await juan.get(`/api/inicio?periodo=${ENE}`);
comprobar(ini.repetidos.some((x) => x.nota.toLowerCase() === 'gasolina'), 'Gasolina se repitió dos meses y no es pago fijo: aparece el aviso');
await juan.post('/api/recurrentes', { libroId: H, tipo: 'gasto', nombre: 'Gasolina', monto: 2600, frecuencia: 'mensual', dia: 5, categoriaId: auto.id });
ini = await juan.get(`/api/inicio?periodo=${ENE}`);
comprobar(!ini.repetidos.some((x) => x.nota.toLowerCase() === 'gasolina'), 'al hacerlo pago fijo, el aviso desaparece');

terminar();
