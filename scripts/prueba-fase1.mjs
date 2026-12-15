/**
 * Fase 1: libros, categorías, movimientos, registro rápido y roles.
 *
 * Prueba: Juan y una cuenta de prueba de su esposa registran un gasto en
 * Baby Caleb; ella no ve un libro que no le habilitaron.
 */

import { Cliente, comprobar, igual, terminar } from './cliente-prueba.mjs';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');

console.log('Alta e invitación');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
const baseJuan = await juan.get('/api/base');
igual(baseJuan.libros.map((l) => l.nombre), ['Juancito Ads', 'Baby Caleb', 'Hogar'], 'El hogar nace con los tres libros');
igual(baseJuan.yo.rol, 'dueno', 'Juan es el dueño');
const [juancito, babyCaleb, hogar] = baseJuan.libros;
comprobar(baseJuan.categorias.some((c) => c.libroId === hogar.id && c.grupo === 'El Señor' && c.nombre === 'Diezmo'),
  'Hogar tiene el grupo El Señor con Diezmo');

await juan.post('/api/invite', { email: 'esposa@prueba.com', password: await import('./cliente-prueba.mjs').then((m) => m.derivar('clave-de-ella', 'esposa@prueba.com')), displayName: 'Yuli' });
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
const baseElla = await esposa.get('/api/base');
igual(baseElla.yo.rol, 'miembro', 'Ella entra como miembro');
igual(baseElla.libros.map((l) => l.nombre), ['Baby Caleb', 'Hogar'], 'Ella ve Baby Caleb y Hogar, no Juancito Ads');
comprobar(!baseElla.categorias.some((c) => c.libroId === juancito.id), 'Tampoco ve las categorías de Juancito Ads');

console.log('Registran un gasto en Baby Caleb');
const catMercancia = baseJuan.categorias.find((c) => c.libroId === babyCaleb.id && c.nombre === 'Compra de mercancía');
const catVarios = baseJuan.categorias.find((c) => c.libroId === babyCaleb.id && c.nombre === 'Varios');
const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

const deJuan = (await juan.post('/api/movimientos', {
  libroId: babyCaleb.id, tipo: 'gasto', monto: 2550, categoriaId: catMercancia.id, nota: 'Pañales al por mayor',
})).movimiento;
igual([deJuan.monto, deJuan.fecha], [2550, hoy], 'Juan registró $25.50 hoy');

const deElla = (await esposa.post('/api/movimientos', {
  libroId: babyCaleb.id, tipo: 'gasto', monto: 1200, categoriaId: catVarios.id, metodo: 'yappy',
})).movimiento;
igual(deElla.creadoPor, baseElla.yo.id, 'Ella registró $12.00 y queda a su nombre');

const enJuancito = (await juan.post('/api/movimientos', {
  libroId: juancito.id, tipo: 'gasto', monto: 9900, nota: 'Algo de la agencia',
})).movimiento;

console.log('Lo que ve cada uno');
const vistosPorElla = (await esposa.get('/api/movimientos')).movimientos;
igual(vistosPorElla.map((m) => m.id).sort(), [deJuan.id, deElla.id].sort(), 'Ella ve los dos gastos de Baby Caleb');
comprobar(!vistosPorElla.some((m) => m.id === enJuancito.id), 'Ella no ve el gasto de Juancito Ads');
igual((await juan.get('/api/movimientos')).movimientos.length, 3, 'Juan ve los tres');

console.log('Permisos');
await esposa.post('/api/movimientos', { libroId: juancito.id, tipo: 'gasto', monto: 100 }, { esperar: 403 });
comprobar(true, 'Ella no puede registrar en Juancito Ads');
await esposa.del(`/api/movimientos/${deJuan.id}`, { esperar: 403 });
comprobar(true, 'Ella no puede borrar un gasto de Juan');
await esposa.put(`/api/movimientos/${deElla.id}`, { ...deElla, monto: 1500 });
comprobar(true, 'Ella sí puede corregir el suyo');
await esposa.post('/api/movimientos', {
  libroId: babyCaleb.id, tipo: 'gasto', monto: 100, categoriaId: baseJuan.categorias.find((c) => c.libroId === hogar.id).id,
}, { esperar: 400 });
comprobar(true, 'No se puede usar una categoría de otro libro');
await esposa.post('/api/cierres', { periodo: hoy.slice(0, 7), capitales: {} }, { esperar: 403 });
comprobar(true, 'Ella no puede cerrar el mes');
await esposa.get('/api/bitacora', { esperar: 403 });
comprobar(true, 'Ella no ve la bitácora');

await juan.put(`/api/permisos/${baseElla.yo.id}`, { libros: [babyCaleb.id, hogar.id, juancito.id] });
igual((await esposa.get('/api/base')).libros.length, 3, 'Si Juan le habilita Juancito Ads, lo ve');
await juan.put(`/api/permisos/${baseElla.yo.id}`, { libros: [babyCaleb.id, hogar.id] });
igual((await esposa.get('/api/base')).libros.length, 2, 'Y si se lo quita, deja de verlo');

console.log('Bitácora');
const { entradas } = await juan.get('/api/bitacora');
comprobar(entradas.some((e) => e.memberId === baseElla.yo.id && e.accion === 'movimiento.crear'), 'Queda anotado lo que hizo ella');
comprobar(entradas.some((e) => e.memberId === baseJuan.yo.id && e.accion === 'permisos'), 'Y lo que hizo Juan');

console.log('Inicio del mes');
const inicio = await esposa.get(`/api/inicio?periodo=${hoy.slice(0, 7)}`);
const filaBC = inicio.filas.find((f) => f.libroId === babyCaleb.id);
igual(filaBC.gastos, 2550 + 1500, 'Los gastos de Baby Caleb del mes suman lo registrado');
igual(inicio.filas.length, 2, 'Su inicio solo trae sus dos libros');

terminar();
