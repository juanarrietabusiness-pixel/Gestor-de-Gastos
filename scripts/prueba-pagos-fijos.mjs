/**
 * Cambiar pagos fijos y clientes desde Claude (MCP), con el caso real de Juan:
 * DCASA pasa a $850 una vez al mes (el 30); Feria del Lente Ciudad, Comunidad
 * Emprendedor y Rofer cobran solo el 15; «Ale y Naty» pasa a llamarse
 * «Rofer Service». Lo ya cobrado el 15 no se toca ni se duplica.
 *
 *   node scripts/prueba-pagos-fijos.mjs http://127.0.0.1:8805   (base limpia)
 */

import { Cliente, URL_BASE, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
let base = await juan.get('/api/base');
const J = base.libros.find((l) => l.nombre === 'Juancito Ads').id;

const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);
const siguiente = (() => { const [a, m] = mes.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; })();

function mcp(clave) {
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
}
const { clave: claveJuan } = await juan.post('/api/claves', { nombre: 'Claude de Juan' });
const { clave: claveEsposa } = await esposa.post('/api/claves', { nombre: 'Claude de Yuli' });
const c = mcp(claveJuan);
const e = mcp(claveEsposa);

/** Pagos de Juancito de un mes, por nombre del pago fijo: [[fecha, monto, estado], ...]. */
async function pagosJ(per = mes) {
  const { pagos } = await juan.get(`/api/pagos?periodo=${per}`);
  const out = {};
  for (const p of pagos.filter((x) => x.libroId === J && x.tipo === 'ingreso').sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    (out[p.nombre] ??= []).push([p.fecha.slice(8), p.monto / 100, p.estado]);
  }
  return out;
}
const total = (ps) => Object.values(ps).flat().reduce((s, [, m]) => s + m, 0);

console.log('1. Como quedó en producción: el 15 ya se cobró a cuatro clientes, por el mes completo');
const { pagos } = await juan.get(`/api/pagos?periodo=${mes}`);
const q1 = (nombre) => pagos.find((p) => p.libroId === J && p.nombre === nombre && p.quincena === 1);
for (const [nombre, monto] of [['Feria del Lente Ciudad', 40000], ['Ale y Naty', 30000], ['Comunidad Emprendedor', 15000], ['Baby Caleb', 10000]]) {
  await juan.post(`/api/pagos/${q1(nombre).id}/listo`, { monto });
}
let ps = await pagosJ();
igual(ps['Ale y Naty'], [['15', 300, 'pagado'], ['30', 150, 'pendiente']], 'antes: a Ale y Naty le quedaba un cobro de $150 el 30 que no existe');
igual(ps.DCASA, [['15', 425, 'pendiente'], ['30', 425, 'pendiente']], 'antes: DCASA partido en dos de $425');

console.log('\n2. Claude ve los pagos fijos');
let ver = await c('ver_pagos_fijos', { libro: 'Juancito' });
comprobar(!ver.error && ver.texto.includes('## Juancito Ads') && ver.texto.includes('DCASA · $850.00 por quincena ($425.00 el 15 y $425.00 el 30)'),
  'ver_pagos_fijos lista DCASA con su forma de pago');
comprobar(ver.texto.includes('Cobros fijos ($2,300.00 al mes)'), 'y el total de cobros al mes ($2,300)');

console.log('\n3. «Ale y Naty» pasa a llamarse «Rofer Service»');
const ren = await c('cambiar_cliente', { nombre: 'ale y naty', nuevo_nombre: 'Rofer Service' });
comprobar(!ren.error && ren.texto.includes('Ale y Naty ahora se llama Rofer Service') && ren.texto.includes('su pago fijo'), ren.texto.split('\n')[0]);
base = await juan.get('/api/base');
const fuentesJ = base.fuentes.filter((f) => f.libroId === J).map((f) => f.nombre);
comprobar(fuentesJ.includes('Rofer Service') && !fuentesJ.includes('Ale y Naty'), 'en la app el cliente ya se llama Rofer Service');
const movRofer = (await juan.get(`/api/movimientos?periodo=${mes}`)).movimientos.find((m) => m.monto === 30000 && m.libroId === J);
igual(base.fuentes.find((f) => f.id === movRofer?.fuenteId)?.nombre, 'Rofer Service', 'el cobro del 15 ya sale a nombre de Rofer Service');
const repetido = await c('cambiar_cliente', { nombre: 'DCASA', nuevo_nombre: 'rofer service' });
comprobar(repetido.error && repetido.texto.includes('Ya hay uno'), 'no deja dos clientes con el mismo nombre');

console.log('\n4. DCASA: $850 una vez al mes, el 30');
const dc = await c('cambiar_pago_fijo', { nombre: 'DCASA', frecuencia: 'mensual', dia: 30 });
comprobar(!dc.error && dc.texto.includes('ahora es $850.00 una vez al mes, el día 30') && dc.texto.includes('Antes: $850.00 por quincena'),
  dc.texto.split('\n')[0]);
comprobar(dc.texto.includes('30 dic $850.00 pendiente') || !mes.endsWith('-12'), 'la respuesta dice cómo queda el mes: 30 dic $850 pendiente');
ps = await pagosJ();
igual(ps.DCASA, [['30', 850, 'pendiente']], 'en la app: un solo cobro de $850 el 30');

console.log('\n5. Feria del Lente Ciudad, Comunidad Emprendedor y Rofer Service: solo el 15');
const amb = await c('cambiar_pago_fijo', { nombre: 'Feria del Lente', dia: 15 });
comprobar(amb.error && amb.texto.includes('Feria del Lente Ciudad') && amb.texto.includes('Feria del Lente Oeste'),
  'si el nombre es ambiguo, pregunta cuál en vez de escoger uno');
for (const nombre of ['Feria del Lente Ciudad', 'Comunidad Emprendedor', 'Rofer Service']) {
  const r = await c('cambiar_pago_fijo', { nombre, frecuencia: 'mensual', dia: 15 });
  comprobar(!r.error && r.texto.includes('una vez al mes, el día 15') && r.texto.includes('cobrado'), `${nombre}: ${r.texto.split('\n').at(-1)}`);
}
ps = await pagosJ();
igual(ps['Feria del Lente Ciudad'], [['15', 400, 'pagado']], 'Feria del Lente Ciudad: solo el cobro del 15, sin duplicar');
igual(ps['Comunidad Emprendedor'], [['15', 150, 'pagado']], 'Comunidad Emprendedor: solo el 15');
igual(ps['Rofer Service'], [['15', 300, 'pagado']], 'Rofer Service: solo el 15');
igual(ps['Feria del Lente Oeste'], [['15', 200, 'pendiente'], ['30', 200, 'pendiente']], 'Feria del Lente Oeste sigue $200 el 15 y $200 el 30');
igual(ps['Baby Caleb'], [['15', 100, 'pagado'], ['30', 100, 'pendiente']], 'Baby Caleb sigue $100 el 15 y $100 el 30');
igual(total(ps), 2300, 'el mes suma $2,300, lo que de verdad entra');

console.log('\n6. El mes siguiente sale bien solo');
const sig = await pagosJ(siguiente);
igual([sig.DCASA, sig['Feria del Lente Ciudad'], sig['Comunidad Emprendedor'], sig['Rofer Service']],
  [[['30', 850, 'pendiente']], [['15', 400, 'pendiente']], [['15', 150, 'pendiente']], [['15', 300, 'pendiente']]],
  'DCASA el 30; los otros tres el 15');
igual([sig['Feria del Lente Oeste'].length, sig['Baby Caleb'].length, total(sig)], [2, 2, 2300], 'Oeste y Baby Caleb por quincena; total $2,300');
ver = await c('ver_pagos_fijos', { libro: 'Juancito Ads' });
comprobar(ver.texto.includes('Rofer Service · $300.00 una vez al mes, el día 15') && ver.texto.includes('Cobros fijos ($2,300.00 al mes)'),
  'ver_pagos_fijos ya lo muestra así');

console.log('\n7. Cancelar y reactivar');
await c('agregar_recurrente', { libro: 'Hogar', nombre: 'Gimnasio', monto: 30, dia: 28 });
const can = await c('cambiar_pago_fijo', { nombre: 'gimnasio', activo: false });
comprobar(!can.error && can.texto.includes('quedó cancelado'), can.texto.split('\n')[0]);
const gim = async () => (await juan.get(`/api/pagos?periodo=${mes}`)).pagos.filter((p) => p.nombre === 'Gimnasio');
igual((await gim()).length, 0, 'ya no tiene pago este mes');
ver = await c('ver_pagos_fijos', { libro: 'Hogar' });
comprobar(!ver.texto.includes('Gimnasio'), 'no sale en la lista');
ver = await c('ver_pagos_fijos', { libro: 'Hogar', incluir_cancelados: true });
comprobar(ver.texto.includes('Cancelados:\n- Gimnasio'), 'sale entre los cancelados si se piden');
const rea = await c('cambiar_pago_fijo', { nombre: 'gimnasio', activo: true, monto: 35 });
comprobar(!rea.error && rea.texto.includes('$35.00 una vez al mes, el día 28'), 'se reactiva (y de paso cambia el monto)');
igual((await gim()).map((p) => [p.monto, p.estado]), [[3500, 'pendiente']], 'vuelve su pago del mes con el monto nuevo');
const nada = await c('cambiar_pago_fijo', { nombre: 'gimnasio' });
comprobar(nada.error && nada.texto.includes('Dime qué cambiar'), 'sin nada que cambiar, lo dice');

console.log('\n8. Clientes nuevos');
const nuevo = await c('agregar_cliente', { libro: 'Juancito', nombre: 'Óptica Central' });
comprobar(!nuevo.error && nuevo.texto.includes('Óptica Central agregado en Juancito Ads'), nuevo.texto);
const dup = await c('agregar_cliente', { libro: 'Juancito', nombre: 'óptica central' });
comprobar(dup.error, 'no lo agrega dos veces');
await c('agregar_recurrente', { libro: 'Juancito', tipo: 'ingreso', nombre: 'Óptica Central', monto: 250, dia: 15 });
const recs = (await juan.get('/api/recurrentes')).recurrentes;
base = await juan.get('/api/base');
igual(base.fuentes.find((f) => f.id === recs.find((r) => r.nombre === 'Óptica Central')?.fuenteId)?.nombre, 'Óptica Central',
  'un cobro fijo con el nombre de un cliente queda ligado a él');
const arch = await c('cambiar_cliente', { nombre: 'optica central', archivar: true });
comprobar(!arch.error && arch.texto.includes('archivado'), 'archivar un cliente');
const react = await c('cambiar_cliente', { nombre: 'optica central', archivar: false });
comprobar(!react.error && react.texto.includes('Volvió a estar activo'), 'y volverlo a activar');

console.log('\n9. La pareja no ve ni toca lo de Juancito');
const eJ = await e('cambiar_pago_fijo', { nombre: 'DCASA', monto: 1 });
comprobar(eJ.error && !/Rofer|Feria del Lente|Comunidad|Juancito Ads\)/.test(eJ.texto.replace('Pago Juan (Juancito Ads)', '')),
  'no encuentra DCASA y no le enseña los cobros de Juancito');
const eC = await e('cambiar_cliente', { nombre: 'Rofer Service', nuevo_nombre: 'X' });
comprobar(eC.error && !eC.texto.includes('DCASA'), 'tampoco renombra clientes de Juancito');
const eV = await e('ver_pagos_fijos');
comprobar(!eV.error && !eV.texto.includes('Juancito Ads\n') && !eV.texto.includes('DCASA') && eV.texto.includes('## Hogar'),
  'ver_pagos_fijos solo le muestra sus libros');
const eOk = await e('cambiar_pago_fijo', { nombre: 'gimnasio', libro: 'Hogar', monto: 40 });
comprobar(!eOk.error, 'en Hogar sí puede cambiar, como en la app');

console.log('\n10. La app hace lo mismo y queda en la bitácora');
const oeste = recs.find((r) => r.nombre === 'Feria del Lente Oeste');
await juan.put(`/api/recurrentes/${oeste.id}`, { ...oeste });
ps = await pagosJ();
igual(ps['Feria del Lente Oeste'], [['15', 200, 'pendiente'], ['30', 200, 'pendiente']], 'guardar desde la app sin cambios no altera nada');
const fu = base.fuentes.find((f) => f.nombre === 'Óptica Central');
await juan.put(`/api/fuentes/${fu.id}`, { nombre: 'Óptica Central Panamá' });
const recs2 = (await juan.get('/api/recurrentes')).recurrentes;
comprobar(recs2.some((r) => r.nombre === 'Óptica Central Panamá'), 'renombrar desde la app también renombra su cobro fijo');
const bit = (await juan.get('/api/bitacora')).entradas;
const textos = bit.map((b) => b.detalle).join('\n');
comprobar(textos.includes('Cambió el nombre de Ale y Naty a Rofer Service'), 'bitácora: el cambio de nombre');
comprobar(textos.includes('DCASA: ahora al mes') && textos.includes('Gimnasio: cancelado'), 'bitácora: DCASA y la cancelación');

terminar();
