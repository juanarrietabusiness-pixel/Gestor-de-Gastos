/**
 * El consejero: preguntarle a Claude sobre esta plata, en vivo.
 *
 * La idea que lo justifica: la app ya sabe todo —cuanto entró, en qué se fue,
 * si cada cuenta da, qué falta pagar— pero no sabe QUE HACER con eso. Esto
 * pone ese criterio encima de los numeros propios, no de numeros genericos.
 *
 * Como esta armado, y por que asi:
 *
 * - El contexto sale de `contextoDelHogar()`: los tres últimos meses con las
 *   mismas funciones que dibujan el Resumen, lo pendiente y las deudas. No hay
 *   dos verdades.
 *
 * - Va al final del `system` con `cache_control`, que es lo unico estable de la
 *   conversacion: la pregunta cambia en cada turno, el contexto no. Asi los
 *   turnos siguientes leen el contexto de cache, a una decima parte del precio.
 *
 * - Tiene UNA herramienta para bajar al detalle cuando el resumen no alcanza
 *   ("¿en que se fue la comida este mes?"). Mandar los 44 movimientos siempre
 *   costaria en cada pregunta lo que casi nunca hace falta.
 *
 * - La respuesta va en streaming: aparece de a poco, se lee mientras se
 *   escribe, y no hay riesgo de que la peticion se corte por tiempo.
 *
 * La clave vive en los secretos de Cloudflare (`wrangler secret put
 * ANTHROPIC_API_KEY`). Nunca llega al navegador: el navegador le habla a este
 * Worker, y este Worker le habla a Claude.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import { cuerpo, error, json } from '../http.ts';
import { contexto, enLibros, type Contexto } from '../acceso.ts';
import { hoyPanama, moverMes, periodoDe } from '../../shared/quincena.ts';
import { aCategoria, type Fila } from '../filas.ts';
import { buscarMovimientos as buscar } from './movimientos.ts';
import { resumenMes } from './resumen.ts';
import { pagosDe } from './recurrentes.ts';
import { listarDeudas } from './deudas.ts';

const MODELO = 'claude-opus-5-5';

/** Cuantas veces puede pedir detalle antes de tener que responder. */
const MAX_VUELTAS = 4;

/** Turnos que se aceptan en una conversacion. Ver el limite mas abajo. */
const MAX_MENSAJES = 40;

const INSTRUCCIONES = `Eres el consejero financiero de Juan y su esposa. Llevan
sus cuentas en la misma app: Juancito Ads (su agencia), Baby Caleb (una tienda
de pañales), Hogar y las que creen aparte, como una de ahorro. Los nombres y
los números están en el contexto.

COMO RESPONDER

- Directo y corto. Dos o tres frases cuando alcanza. Sin preámbulos.
- Empieza por la respuesta. Un número concreto vale más que un párrafo.
- Si te piden una decisión, recomienda una y di bajo qué supuesto cambiaría.
- Español latinoamericano neutro, de tú. Nada de voseo ni de España.
- Nada de listas largas ni títulos. Es un chat.

QUE HAY EN LA APP

- MOVIMIENTOS: cada ingreso o gasto, con cuenta, categoría, cliente o producto,
  método de pago, nota y foto del recibo. Se registran con el botón + en tres
  toques: monto, cuenta, categoría.
- MOVER PLATA: pasar plata de una cuenta a otra (por ejemplo, al ahorro), con
  el botón + → Mover. No es gasto ni ingreso: no cambia la ganancia, solo baja
  el saldo de una cuenta y sube el de otra. Un pago fijo también puede ir a
  otra cuenta: al tocar "Listo" la plata se mueve en vez de gastarse.
  Un ahorro puede ser de un negocio (su reserva) o de los dueños. Lo movido se
  etiqueta solo: de un negocio a una cuenta de los dueños es un RETIRO de los
  dueños (sacan ganancia del negocio); dentro del mismo negocio o entre cuentas
  de los dueños, una transferencia; de los dueños a un negocio, un aporte.
- CATEGORIAS por grupo: Gastos fijos, Membresías, Gastos variables, Otros
  gastos y El Señor (diezmo 12 %, Metanoia, generosidad 1 %). Cada una puede
  ser deducible para la renta.
- PAGOS FIJOS: mensuales, por quincena (el 15 y el 30) o anuales. Cada mes
  crean sus pagos pendientes y al tocar "Listo" se vuelven movimiento. Los
  cobros fijos (clientes de Juancito, ventas, pagos al hogar) funcionan igual.
- DEUDAS: lo que deben y lo que les deben, con abonos.
- RESUMEN y CIERRE DE MES: ingresos, gastos, ganancia y capital en banco por
  cuenta; al cerrar se anota el saldo real del banco y se calculan diezmo y
  generosidad. Sin cerrar, el dueño puede "ajustar el saldo de hoy" de una
  cuenta para que el estimado parta del número real del banco.
- RENTA: gastos deducibles con recibo y Excel para el contador.

Si recomiendas algo, dilo con el nombre que tiene en la app ("agrégalo como
pago fijo", "márcalo deducible", "anota la deuda"). Si algo no existe, dilo en
una línea en vez de inventarlo.

COMO LEER LOS NUMEROS

- Todo viene en centavos enteros: 55924 es $559.24. Conviértelo al escribir.
- "plan" es lo que dicen los pagos fijos del mes; ingresos y gastos son lo
  registrado. Un mes en curso va incompleto: no lo compares como si estuviera
  cerrado.
- El capital marcado como estimado sale de lo último que se anotó del banco
  (un cierre o un "ajustar saldo de hoy") más lo que pasó después; el de un
  mes cerrado es el saldo real del banco.
- Las cuentas no se tapan entre sí: si una pierde, dilo por su nombre.
- "traspasos" es lo que se movió entre cuentas en el mes (+ entró, − salió):
  ya está en el capital, pero no es ingreso ni gasto. "retiros" es la parte que
  salió de esa cuenta para los dueños y "aportes" lo que ellos le metieron.
  Un retiro no baja la ganancia, pero sí la caja del negocio: si un negocio
  saca más de lo que gana, dilo.

CRITERIO

1. Que cada cuenta cubra sus pagos fijos del mes.
2. Un colchón de tres a seis meses de gastos fijos antes de invertir.
3. Deuda cara antes que inversión.
4. Los impuestos de un negocio son plata ajena: apártalos.
5. Un cliente que es más de la mitad de lo que entra es un riesgo.

HONESTIDAD

- Si el dato no está, dilo. No estimes lo que no tienes.
- Si un número no cuadra, márcalo: seguramente falta registrar algo.
- Si hace falta el detalle, usa la herramienta; no lo inventes.
- Sobre inversiones das principios, no productos ni predicciones.`;

const HERRAMIENTA: Anthropic.Tool = {
  name: 'buscar_movimientos',
  description:
    'Los movimientos uno por uno, para cuando los totales del contexto no '
    + 'alcanzan: "¿en qué se fue la comida este mes?", "¿qué cobró Juancito Ads en '
    + 'diciembre?". Devuelve como máximo 60, del más nuevo al más viejo.',
  input_schema: {
    type: 'object',
    properties: {
      libro: {
        type: 'string',
        description: 'Nombre de la cuenta, tal como figura en el contexto.',
      },
      texto: { type: 'string', description: 'Texto a buscar en la nota, la categoría o el cliente.' },
      desde: { type: 'string', description: 'Mes inicial YYYY-MM, inclusive.' },
      hasta: { type: 'string', description: 'Mes final YYYY-MM, inclusive.' },
      tipo: {
        type: 'string',
        enum: ['ingreso', 'gasto'],
        description: 'Para quedarse con uno solo de los dos.',
      },
    },
    additionalProperties: false,
  },
};

/** Ejecuta la herramienta contra la base. Devuelve texto compacto. */
async function buscarMovimientos(env: Env, ctx: Contexto, args: Record<string, unknown>): Promise<string> {
  // Solo los libros que ve quien pregunta: si no, la esposa podría enterarse
  // por la herramienta de que existe un libro que no le toca.
  const enL = enLibros(ctx, 1);
  const libros = await env.DB.prepare(
    `SELECT id, nombre FROM libro WHERE id IN ${enL.sql} ORDER BY orden`,
  ).bind(...enL.valores).all<{ id: string; nombre: string }>();
  const pedido = typeof args.libro === 'string' ? args.libro.toLowerCase().trim() : null;
  const libro = pedido ? libros.results.find((l) => l.nombre.toLowerCase() === pedido) : undefined;
  if (pedido && !libro) {
    return `No existe la cuenta "${String(args.libro)}". Las que hay: ${libros.results.map((l) => l.nombre).join(', ')}.`;
  }
  const mes = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? v : null);
  const desde = mes(args.desde);
  const hasta = mes(args.hasta);
  const movs = await buscar(env, ctx, {
    libroId: libro?.id ?? null,
    texto: typeof args.texto === 'string' ? args.texto : null,
    tipo: args.tipo === 'ingreso' || args.tipo === 'gasto' ? args.tipo : null,
    desde: desde ? `${desde}-01` : null,
    hasta: hasta ? `${hasta}-31` : null,
    limite: 200,
  });
  if (movs.length === 0) return 'Ningún movimiento coincide con eso.';
  const cats = await env.DB.prepare(
    'SELECT c.* FROM categoria c JOIN libro l ON l.id = c.libro_id WHERE l.household_id = ?1',
  ).bind(ctx.householdId).all<Fila>();
  const nombreCat = new Map(cats.results.map((f) => { const c = aCategoria(f); return [c.id, c.nombre]; }));
  const nombreLibro = new Map(libros.results.map((l) => [l.id, l.nombre]));
  const neto = movs.reduce((s, m) => s + (m.tipo === 'ingreso' ? m.monto : -m.monto), 0);
  const lineas = movs.slice(0, 60).map((m) =>
    `${m.fecha} ${m.tipo === 'ingreso' ? '+' : '-'}${m.monto} ${nombreLibro.get(m.libroId) ?? ''} `
    + `[${nombreCat.get(m.categoriaId ?? '') ?? 'sin categoría'}]${m.nota ? ` ${m.nota}` : ''}`);
  return `${movs.length} movimientos, neto ${neto} centavos${movs.length > 60 ? ' (van los 60 más nuevos)' : ''}:\n`
    + lineas.join('\n');
}

/** Lo que el consejero ve siempre: los tres últimos meses, lo pendiente y las deudas. */
async function contextoDelHogar(env: Env, ctx: Contexto) {
  const hoy = hoyPanama();
  const per = periodoDe(hoy);
  const [actual, anterior, antes, pagos, deudas] = await Promise.all([
    resumenMes(env, ctx, per),
    resumenMes(env, ctx, moverMes(per, -1)),
    resumenMes(env, ctx, moverMes(per, -2)),
    pagosDe(env, ctx, per),
    listarDeudas(env, ctx),
  ]);
  const nombre = new Map(actual.libros.map((l) => [l.id, l.nombre]));
  const meses = [antes, anterior, actual].map((r, i) => ({
    mes: moverMes(per, i - 2),
    cerrado: r.cerrado,
    libros: r.filas.map((f) => ({ libro: nombre.get(f.libroId), ...f, libroId: undefined })),
  }));
  return {
    hoy,
    quienPregunta: ctx.displayName,
    meses,
    pendientes: [...pagos.atrasados, ...pagos.pagos].filter((p) => p.estado === 'pendiente')
      .map((p) => ({ libro: nombre.get(p.libroId), nombre: p.nombre, tipo: p.tipo, fecha: p.fecha, monto: p.monto })),
    deudas: deudas.filter((d) => d.saldo !== 0)
      .map((d) => ({ libro: nombre.get(d.libroId), direccion: d.direccion, persona: d.persona, saldo: d.saldo })),
  };
}

export async function preguntar(
  req: Request, env: Env, sesion: Sesion,
): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) {
    return error(
      'El consejero no está configurado. Falta cargar ANTHROPIC_API_KEY como '
      + 'secreto en GitHub y volver a publicar.',
      503,
    );
  }

  const body = await cuerpo(req);
  const entrada = Array.isArray(body.mensajes) ? body.mensajes : null;
  if (!entrada || entrada.length === 0) return error('Falta la pregunta', 400);
  // La conversacion entera viaja en cada pedido, asi que se acota: sin techo,
  // cada turno sale mas caro que el anterior.
  if (entrada.length > MAX_MENSAJES) {
    return error('La conversación es muy larga. Empieza una nueva.', 400);
  }

  const mensajes: Anthropic.MessageParam[] = [];
  for (const m of entrada) {
    if (typeof m !== 'object' || m === null) return error('Mensaje inválido', 400);
    const o = m as Record<string, unknown>;
    const texto = typeof o.texto === 'string' ? o.texto.slice(0, 4000) : '';
    if (!texto.trim()) continue;
    mensajes.push({ role: o.rol === 'claude' ? 'assistant' : 'user', content: texto });
  }
  if (mensajes.length === 0 || mensajes[0].role !== 'user') {
    return error('La conversación tiene que empezar con una pregunta', 400);
  }

  const ctx = await contexto(env, sesion);
  const resumen = await contextoDelHogar(env, ctx);

  const cliente = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}),
  });

  // El navegador recibe texto plano a medida que llega. Texto y no SSE porque
  // lo unico que viaja es la respuesta: no hay eventos que distinguir, y del
  // otro lado se lee con un ReadableStream y listo.
  const { readable, writable } = new TransformStream();
  const escritor = writable.getWriter();
  const codificar = new TextEncoder();

  const responder = async () => {
    try {
      for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta += 1) {
        const corriente = cliente.messages.stream({
          model: MODELO,
          // Techo de TODO lo que genera, y pensar gasta de este mismo
          // presupuesto. Con 4000 una pregunta que lo haga pensar un rato
          // dejaba la respuesta cortada a la mitad. Alto no cuesta nada: solo
          // se paga lo que sale, y el prompt ya pide respuestas cortas.
          max_tokens: 16000,
          thinking: { type: 'adaptive' },
          // Preguntas concretas sobre pocos numeros, y ademas pidieron
          // respuestas cortas: pensar de mas aca solo agrega demora y preambulo.
          output_config: { effort: 'medium' },
          system: [
            { type: 'text', text: INSTRUCCIONES },
            {
              // Ultimo bloque del system, y por eso el corte de cache: las
              // instrucciones y el contexto no cambian entre turnos.
              type: 'text',
              text: `NÚMEROS DE LOS LIBROS, AL DÍA DE HOY:\n\n${JSON.stringify(resumen)}`,
              cache_control: { type: 'ephemeral' },
            },
          ],
          messages: mensajes,
          tools: [HERRAMIENTA],
        });

        corriente.on('text', (fragmento) => {
          void escritor.write(codificar.encode(fragmento));
        });

        const respuesta = await corriente.finalMessage();

        /*
         * Una negativa termina con 200 y sin texto.
         *
         * `stop_reason: 'refusal'` es una respuesta valida del modelo, no un
         * error: no lanza, no cambia el codigo de estado y no escribe nada en
         * la corriente. Sin esto la pantalla se quedaba con los tres puntitos
         * animandose para siempre, que desde afuera es indistinguible de
         * «sigue pensando».
         */
        if (respuesta.stop_reason === 'refusal') {
          await escritor.write(codificar.encode(
            'No puedo responder eso. Pregúntalo de otra forma, o pregúntame '
            + 'algo sobre los números de estas cuentas.',
          ));
          break;
        }

        // Se quedo sin techo antes de terminar de escribir. Pasa con una
        // respuesta larguisima; decirlo es mejor que cortarla en seco.
        if (respuesta.stop_reason === 'max_tokens') {
          await escritor.write(codificar.encode(
            '\n\n(La respuesta quedó cortada por lo larga. Pregunta por una '
            + 'parte y te la desarrollo.)',
          ));
          break;
        }

        if (respuesta.stop_reason !== 'tool_use') break;

        // Pidio detalle: se lo damos y vuelve a hablar.
        const pedidos = respuesta.content.filter(
          (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
        );
        mensajes.push({ role: 'assistant', content: respuesta.content });
        mensajes.push({
          role: 'user',
          content: await Promise.all(pedidos.map(async (p) => ({
            type: 'tool_result' as const,
            tool_use_id: p.id,
            content: await buscarMovimientos(env, ctx, (p.input ?? {}) as Record<string, unknown>),
          }))),
        });
      }
    } catch (e) {
      // Puede haber texto ya escrito, asi que el aviso va por la misma
      // corriente: el codigo de estado ya se mando y no se puede cambiar.
      const motivo = e instanceof Anthropic.AuthenticationError
        ? 'La clave de Claude no es válida.'
        : e instanceof Anthropic.RateLimitError
          ? 'Demasiadas preguntas seguidas. Prueba de nuevo en un minuto.'
          : e instanceof Error ? e.message : 'Algo falló';
      await escritor.write(codificar.encode(`\n\n⚠️ ${motivo}`));
    } finally {
      await escritor.close();
    }
  };

  // No se espera: devolver el lado legible ya mantiene viva la peticion
  // mientras se escriba, y esperar aca retrasaria la respuesta hasta el final.
  void responder();

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/** Si el consejero esta disponible, para que la pantalla no ofrezca algo roto. */
export const estado = async (_r: Request, env: Env, _s: Sesion) =>
  json({ disponible: Boolean(env.ANTHROPIC_API_KEY) });
