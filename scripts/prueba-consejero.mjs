/**
 * El consejero, de punta a punta, contra un Claude de mentira.
 *
 * No hace falta una clave de verdad ni gastar un centavo: se levanta un
 * servidor que habla el protocolo de la API (SSE) y se comprueba lo unico que
 * escribimos nosotros —que es donde pueden estar los errores—:
 *
 *   - que la ruta pida sesion,
 *   - QUE LOS NUMEROS QUE VIAJAN COMO CONTEXTO SEAN LOS DE ESTE HOGAR,
 *   - que el contexto vaya marcado para cache, que es lo que abarata cada turno,
 *   - que el texto llegue al navegador a medida que se genera,
 *   - que la herramienta de detalle se ejecute contra la base y su resultado
 *     vuelva a Claude,
 *   - y que la esposa no vea, ni por el consejero, un libro que no le toca.
 *
 * Necesita un `wrangler dev` con la clave de mentira apuntando al servidor falso:
 *
 *   npx wrangler dev --local --port 8860 \
 *     --var ANTHROPIC_API_KEY:prueba --var ANTHROPIC_BASE_URL:http://127.0.0.1:8861
 *   node scripts/prueba-consejero.mjs http://127.0.0.1:8860 [url-sin-clave]
 *
 * El segundo argumento, opcional, es otro servidor SIN la clave: ahí se
 * comprueba que la app avise en vez de romperse.
 */

import { createServer } from 'node:http';
import { Cliente, URL_BASE, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const SIN_CLAVE = process.argv[3];

/** Un evento SSE con la forma que manda la API. */
const sse = (tipo, dato) => `event: ${tipo}\ndata: ${JSON.stringify(dato)}\n\n`;

const inicio = (id) => sse('message_start', { type: 'message_start', message: {
  id, type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [], stop_reason: null, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 0 } } });
const fin = (motivo) => [
  sse('message_delta', { type: 'message_delta',
    delta: { stop_reason: motivo, stop_sequence: null }, usage: { output_tokens: 5 } }),
  sse('message_stop', { type: 'message_stop' }),
];

/** Guion: responde con texto y termina. */
const actoTexto = (texto) => [
  inicio('msg_texto'),
  sse('content_block_start', { type: 'content_block_start', index: 0,
    content_block: { type: 'text', text: '' } }),
  ...texto.split(' ').map((p, i) => sse('content_block_delta', {
    type: 'content_block_delta', index: 0,
    delta: { type: 'text_delta', text: i === 0 ? p : ` ${p}` } })),
  sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
  ...fin('end_turn'),
];

/** Guion: pide la herramienta y corta. */
const actoHerramienta = (args) => [
  inicio('msg_herramienta'),
  sse('content_block_start', { type: 'content_block_start', index: 0,
    content_block: { type: 'tool_use', id: 'toolu_1', name: 'buscar_movimientos', input: {} } }),
  sse('content_block_delta', { type: 'content_block_delta', index: 0,
    delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } }),
  sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
  ...fin('tool_use'),
];

/** Guion: una negativa, que termina con 200 y sin texto. */
const actoNegativa = () => [inicio('msg_negativa'), ...fin('refusal')];

/** Claude de mentira: guarda lo que recibe y contesta el guion que toque. */
let guion = [];
let recibido = [];
const servidor = createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (c) => { cuerpo += c; });
  req.on('end', () => {
    recibido.push(JSON.parse(cuerpo));
    const acto = guion.shift() ?? actoTexto('Sin guion.');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const e of acto) res.write(e);
    res.end();
  });
});
await new Promise((r) => servidor.listen(8861, '127.0.0.1', r));

/** Le pregunta al consejero como lo hace la pantalla y devuelve el texto completo. */
async function preguntar(quien, texto, actos) {
  guion = [...actos];
  recibido = [];
  const res = await fetch(`${URL_BASE}/api/consejo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: quien.cookie },
    body: JSON.stringify({ mensajes: [{ rol: 'yo', texto }] }),
  });
  return { status: res.status, tipo: res.headers.get('content-type') ?? '', texto: await res.text() };
}

try {
  console.log('1. Sin sesión');
  const anon = await fetch(`${URL_BASE}/api/consejo`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mensajes: [] }) });
  igual(anon.status, 401, 'exige sesión');

  const juan = new Cliente('Juan');
  const esposa = new Cliente('Esposa');
  await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
  await juan.post('/api/invite', {
    email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
  });
  await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
  const base = await juan.get('/api/base');
  const juancito = base.libros.find((l) => l.nombre === 'Juancito Ads');
  const hogar = base.libros.find((l) => l.nombre === 'Hogar');
  const cat = base.categorias.find((c) => c.libroId === juancito.id && c.tipo === 'gasto');
  await juan.post('/api/movimientos', {
    libroId: juancito.id, tipo: 'gasto', monto: 55924, categoriaId: cat.id, nota: 'Sebastián · camarógrafo',
  });
  await esposa.post('/api/movimientos', { libroId: hogar.id, tipo: 'gasto', monto: 4321, nota: 'Farmacia' });
  await juan.post('/api/deudas', {
    libroId: juancito.id, direccion: 'me_deben', persona: 'Cliente Demo', monto: 30000, concepto: 'Campaña',
  });

  console.log('\n2. Estado');
  const est = await juan.get('/api/consejo/estado');
  igual(est, { disponible: true }, 'con la clave cargada dice que está disponible');

  console.log('\n3. Juan pregunta, contra un Claude de mentira');
  const r = await preguntar(juan, '¿Cuánto le pagué al camarógrafo?', [
    actoHerramienta({ libro: 'juancito ads', texto: 'sebastián' }),
    actoTexto('Le pagaste $559.24 a Sebastián este mes.'),
  ]);
  igual(r.status, 200, 'responde 200');
  comprobar(r.tipo.includes('text/plain'), `en texto plano y en vivo (${r.tipo})`);
  comprobar(r.texto.includes('$559.24 a Sebastián'), `el texto llega al navegador: «${r.texto.slice(0, 80)}»`);

  console.log('\n4. Lo que se le manda a Claude');
  igual(recibido.length, 2, 'hubo dos vueltas: pidió detalle y después respondió');
  const p1 = recibido[0];
  igual(p1.model, 'claude-opus-5-5', 'el modelo');
  igual(p1.thinking, { type: 'adaptive' }, 'piensa lo que haga falta');
  comprobar(p1.stream === true, 'va en streaming');
  igual(p1.tools?.map((t) => t.name), ['buscar_movimientos'], 'lleva la herramienta de detalle');

  const instrucciones = p1.system?.[0]?.text ?? '';
  comprobar(instrucciones.includes('Juancito Ads') && instrucciones.includes('Baby Caleb') && instrucciones.includes('Hogar'),
    'las instrucciones hablan de los tres libros');
  comprobar(!instrucciones.includes('Bukoflow') && !instrucciones.includes('Panaclaw'), 'y nada de los libros de Abrinay');

  const contexto = p1.system?.[1];
  const datos = JSON.parse((contexto?.text ?? '').replace(/^[^{]*/, ''));
  igual(datos.quienPregunta, 'Juan', 'el contexto sabe quién pregunta');
  igual(datos.meses.length, 3, 'trae los tres últimos meses');
  const ahora = datos.meses[2].libros.find((l) => l.libro === 'Juancito Ads');
  igual(ahora?.gastos, 55924, 'EL CONTEXTO SON LOS NÚMEROS DE ESTE HOGAR: gastos de Juancito Ads este mes');
  igual(ahora?.plan?.ingresos, 230000, '…y lo que planean cobrar en Juancito Ads');
  comprobar(datos.pendientes.some((p) => p.nombre === 'Alquiler' && p.libro === 'Hogar'), 'trae lo pendiente (el alquiler del hogar)');
  comprobar(datos.deudas.some((d) => d.persona === 'Cliente Demo' && d.saldo === 30000), 'trae las deudas');
  igual(contexto?.cache_control, { type: 'ephemeral' }, 'y va marcado para cache, que es lo que abarata cada turno');

  const p2 = recibido[1];
  const resultado = p2.messages?.[2]?.content?.[0];
  comprobar(resultado?.type === 'tool_result' && String(resultado.content).includes('Sebastián · camarógrafo'),
    `LA HERRAMIENTA CORRIÓ CONTRA LA BASE Y VOLVIÓ: «${String(resultado?.content).slice(0, 90)}»`);
  comprobar(String(resultado?.content).includes('-55924 Juancito Ads'), '…con el monto real en centavos y el libro');
  igual(p2.messages?.[1]?.content?.[0]?.input, { libro: 'juancito ads', texto: 'sebastián' },
    'el pedido de Claude vuelve tal cual en la conversación');

  console.log('\n5. La esposa no ve Juancito Ads ni por el consejero');
  const e = await preguntar(esposa, '¿Cuánto gastó Juancito Ads?', [
    actoHerramienta({ libro: 'Juancito Ads' }),
    actoTexto('Ese libro no lo tengo.'),
  ]);
  igual(e.status, 200, 'responde 200');
  const ctxElla = recibido[0]?.system?.[1]?.text ?? '';
  // Sus libros sí nombran a Juancito (Baby Caleb le paga honorarios, Hogar
  // recibe el pago de Juan): lo que no puede venir es el libro ni sus números.
  const datosElla = JSON.parse(ctxElla.replace(/^[^{]*/, ''));
  const librosElla = [...new Set(datosElla.meses.flatMap((m) => m.libros.map((l) => l.libro)))];
  igual(librosElla, ['Baby Caleb', 'Hogar'], 'su contexto trae solo Baby Caleb y Hogar');
  comprobar(!ctxElla.includes('55924') && !ctxElla.includes('Cliente Demo') && !ctxElla.includes('Sebastián'),
    'y nada de los números ni las deudas de Juancito Ads');
  comprobar(!datosElla.pendientes.some((p) => p.libro === 'Juancito Ads'), 'ni sus pagos pendientes');
  comprobar(ctxElla.includes('"quienPregunta":"Yuli"') && ctxElla.includes('4321'), 'pero sí sus libros, con su gasto en Hogar');
  const resElla = String(recibido[1]?.messages?.[2]?.content?.[0]?.content ?? '');
  comprobar(resElla.startsWith('No existe el libro') && resElla.endsWith('Los que hay: Baby Caleb, Hogar.'),
    `la herramienta tampoco se lo da: «${resElla.slice(0, 80)}»`);
  const sinFiltro = await preguntar(esposa, '¿Qué hay del camarógrafo?', [
    actoHerramienta({ texto: 'Sebastián' }),
    actoTexto('No encuentro eso.'),
  ]);
  igual(sinFiltro.status, 200, 'buscar sin libro también responde');
  igual(String(recibido[1]?.messages?.[2]?.content?.[0]?.content), 'Ningún movimiento coincide con eso.',
    'y no encuentra el movimiento de Juan');

  console.log('\n6. Una negativa no deja la pantalla esperando');
  const neg = await preguntar(juan, 'Algo raro', [actoNegativa()]);
  comprobar(neg.status === 200 && neg.texto.startsWith('No puedo responder eso. Pregúntalo'), `avisa: «${neg.texto.slice(0, 40)}»`);

  console.log('\n7. Entradas inválidas');
  await juan.post('/api/consejo', { mensajes: [] }, { esperar: 400 });
  comprobar(true, 'rechaza sin pregunta');
  await juan.post('/api/consejo', { mensajes: [{ rol: 'claude', texto: 'hola' }] }, { esperar: 400 });
  comprobar(true, 'rechaza una conversación que no empieza con una pregunta');
  await juan.post('/api/consejo', { mensajes: Array.from({ length: 50 }, () => ({ rol: 'yo', texto: 'hola' })) }, { esperar: 400 });
  comprobar(true, 'corta una conversación interminable');

  if (SIN_CLAVE) {
    console.log('\n8. Sin la clave cargada');
    const otro = new Cliente('Otro');
    const r1 = await fetch(`${SIN_CLAVE}/api/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupKey: 'clave-de-prueba', email: 'otro@prueba.com', displayName: 'Otro',
        password: await derivar('clave-otro', 'otro@prueba.com'), householdName: 'Casa', currency: 'USD' }) });
    otro.cookie = (r1.headers.get('set-cookie') ?? '').split(';')[0];
    if (!otro.cookie) {
      const r2 = await fetch(`${SIN_CLAVE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otro@prueba.com', password: await derivar('clave-otro', 'otro@prueba.com') }) });
      otro.cookie = (r2.headers.get('set-cookie') ?? '').split(';')[0];
    }
    const est2 = await (await fetch(`${SIN_CLAVE}/api/consejo/estado`, { headers: { Cookie: otro.cookie } })).json();
    igual(est2, { disponible: false }, 'dice que no está disponible');
    const r3 = await fetch(`${SIN_CLAVE}/api/consejo`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: otro.cookie },
      body: JSON.stringify({ mensajes: [{ rol: 'yo', texto: 'hola' }] }) });
    const t3 = await r3.json();
    comprobar(r3.status === 503 && /ANTHROPIC_API_KEY/.test(t3.error), `avisa qué falta (${r3.status})`);
  }
} finally {
  servidor.close();
}

terminar();
