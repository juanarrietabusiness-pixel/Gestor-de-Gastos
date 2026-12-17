/**
 * Prueba de la fase 4: el servidor MCP, como lo usaría Claude.
 *
 * Desde "Claude" se registra un gasto y se pide el resumen; además se prueban
 * las demás herramientas y los permisos de cada clave.
 *
 *   node scripts/prueba-fase4.mjs http://127.0.0.1:8805   (base limpia)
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
const hh = base.hogar.id;

/** Un cliente MCP mínimo: JSON-RPC por POST, como lo hace Claude. */
function mcp(clave, { porEncabezado = false } = {}) {
  let n = 0;
  const url = porEncabezado ? `${URL_BASE}/mcp` : `${URL_BASE}/mcp/${clave}`;
  const enviar = async (cuerpo) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(porEncabezado ? { Authorization: `Bearer ${clave}` } : {}),
      },
      body: JSON.stringify(cuerpo),
    });
    const texto = await res.text();
    return { status: res.status, data: texto ? JSON.parse(texto) : null };
  };
  return {
    enviar,
    pedir: async (method, params) => (await enviar({ jsonrpc: '2.0', id: ++n, method, params })).data,
    herramienta: async (name, args = {}) => {
      const r = await enviar({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } });
      const res = r.data.result;
      return { texto: res.content.map((c) => c.text).join('\n'), error: res.isError };
    },
  };
}

console.log('1. Cada persona crea su clave en la app');
const { clave: claveJuan } = await juan.post('/api/claves', { nombre: 'Claude de Juan' });
const { clave: claveEsposa } = await esposa.post('/api/claves', { nombre: 'Claude de Yuli' });
comprobar(/^gg_[A-Za-z0-9_-]{40,}$/.test(claveJuan), 'la clave tiene el formato esperado');
const listadas = (await juan.get('/api/claves')).claves;
comprobar(listadas.length === 1 && listadas[0].nombre === 'Claude de Juan' && !JSON.stringify(listadas).includes(claveJuan),
  'la app lista la clave sin mostrarla completa');

console.log('\n2. Claude se conecta');
const c = mcp(claveJuan);
const init = await c.pedir('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
igual(init.result.protocolVersion, '2025-06-18', 'initialize acuerda la versión del protocolo');
comprobar(init.result.capabilities.tools && init.result.serverInfo.name === 'gestor-de-gastos', 'anuncia herramientas');
const notif = await c.enviar({ jsonrpc: '2.0', method: 'notifications/initialized' });
igual(notif.status, 202, 'la notificación initialized recibe 202');
const lista = (await c.pedir('tools/list')).result.tools.map((t) => t.name);
igual(lista.sort(), ['agregar_cliente', 'agregar_recurrente', 'ajustar_saldo', 'buscar_movimientos', 'cambiar_cliente',
  'cambiar_pago_fijo', 'cerrar_mes', 'deudas', 'marcar_pagado', 'mover_plata', 'pagos_pendientes', 'registrar_movimiento',
  'ver_libros', 'ver_pagos_fijos', 'ver_resumen'], 'Juan ve las 15 herramientas');
igual((await c.pedir('ping')).result, {}, 'ping');

console.log('\n3. Desde Claude: registrar un gasto y pedir el resumen');
const reg = await c.herramienta('registrar_movimiento', { libro: 'baby caleb', monto: 25.5, categoria: 'compra de mercancia', nota: 'Pañales al por mayor', metodo: 'yappy' });
comprobar(!reg.error && reg.texto.includes('$25.50') && reg.texto.includes('Baby Caleb'), `responde: ${reg.texto}`);
const movs = (await juan.get(`/api/movimientos?libro=${encodeURIComponent(`${hh}:babycaleb`)}`)).movimientos;
const m = movs.find((x) => x.nota === 'Pañales al por mayor');
comprobar(m && m.monto === 2550 && m.metodo === 'yappy', 'el gasto aparece en la app: $25.50 por Yappy');
igual(base.categorias.find((x) => x.id === m?.categoriaId)?.nombre, 'Compra de mercancía', '…en Compra de mercancía (sin importar tildes)');
const res = await c.herramienta('ver_resumen', {});
comprobar(!res.error && res.texto.includes('## Baby Caleb') && res.texto.includes('Gastos $25.50'), 'el resumen trae el gasto de Baby Caleb');
comprobar(res.texto.includes('Planeado: ingresos $2,300.00') || res.texto.includes('Planeado: ingresos $2300.00'), 'y lo planeado de Juancito Ads');
const resBC = await c.herramienta('ver_resumen', { libro: 'Baby' });
comprobar(!resBC.texto.includes('Juancito'), 'el resumen se puede pedir de un solo libro');

console.log('\n4. Las demás herramientas');
const libros = await c.herramienta('ver_libros');
comprobar(libros.texto.includes('## Hogar') && libros.texto.includes('Alquiler'), 'ver_libros lista libros y categorías');
const pend = await c.herramienta('pagos_pendientes', { libro: 'hogar' });
comprobar(pend.texto.includes('Alquiler') && pend.texto.includes('quincena del 15'), 'pagos_pendientes muestra el alquiler por quincena');
const marc = await c.herramienta('marcar_pagado', { nombre: 'alquiler', libro: 'Hogar' });
comprobar(!marc.error && marc.texto.includes('Alquiler') && marc.texto.includes('$215.00'), `marcar_pagado por nombre: ${marc.texto}`);
const pagos = (await juan.get('/api/pagos')).pagos.filter((p) => p.nombre === 'Alquiler');
igual(pagos.map((p) => p.estado), ['pagado', 'pendiente'], 'queda pagada la primera quincena y pendiente la segunda');
const rec = await c.herramienta('agregar_recurrente', { libro: 'Hogar', nombre: 'Spotify', monto: 6.99, dia: 12 });
comprobar(!rec.error, `agregar_recurrente: ${rec.texto}`);
const spotify = (await juan.get('/api/recurrentes')).recurrentes.find((r) => r.nombre === 'Spotify');
comprobar(spotify && spotify.monto === 699 && spotify.dia === 12, 'Spotify $6.99 el 12 queda como pago fijo');
const busq = await c.herramienta('buscar_movimientos', { texto: 'pañales' });
comprobar(busq.texto.includes('1 movimiento') && busq.texto.includes('−$25.50'), 'buscar_movimientos encuentra los pañales');
await juan.post('/api/deudas', { libroId: `${hh}:juancito`, direccion: 'me_deben', persona: 'Cliente Demo', monto: 30000 });
const deu = await c.herramienta('deudas');
comprobar(deu.texto.includes('Cliente Demo') && deu.texto.includes('$300.00'), 'deudas lista lo que nos deben');
const malo = await c.herramienta('registrar_movimiento', { libro: 'Hogar', monto: 10, categoria: 'yates' });
comprobar(malo.error && malo.texto.includes('Opciones'), 'una categoría que no existe devuelve las opciones');

console.log('\n5. La clave de la pareja puede lo mismo que ella en la app');
const e = mcp(claveEsposa, { porEncabezado: true });
await e.pedir('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
const listaE = (await e.pedir('tools/list')).result.tools.map((t) => t.name);
comprobar(listaE.length === 13 && !listaE.includes('cerrar_mes') && !listaE.includes('ajustar_saldo'), 'no ve cerrar_mes (y entra con Authorization: Bearer)');
const cerrarE = await e.herramienta('cerrar_mes', { mes: '2026-12', saldos: { Hogar: 0 } });
comprobar(cerrarE.error, 'si lo intenta igual, no puede');
const regE = await e.herramienta('registrar_movimiento', { libro: 'Juancito Ads', monto: 5 });
comprobar(regE.error, 'no puede registrar en Juancito Ads');
const resE = await e.herramienta('ver_resumen', {});
comprobar(!resE.texto.includes('Juancito') && resE.texto.includes('## Hogar'), 'su resumen no incluye Juancito Ads');
const okE = await e.herramienta('registrar_movimiento', { libro: 'Hogar', monto: 4.25, categoria: 'comida', nota: 'Pan' });
comprobar(!okE.error, 'registra en Hogar sin problema');
const movE = (await juan.get('/api/movimientos?q=Pan')).movimientos[0];
igual(base.personas.find((p) => p.id === movE?.creadoPor)?.nombre, 'Yuli', 'el gasto queda a nombre de Yuli');

console.log('\n6. Juan cierra el mes desde Claude');
const cierre = await c.herramienta('cerrar_mes', { mes: '2026-12', saldos: { 'Juancito Ads': 580, 'Baby Caleb': 1230, Hogar: 0 } });
comprobar(!cierre.error && cierre.texto.includes('cerrado') && cierre.texto.includes('diezmo $147.60'), `cerrar_mes: ${cierre.texto.split('\n')[0]}`);
comprobar((await juan.get('/api/resumen?periodo=2026-12')).cerrado, 'la app muestra diciembre cerrado');

console.log('\n7. Seguridad');
const sin = await fetch(`${URL_BASE}/mcp/gg_claveinventadaclaveinventada123`, { method: 'POST', body: '{}' });
igual(sin.status, 401, 'una clave inventada recibe 401');
const get = await fetch(`${URL_BASE}/mcp/${claveJuan}`);
igual(get.status, 405, 'GET recibe 405 (sin SSE)');
const oauth = await fetch(`${URL_BASE}/.well-known/oauth-protected-resource`);
igual(oauth.status, 404, 'no hay OAuth: 404 claro');
const prefijo = (await esposa.get('/api/claves')).claves[0].prefijo;
await esposa.del(`/api/claves/${encodeURIComponent(prefijo)}`);
const borrada = await e.enviar({ jsonrpc: '2.0', id: 99, method: 'tools/list' });
igual(borrada.status, 401, 'al borrar la clave en la app, deja de funcionar');
const bit = (await juan.get('/api/bitacora')).entradas.map((x) => x.accion);
comprobar(bit.includes('mcp.clave'), 'la bitácora registra las claves creadas y borradas');

terminar();
