/**
 * Servidor MCP: Claude habla con la app.
 *
 * JSON-RPC 2.0 sobre HTTP (transporte "Streamable HTTP", respondiendo JSON
 * simple). Cada persona tiene su clave; la clave entra en la URL
 * (/mcp/<clave>) o en el encabezado Authorization: Bearer <clave>. Con la
 * clave, Claude puede lo mismo que esa persona en la app: ni más ni menos.
 */

import type { Env } from './env.ts';
import type { Sesion } from './auth.ts';
import { sha256Hex } from './auth.ts';
import { avisar, contexto, enLibros, type Contexto } from './acceso.ts';
import { ErrorHttp, ErrorValidacion } from './http.ts';
import { fechaCorta, hoyPanama, moverMes, nombreMes, periodoDe } from '../shared/quincena.ts';
import type { Categoria, Fuente, Libro, Recurrente } from '../shared/tipos.ts';
import { METODOS } from '../shared/tipos.ts';
import { aCategoria, aFuente, aLibro, type Fila } from './filas.ts';
import { buscarMovimientos, crearMovimiento } from './routes/movimientos.ts';
import {
  crearRecurrente, editarRecurrente, listarRecurrentes, marcarPagado, pagosDe, type DatosRecurrente,
} from './routes/recurrentes.ts';
import { cambiarFuente, nuevaFuente } from './routes/libros.ts';
import { listarDeudas } from './routes/deudas.ts';
import { cerrarMes, resumenMes } from './routes/resumen.ts';
import { crearTraspaso } from './routes/traspasos.ts';
import { ajustarSaldos } from './routes/ajustes.ts';

const VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version',
};

const respuesta = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

// --- autenticación -----------------------------------------------------------

export async function sesionDeClave(env: Env, clave: string): Promise<Sesion | null> {
  if (!/^gg_[A-Za-z0-9_-]{20,100}$/.test(clave)) return null;
  const hash = await sha256Hex(clave);
  const fila = await env.DB.prepare(
    `SELECT m.id, m.household_id, m.email, m.display_name, m.color, m.rol
       FROM clave_mcp k JOIN member m ON m.id = k.member_id WHERE k.token_hash = ?1`,
  ).bind(hash).first<Fila>();
  if (!fila) return null;
  await env.DB.prepare('UPDATE clave_mcp SET usado_en = ?1 WHERE token_hash = ?2').bind(Date.now(), hash).run();
  return {
    memberId: String(fila.id),
    householdId: String(fila.household_id),
    email: String(fila.email),
    displayName: String(fila.display_name),
    color: String(fila.color),
    rol: fila.rol === 'dueno' ? 'dueno' : 'miembro',
  };
}

// --- herramientas --------------------------------------------------------------

interface Herramienta {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  soloDueno?: boolean;
}

const MES = { type: 'string', description: 'Mes en formato YYYY-MM. Si no se da, el mes actual.' };
const LIBRO = { type: 'string', description: 'Nombre de la cuenta: Juancito Ads, Baby Caleb, Hogar u otra que hayan creado (ver_libros las lista).' };

const HERRAMIENTAS: Herramienta[] = [
  {
    name: 'ver_libros',
    title: 'Ver cuentas y categorías',
    description: 'Lista las cuentas que puedes ver, con sus categorías de gasto e ingreso y sus clientes o productos. Úsala antes de registrar si no sabes el nombre exacto de una categoría.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'registrar_movimiento',
    title: 'Registrar un gasto o ingreso',
    description: 'Registra un gasto o un ingreso en una cuenta. El monto va en dólares (por ejemplo 12.50).',
    inputSchema: {
      type: 'object',
      properties: {
        libro: LIBRO,
        tipo: { type: 'string', enum: ['gasto', 'ingreso'], description: 'Por defecto, gasto.' },
        monto: { type: 'number', description: 'Monto en dólares, mayor que cero.' },
        categoria: { type: 'string', description: 'Nombre de la categoría (ver_libros). Si no se da, se usa Varios.' },
        cliente_o_producto: { type: 'string', description: 'Cliente, producto o negocio, si aplica.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto, hoy.' },
        metodo: { type: 'string', enum: [...METODOS] },
        nota: { type: 'string', description: 'Detalle corto.' },
      },
      required: ['libro', 'monto'],
    },
  },
  {
    name: 'mover_plata',
    title: 'Mover plata entre cuentas',
    description: 'Pasa plata de una cuenta a otra (por ejemplo, de Baby Caleb a Ahorro). Baja el saldo de una y sube el de la otra. No cuenta como gasto ni como ingreso, así que no cambia la ganancia de ninguna. Se etiqueta solo: de un negocio a una cuenta de los dueños (la casa o un ahorro de ellos) es un retiro de los dueños; dentro del mismo negocio o entre cuentas de los dueños, una transferencia; de los dueños a un negocio, un aporte. El monto va en dólares.',
    inputSchema: {
      type: 'object',
      properties: {
        desde: { ...LIBRO, description: 'Cuenta de donde sale la plata.' },
        hacia: { ...LIBRO, description: 'Cuenta a donde llega la plata.' },
        monto: { type: 'number', description: 'Monto en dólares, mayor que cero.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto, hoy.' },
        nota: { type: 'string', description: 'Detalle corto, por ejemplo "ahorro de la quincena".' },
      },
      required: ['desde', 'hacia', 'monto'],
    },
  },
  {
    name: 'ver_resumen',
    title: 'Ver el resumen del mes',
    description: 'Ingresos, gastos, ganancia y capital en banco de un mes, por cuenta y en total, comparado con el mes anterior y con lo planeado.',
    inputSchema: { type: 'object', properties: { mes: MES, libro: LIBRO } },
  },
  {
    name: 'pagos_pendientes',
    title: 'Ver pagos pendientes',
    description: 'Pagos y cobros fijos que faltan en el mes (y los atrasados de meses anteriores), con su id para marcarlos.',
    inputSchema: { type: 'object', properties: { mes: MES, libro: LIBRO } },
  },
  {
    name: 'marcar_pagado',
    title: 'Marcar un pago como listo',
    description: 'Marca un pago o cobro fijo como listo y crea el movimiento. Se puede dar el id (de pagos_pendientes) o el nombre del pago.',
    inputSchema: {
      type: 'object',
      properties: {
        pago_id: { type: 'string' },
        nombre: { type: 'string', description: 'Nombre del pago fijo, por ejemplo Alquiler.' },
        libro: LIBRO,
        mes: MES,
        monto: { type: 'number', description: 'Si se pagó otro monto, en dólares.' },
      },
    },
  },
  {
    name: 'agregar_recurrente',
    title: 'Agregar un pago fijo',
    description: 'Agrega un pago (o cobro) que se repite: mensual, por quincena (el 15 y el 30) o anual. El monto es el total del mes (o del año si es anual), en dólares.',
    inputSchema: {
      type: 'object',
      properties: {
        libro: LIBRO,
        nombre: { type: 'string' },
        monto: { type: 'number' },
        tipo: { type: 'string', enum: ['gasto', 'ingreso'] },
        frecuencia: { type: 'string', enum: ['mensual', 'quincenal', 'anual'] },
        dia: { type: 'integer', minimum: 1, maximum: 31, description: 'Día de pago (mensual o anual). Por defecto 30.' },
        mes_del_anio: { type: 'integer', minimum: 1, maximum: 12, description: 'Solo si es anual.' },
        categoria: { type: 'string' },
        desde: { type: 'string', description: 'Primer mes, YYYY-MM. Por defecto el actual.' },
        hasta: { type: 'string', description: 'Último mes, YYYY-MM. Vacío si no termina.' },
        cliente: { type: 'string', description: 'Cliente, producto o negocio de la cuenta (ver_libros), si aplica.' },
        mover_a: { type: 'string', description: 'Solo si es un pago que en realidad va a otra cuenta (por ejemplo, el ahorro del mes): el nombre de esa cuenta. Así, al marcarlo listo, la plata se mueve y no cuenta como gasto.' },
      },
      required: ['libro', 'nombre', 'monto'],
    },
  },
  {
    name: 'ver_pagos_fijos',
    title: 'Ver los pagos y cobros fijos',
    description: 'Lista los pagos y cobros fijos de cada cuenta: monto, si va por quincena o una vez al mes, el día y el cliente. Úsala antes de cambiar uno o de agregar otro, para no repetirlo.',
    inputSchema: {
      type: 'object',
      properties: {
        libro: LIBRO,
        incluir_cancelados: { type: 'boolean', description: 'Si también se muestran los cancelados. Por defecto no.' },
      },
    },
  },
  {
    name: 'cambiar_pago_fijo',
    title: 'Cambiar o cancelar un pago fijo',
    description: 'Cambia un pago o cobro fijo: nombre, monto, si va por quincena (el 15 y el 30) o una vez al mes y qué día, categoría, cliente o último mes. Con activo=false se cancela (lo ya pagado queda en el historial); con activo=true se reactiva. Vale desde el mes actual: lo pendiente se rehace con los datos nuevos y lo ya pagado o cobrado no se toca ni se duplica. Solo se manda lo que cambia.',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre actual del pago fijo (ver_pagos_fijos).' },
        libro: { ...LIBRO, description: 'Cuenta del pago fijo, si hay dos con el mismo nombre.' },
        nuevo_nombre: { type: 'string' },
        monto: { type: 'number', description: 'Total del mes (o del año si es anual), en dólares.' },
        frecuencia: { type: 'string', enum: ['mensual', 'quincenal', 'anual'], description: 'mensual: una vez al mes, el día que diga "dia". quincenal: el monto se parte el 15 y el 30.' },
        dia: { type: 'integer', minimum: 1, maximum: 31, description: 'Día de pago si es mensual o anual (30 = fin de mes).' },
        mes_del_anio: { type: 'integer', minimum: 1, maximum: 12, description: 'Solo si es anual.' },
        categoria: { type: 'string' },
        cliente: { type: 'string', description: 'Cliente, producto o negocio de la cuenta. Vacío para quitarlo.' },
        hasta: { type: 'string', description: 'Último mes, YYYY-MM. Vacío si no termina.' },
        activo: { type: 'boolean', description: 'false cancela el pago fijo; true lo reactiva.' },
        mover_a: { type: 'string', description: 'Cuenta a la que va este pago (por ejemplo, Ahorro): al marcarlo listo, la plata se mueve a esa cuenta y no cuenta como gasto. Vacío para que vuelva a ser un gasto normal.' },
      },
      required: ['nombre'],
    },
  },
  {
    name: 'agregar_cliente',
    title: 'Agregar un cliente o producto',
    description: 'Agrega un cliente, producto o negocio a una cuenta, para usarlo en movimientos y pagos fijos.',
    inputSchema: {
      type: 'object',
      properties: {
        libro: LIBRO,
        nombre: { type: 'string' },
        tipo: { type: 'string', enum: ['cliente', 'producto', 'negocio'], description: 'Por defecto, cliente.' },
      },
      required: ['libro', 'nombre'],
    },
  },
  {
    name: 'cambiar_cliente',
    title: 'Renombrar o archivar un cliente',
    description: 'Cambia el nombre de un cliente, producto o negocio, o lo archiva (deja de salir para escoger; su historial queda). Sus movimientos de antes quedan con el nombre nuevo, y sus pagos fijos que se llamaban igual también cambian de nombre.',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre actual (ver_libros).' },
        libro: { ...LIBRO, description: 'Cuenta del cliente, si hay dos con el mismo nombre.' },
        nuevo_nombre: { type: 'string' },
        archivar: { type: 'boolean', description: 'true lo archiva; false lo vuelve a activar.' },
      },
      required: ['nombre'],
    },
  },
  {
    name: 'buscar_movimientos',
    title: 'Buscar movimientos',
    description: 'Busca movimientos por texto (nota, categoría, cliente), mes, cuenta o tipo.',
    inputSchema: {
      type: 'object',
      properties: {
        texto: { type: 'string' },
        mes: { type: 'string', description: 'YYYY-MM' },
        libro: LIBRO,
        tipo: { type: 'string', enum: ['gasto', 'ingreso'] },
        desde: { type: 'string', description: 'YYYY-MM-DD' },
        hasta: { type: 'string', description: 'YYYY-MM-DD' },
        limite: { type: 'integer', minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: 'deudas',
    title: 'Ver deudas',
    description: 'Lo que se debe y lo que nos deben, por cuenta, con lo abonado y el saldo.',
    inputSchema: { type: 'object', properties: { libro: LIBRO } },
  },
  {
    name: 'ajustar_saldo',
    title: 'Ajustar el saldo de hoy',
    description: 'Anota cuánto hay HOY en el banco de una o más cuentas, para que "en el banco" parta de ahí. No cierra ni cambia ningún mes. Solo el dueño. Si hay pagos fijos de antes de hoy sin marcar que ya salieron del banco, conviene marcarlos antes.',
    soloDueno: true,
    inputSchema: {
      type: 'object',
      properties: {
        saldos: {
          type: 'object',
          description: 'Saldo de hoy en el banco de cada cuenta, en dólares. Ejemplo: {"Baby Caleb": 1450.75}',
          additionalProperties: { type: 'number' },
        },
      },
      required: ['saldos'],
    },
  },
  {
    name: 'cerrar_mes',
    title: 'Cerrar el mes',
    description: 'Congela un mes, guarda el saldo real del banco de cada cuenta, calcula diezmo y generosidad, y abre el mes siguiente. Solo el dueño. Pide confirmación a la persona antes de usarla.',
    soloDueno: true,
    inputSchema: {
      type: 'object',
      properties: {
        mes: { type: 'string', description: 'YYYY-MM' },
        saldos: {
          type: 'object',
          description: 'Saldo real del banco de cada cuenta, en dólares. Ejemplo: {"Juancito Ads": 580, "Baby Caleb": 1230, "Hogar": 0}',
          additionalProperties: { type: 'number' },
        },
      },
      required: ['mes', 'saldos'],
    },
  },
];

// --- utilidades ------------------------------------------------------------------

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const aCentavos = (v: unknown, campo = 'monto'): number => {
  const n = typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : Number(v);
  if (!Number.isFinite(n)) throw new ErrorValidacion(`${campo} debe ser un número en dólares`);
  return Math.round(n * 100);
};

function buscarPorNombre<T extends { nombre: string }>(lista: T[], nombre: string): T | undefined {
  const q = plano(nombre);
  return lista.find((x) => plano(x.nombre) === q)
    ?? lista.find((x) => plano(x.nombre).startsWith(q))
    ?? lista.find((x) => plano(x.nombre).includes(q) || q.includes(plano(x.nombre)));
}

/**
 * Uno solo por nombre. Si hay varios con el mismo nombre (en distintos
 * libros) o el nombre es ambiguo, pide precisar en vez de escoger al azar.
 */
function unoPorNombre<T extends { nombre: string; libroId: string }>(
  lista: T[], nombre: unknown, que: string, dondeEsta: (x: T) => string,
): T {
  if (typeof nombre !== 'string' || !nombre.trim()) throw new ErrorValidacion(`Falta el nombre del ${que}`);
  const q = plano(nombre);
  const niveles = [
    lista.filter((x) => plano(x.nombre) === q),
    lista.filter((x) => plano(x.nombre).startsWith(q)),
    lista.filter((x) => plano(x.nombre).includes(q) || q.includes(plano(x.nombre))),
  ];
  const hallados = niveles.find((n) => n.length > 0) ?? [];
  if (hallados.length === 1) return hallados[0];
  if (hallados.length === 0) {
    throw new ErrorValidacion(`No encuentro un ${que} que se llame "${nombre}". Opciones: ${lista.map((x) => x.nombre).join(', ') || 'ninguno'}`);
  }
  throw new ErrorValidacion(`Hay ${hallados.length} que se parecen a "${nombre}": ${hallados.map((x) => `${x.nombre} (${dondeEsta(x)})`).join(', ')}. Di el nombre exacto o la cuenta.`);
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "por quincena ($200.00 el 15 y $200.00 el 30)", "una vez al mes, el día 30", "al año, el 5 de mar". */
function cuando(r: Pick<Recurrente, 'frecuencia' | 'monto' | 'dia' | 'mes'>): string {
  if (r.frecuencia === 'quincenal') {
    const primera = Math.ceil(r.monto / 2);
    return `por quincena (${usd(primera)} el 15 y ${usd(r.monto - primera)} el 30)`;
  }
  if (r.frecuencia === 'anual') return `al año, el ${r.dia} de ${MESES_CORTOS[(r.mes ?? 1) - 1]}`;
  return `una vez al mes, el día ${r.dia}`;
}

const ESTADO_PAGO: Record<string, [string, string]> = {
  pendiente: ['pendiente', 'pendiente'], pagado: ['pagado', 'cobrado'], omitido: ['omitido', 'omitido'],
};

interface Catalogo {
  libros: Libro[];
  categorias: Categoria[];
  fuentes: Fuente[];
}

async function catalogo(env: Env, ctx: Contexto): Promise<Catalogo> {
  const marcas = ctx.libros.map((_, i) => `?${i + 1}`).join(', ') || "''";
  const [l, c, f] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM libro WHERE id IN (${marcas}) AND archivado = 0 ORDER BY orden`).bind(...ctx.libros),
    env.DB.prepare(`SELECT * FROM categoria WHERE libro_id IN (${marcas}) AND archivado = 0 ORDER BY orden`).bind(...ctx.libros),
    env.DB.prepare(`SELECT * FROM fuente WHERE libro_id IN (${marcas}) AND archivado = 0 ORDER BY orden`).bind(...ctx.libros),
  ]);
  return {
    libros: (l.results as Fila[]).map(aLibro),
    categorias: (c.results as Fila[]).map(aCategoria),
    fuentes: (f.results as Fila[]).map(aFuente),
  };
}

function libroDe(cat: Catalogo, nombre: unknown, obligatorio: true): Libro;
function libroDe(cat: Catalogo, nombre: unknown, obligatorio?: false): Libro | null;
function libroDe(cat: Catalogo, nombre: unknown, obligatorio = false): Libro | null {
  if (typeof nombre !== 'string' || !nombre.trim()) {
    if (obligatorio) throw new ErrorValidacion(`Falta la cuenta. Opciones: ${cat.libros.map((l) => l.nombre).join(', ')}`);
    return null;
  }
  const l = buscarPorNombre(cat.libros, nombre);
  if (!l) throw new ErrorValidacion(`No encuentro la cuenta "${nombre}". Opciones: ${cat.libros.map((x) => x.nombre).join(', ')}`);
  return l;
}

function mesDe(v: unknown): string {
  if (v === undefined || v === null || v === '') return periodoDe(hoyPanama());
  const s = String(v);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new ErrorValidacion('El mes va como YYYY-MM');
  return s;
}

// --- ejecutar ----------------------------------------------------------------------

async function ejecutar(env: Env, ctx: Contexto, nombre: string, a: Record<string, unknown>): Promise<string> {
  const herramienta = HERRAMIENTAS.find((h) => h.name === nombre);
  if (!herramienta) throw new ErrorValidacion(`No existe la herramienta ${nombre}`);
  if (herramienta.soloDueno && ctx.rol !== 'dueno') throw new ErrorHttp(403, 'Eso solo lo puede hacer el dueño');
  const cat = await catalogo(env, ctx);
  const nombreLibro = (id: string) => cat.libros.find((l) => l.id === id)?.nombre ?? '';
  const nombreCat = (id: string | null) => cat.categorias.find((c) => c.id === id)?.nombre ?? 'Sin categoría';

  switch (nombre) {
    case 'ver_libros':
      return cat.libros.map((l) => {
        const cats = cat.categorias.filter((c) => c.libroId === l.id);
        const fu = cat.fuentes.filter((f) => f.libroId === l.id);
        const negocio = l.deLibroId ? nombreLibro(l.deLibroId) : '';
        const que = l.tipo === 'negocio' ? 'Negocio' : l.tipo === 'hogar' ? 'Casa'
          : negocio ? `Ahorro de ${negocio} (reserva del negocio)` : 'Ahorro de los dueños';
        return [
          `## ${l.nombre}`,
          que,
          `Gastos: ${cats.filter((c) => c.tipo === 'gasto').map((c) => c.nombre).join(', ')}`,
          `Ingresos: ${cats.filter((c) => c.tipo === 'ingreso').map((c) => c.nombre).join(', ')}`,
          fu.length ? `Clientes / productos: ${fu.map((f) => f.nombre).join(', ')}` : '',
        ].filter(Boolean).join('\n');
      }).join('\n\n');

    case 'registrar_movimiento': {
      const libro = libroDe(cat, a.libro, true);
      const tipo = a.tipo === 'ingreso' ? 'ingreso' : 'gasto';
      const monto = aCentavos(a.monto);
      if (monto <= 0) throw new ErrorValidacion('El monto tiene que ser mayor que cero');
      const cats = cat.categorias.filter((c) => c.libroId === libro.id && c.tipo === tipo);
      let categoria = typeof a.categoria === 'string' && a.categoria.trim() ? buscarPorNombre(cats, a.categoria) : undefined;
      if (a.categoria && !categoria) {
        throw new ErrorValidacion(`No encuentro la categoría "${String(a.categoria)}" en ${libro.nombre}. Opciones: ${cats.map((c) => c.nombre).join(', ')}`);
      }
      categoria ??= tipo === 'gasto' ? buscarPorNombre(cats, 'Varios') ?? cats[0] : cats[0];
      const fuentes = cat.fuentes.filter((f) => f.libroId === libro.id);
      const fuente = typeof a.cliente_o_producto === 'string' && a.cliente_o_producto.trim()
        ? buscarPorNombre(fuentes, a.cliente_o_producto) : undefined;
      const f = typeof a.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.fecha) ? a.fecha : hoyPanama();
      const notaExtra = a.cliente_o_producto && !fuente ? String(a.cliente_o_producto) : '';
      const nota = [typeof a.nota === 'string' ? a.nota.trim() : '', notaExtra].filter(Boolean).join(' · ').slice(0, 300) || null;
      const mov = await crearMovimiento(env, ctx, {
        libroId: libro.id, tipo, monto, fecha: f, categoriaId: categoria?.id ?? null, fuenteId: fuente?.id ?? null,
        metodo: typeof a.metodo === 'string' && (METODOS as readonly string[]).includes(a.metodo) ? a.metodo : null,
        nota, reciboId: null,
      });
      await avisar(env, ctx, 'movimientos');
      return `Listo: ${tipo} de ${usd(mov.monto)} en ${libro.nombre}, categoría ${nombreCat(mov.categoriaId)}, ${fechaCorta(mov.fecha)}${nota ? ` (${nota})` : ''}.`;
    }

    case 'mover_plata': {
      const desde = libroDe(cat, a.desde, true);
      const hacia = libroDe(cat, a.hacia, true);
      if (desde.id === hacia.id) throw new ErrorValidacion('Elige dos cuentas distintas');
      const monto = aCentavos(a.monto);
      if (monto <= 0) throw new ErrorValidacion('El monto tiene que ser mayor que cero');
      const hoy = hoyPanama();
      const fecha = typeof a.fecha === 'string' && a.fecha.trim() ? a.fecha.trim() : hoy;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErrorValidacion('La fecha va como YYYY-MM-DD');
      const nota = typeof a.nota === 'string' && a.nota.trim() ? a.nota.trim().slice(0, 300) : null;
      const tr = await crearTraspaso(env, ctx, { desdeLibroId: desde.id, haciaLibroId: hacia.id, monto, fecha, nota });
      await avisar(env, ctx, 'movimientos');
      const r = await resumenMes(env, ctx, periodoDe(fecha));
      const saldo = (id: string) => {
        const f = r.filas.find((x) => x.libroId === id);
        return f && f.capital !== null ? `${usd(f.capital)}${f.capitalEstimado ? ' (estimado)' : ''}` : null;
      };
      const saldos = [desde, hacia].map((l) => saldo(l.id) ? `${l.nombre} ${saldo(l.id)}` : '').filter(Boolean);
      return [
        `Listo: moví ${usd(monto)} de ${desde.nombre} a ${hacia.nombre}${fecha !== hoy ? ` el ${fechaCorta(fecha)}` : ''}. No cuenta como gasto ni como ingreso.`,
        tr.clase === 'retiro' ? `Queda como retiro de los dueños: sacaron esa plata de ${desde.nombre}. No baja su ganancia.` : '',
        tr.clase === 'aporte' ? `Queda como aporte de los dueños a ${hacia.nombre}. No sube su ganancia.` : '',
        tr.clase === 'entre_negocios' ? 'Va de un negocio a otro.' : '',
        saldos.length ? `Saldo ahora: ${saldos.join(' · ')}` : '',
      ].filter(Boolean).join('\n');
    }

    case 'ver_resumen': {
      const per = mesDe(a.mes);
      const r = await resumenMes(env, ctx, per);
      const soloLibro = libroDe(cat, a.libro);
      const filas = r.filas.filter((f) => !soloLibro || f.libroId === soloLibro.id);
      const ant = (id: string) => r.anterior.find((f) => f.libroId === id);
      const lineas = filas.map((f) => {
        const p = ant(f.libroId);
        const dif = p ? f.ganancia - p.ganancia : 0;
        return [
          `## ${nombreLibro(f.libroId)}`,
          `Ingresos ${usd(f.ingresos)} · Gastos ${usd(f.gastos)} · Ganancia ${usd(f.ganancia)}`,
          f.capital !== null ? `Capital en banco ${usd(f.capital)}${f.capitalEstimado ? ' (estimado)' : ''}` : '',
          f.traspasos ? `Movido entre cuentas: ${f.traspasos > 0 ? '+' : '−'}${usd(Math.abs(f.traspasos))} (no es ingreso ni gasto)` : '',
          f.retiros ? `De eso, retiros de los dueños: ${usd(f.retiros)} (salió de la caja; no es gasto ni baja la ganancia)` : '',
          f.aportes ? `De eso, aportes de los dueños: ${usd(f.aportes)} (no es ingreso ni sube la ganancia)` : '',
          f.plan.ingresos || f.plan.gastos ? `Planeado: ingresos ${usd(f.plan.ingresos)}, gastos ${usd(f.plan.gastos)}` : '',
          p ? `Frente a ${nombreMes(moverMes(per, -1), false)}: ganancia ${dif >= 0 ? '+' : ''}${usd(dif)}` : '',
        ].filter(Boolean).join('\n');
      });
      if (!soloLibro && filas.length > 1) {
        const t = filas.reduce((s, f) => ({ i: s.i + f.ingresos, g: s.g + f.gastos }), { i: 0, g: 0 });
        lineas.unshift(`# ${nombreMes(per)}${r.cerrado ? ' (cerrado)' : ''}\nTotal: ingresos ${usd(t.i)} · gastos ${usd(t.g)} · ganancia ${usd(t.i - t.g)}`);
      } else {
        lineas.unshift(`# ${nombreMes(per)}${r.cerrado ? ' (cerrado)' : ''}`);
      }
      return lineas.join('\n\n');
    }

    case 'pagos_pendientes': {
      const per = mesDe(a.mes);
      const soloLibro = libroDe(cat, a.libro);
      const { pagos, atrasados } = await pagosDe(env, ctx, per);
      const pend = [...atrasados, ...pagos].filter((p) => p.estado === 'pendiente' && (!soloLibro || p.libroId === soloLibro.id));
      if (pend.length === 0) return `No hay pagos pendientes en ${nombreMes(per)}.`;
      const linea = (p: typeof pend[number]) =>
        `- ${fechaCorta(p.fecha)} · ${p.nombre}${p.quincena ? ` (quincena del ${p.quincena === 1 ? '15' : '30'})` : ''} · ${usd(p.monto)} · ${nombreLibro(p.libroId)}${p.haciaLibroId ? ` → se mueve a ${nombreLibro(p.haciaLibroId) || 'otra cuenta'}` : ''} · id ${p.id}`;
      const porPagar = pend.filter((p) => p.tipo === 'gasto');
      const porCobrar = pend.filter((p) => p.tipo === 'ingreso');
      return [
        `# Pendientes de ${nombreMes(per)}`,
        porPagar.length ? `Por pagar (${usd(porPagar.reduce((s, p) => s + p.monto, 0))}):\n${porPagar.map(linea).join('\n')}` : '',
        porCobrar.length ? `Por cobrar (${usd(porCobrar.reduce((s, p) => s + p.monto, 0))}):\n${porCobrar.map(linea).join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
    }

    case 'marcar_pagado': {
      let id = typeof a.pago_id === 'string' ? a.pago_id : '';
      if (!id) {
        if (typeof a.nombre !== 'string' || !a.nombre.trim()) throw new ErrorValidacion('Da el pago_id o el nombre del pago');
        const per = mesDe(a.mes);
        const soloLibro = libroDe(cat, a.libro);
        const { pagos, atrasados } = await pagosDe(env, ctx, per);
        const pend = [...atrasados, ...pagos]
          .filter((p) => p.estado === 'pendiente' && (!soloLibro || p.libroId === soloLibro.id))
          .map((p) => ({ ...p, nombre: p.nombre }));
        const p = buscarPorNombre(pend, a.nombre);
        if (!p) throw new ErrorValidacion(`No hay un pago pendiente que se llame "${a.nombre}" en ${nombreMes(per)}`);
        id = p.id;
      }
      const pago = await marcarPagado(env, ctx, id, { monto: a.monto === undefined ? undefined : aCentavos(a.monto) });
      await avisar(env, ctx, 'pagos');
      if (pago.haciaLibroId) {
        return `Listo: ${pago.nombre} (${usd(pago.monto)}) se movió de ${nombreLibro(pago.libroId)} a ${nombreLibro(pago.haciaLibroId) || 'otra cuenta'}. No cuenta como gasto.`;
      }
      return `Listo: ${pago.nombre} (${usd(pago.monto)}) marcado como ${pago.tipo === 'gasto' ? 'pagado' : 'cobrado'} en ${nombreLibro(pago.libroId)}.`;
    }

    case 'agregar_recurrente': {
      const libro = libroDe(cat, a.libro, true);
      const hacia = libroDe(cat, a.mover_a);
      if (hacia && a.tipo === 'ingreso') throw new ErrorValidacion('Solo un pago puede ir a otra cuenta, no un cobro');
      if (hacia && hacia.id === libro.id) throw new ErrorValidacion('mover_a tiene que ser otra cuenta');
      const tipo = a.tipo === 'ingreso' ? 'ingreso' : 'gasto';
      const frecuencia = a.frecuencia === 'quincenal' || a.frecuencia === 'anual' ? a.frecuencia : 'mensual';
      const cats = cat.categorias.filter((c) => c.libroId === libro.id && c.tipo === tipo);
      const categoria = typeof a.categoria === 'string' ? buscarPorNombre(cats, a.categoria) : buscarPorNombre(cats, String(a.nombre));
      const desde = typeof a.desde === 'string' && /^\d{4}-\d{2}$/.test(a.desde) ? a.desde : periodoDe(hoyPanama());
      const hasta = typeof a.hasta === 'string' && /^\d{4}-\d{2}$/.test(a.hasta) ? a.hasta : null;
      const monto = aCentavos(a.monto);
      const fuentes = cat.fuentes.filter((f) => f.libroId === libro.id);
      const fuente = typeof a.cliente === 'string' && a.cliente.trim()
        ? unoPorNombre(fuentes, a.cliente, `cliente de ${libro.nombre}`, () => libro.nombre)
        : tipo === 'ingreso' ? fuentes.find((f) => plano(f.nombre) === plano(String(a.nombre))) : undefined;
      await crearRecurrente(env, ctx, {
        libroId: libro.id, tipo, nombre: String(a.nombre).trim().slice(0, 60), monto, frecuencia,
        dia: Math.min(Math.max(Number(a.dia ?? 30) || 30, 1), 31),
        mes: frecuencia === 'anual' ? Math.min(Math.max(Number(a.mes_del_anio ?? 1) || 1, 1), 12) : null,
        categoriaId: hacia ? null : categoria?.id ?? null, fuenteId: fuente?.id ?? null, desde, hasta, activo: true,
        nota: null, haciaLibroId: hacia?.id ?? null,
      });
      await avisar(env, ctx, 'pagos');
      if (hacia) {
        return `Listo: "${String(a.nombre)}" de ${usd(monto)} ${frecuencia === 'quincenal' ? 'al mes, partido el 15 y el 30' : frecuencia === 'anual' ? 'al año' : `al mes, el día ${Number(a.dia ?? 30) || 30}`} se moverá de ${libro.nombre} a ${hacia.nombre}. Al marcarlo listo no cuenta como gasto.`;
      }
      return `Listo: nuevo ${tipo === 'gasto' ? 'pago' : 'cobro'} fijo "${String(a.nombre)}" de ${usd(monto)} ${frecuencia === 'quincenal' ? 'al mes, partido el 15 y el 30' : frecuencia === 'anual' ? 'al año' : `al mes, el día ${Number(a.dia ?? 30) || 30}`}, en ${libro.nombre}.`;
    }

    case 'ver_pagos_fijos': {
      const soloLibro = libroDe(cat, a.libro);
      const todos = (await listarRecurrentes(env, ctx)).filter((r) => !soloLibro || r.libroId === soloLibro.id);
      const conCancelados = a.incluir_cancelados === true;
      const nombreFuente = (id: string | null) => cat.fuentes.find((f) => f.id === id)?.nombre;
      const linea = (r: Recurrente) => [
        `- ${r.nombre} · ${r.formula === 'diezmo' ? `se calcula solo (${r.nota ?? 'diezmo'}), ${cuando(r)}` : `${usd(r.monto)} ${cuando(r)}`}`,
        nombreFuente(r.fuenteId) && nombreFuente(r.fuenteId) !== r.nombre ? ` · cliente ${nombreFuente(r.fuenteId)}` : '',
        r.haciaLibroId ? ` · se mueve a ${nombreLibro(r.haciaLibroId) || 'otra cuenta'} (no es gasto)` : '',
        r.hasta ? ` · hasta ${r.hasta}` : '',
        r.desde > periodoDe(hoyPanama()) ? ` · empieza ${r.desde}` : '',
      ].join('');
      const alMes = (rs: Recurrente[]) => rs.filter((r) => r.frecuencia !== 'anual').reduce((t, r) => t + r.monto, 0);
      const bloques = cat.libros.filter((l) => !soloLibro || l.id === soloLibro.id).map((l) => {
        const rs = todos.filter((r) => r.libroId === l.id);
        const activos = rs.filter((r) => r.activo);
        const cobros = activos.filter((r) => r.tipo === 'ingreso');
        const pagos = activos.filter((r) => r.tipo === 'gasto');
        const cancelados = rs.filter((r) => !r.activo);
        return [
          `## ${l.nombre}`,
          cobros.length ? `Cobros fijos (${usd(alMes(cobros))} al mes):\n${cobros.map(linea).join('\n')}` : 'Sin cobros fijos.',
          pagos.length ? `Pagos fijos (${usd(alMes(pagos))} al mes):\n${pagos.map(linea).join('\n')}` : 'Sin pagos fijos.',
          conCancelados && cancelados.length ? `Cancelados:\n${cancelados.map(linea).join('\n')}` : '',
        ].filter(Boolean).join('\n');
      });
      return bloques.join('\n\n') || 'No hay cuentas.';
    }

    case 'cambiar_pago_fijo': {
      const soloLibro = libroDe(cat, a.libro);
      const recs = (await listarRecurrentes(env, ctx)).filter((r) => !soloLibro || r.libroId === soloLibro.id);
      const r = unoPorNombre(recs, a.nombre, 'pago fijo', (x) => nombreLibro(x.libroId));
      const libro = cat.libros.find((l) => l.id === r.libroId);
      if (!libro) throw new ErrorValidacion('Ese pago fijo está en una cuenta archivada');
      const d: DatosRecurrente = {
        libroId: r.libroId, tipo: r.tipo, nombre: r.nombre, monto: r.monto, frecuencia: r.frecuencia, dia: r.dia,
        mes: r.mes, categoriaId: r.categoriaId, fuenteId: r.fuenteId, desde: r.desde, hasta: r.hasta,
        activo: r.activo, nota: r.nota, haciaLibroId: r.haciaLibroId,
      };
      const cambia: string[] = [];
      if (typeof a.nuevo_nombre === 'string' && a.nuevo_nombre.trim()) {
        d.nombre = a.nuevo_nombre.trim().slice(0, 60); cambia.push('nombre');
      }
      if (a.monto !== undefined && a.monto !== null && a.monto !== '') {
        d.monto = aCentavos(a.monto);
        if (d.monto < 0) throw new ErrorValidacion('El monto no puede ser negativo');
        cambia.push('monto');
      }
      if (a.frecuencia !== undefined) {
        if (a.frecuencia !== 'mensual' && a.frecuencia !== 'quincenal' && a.frecuencia !== 'anual') {
          throw new ErrorValidacion('frecuencia va como mensual, quincenal o anual');
        }
        d.frecuencia = a.frecuencia; cambia.push('frecuencia');
      }
      if (a.dia !== undefined) {
        const dia = Number(a.dia);
        if (!Number.isInteger(dia) || dia < 1 || dia > 31) throw new ErrorValidacion('El día va de 1 a 31');
        d.dia = dia; cambia.push('día');
      }
      if (a.mes_del_anio !== undefined) {
        const mes = Number(a.mes_del_anio);
        if (!Number.isInteger(mes) || mes < 1 || mes > 12) throw new ErrorValidacion('mes_del_anio va de 1 a 12');
        d.mes = mes; cambia.push('mes');
      }
      d.mes = d.frecuencia === 'anual' ? d.mes ?? 1 : null;
      if (typeof a.categoria === 'string' && a.categoria.trim()) {
        const cats = cat.categorias.filter((c) => c.libroId === r.libroId && c.tipo === r.tipo);
        d.categoriaId = unoPorNombre(cats, a.categoria, `categoría de ${libro.nombre}`, () => libro.nombre).id;
        cambia.push('categoría');
      }
      if (typeof a.cliente === 'string') {
        const fuentes = cat.fuentes.filter((f) => f.libroId === r.libroId);
        d.fuenteId = a.cliente.trim() ? unoPorNombre(fuentes, a.cliente, `cliente de ${libro.nombre}`, () => libro.nombre).id : null;
        cambia.push('cliente');
      }
      if (typeof a.hasta === 'string') {
        if (a.hasta && !/^\d{4}-(0[1-9]|1[0-2])$/.test(a.hasta)) throw new ErrorValidacion('hasta va como YYYY-MM');
        d.hasta = a.hasta || null;
        if (d.hasta && d.hasta < d.desde) throw new ErrorValidacion('El último mes no puede ser antes del primero');
        cambia.push('último mes');
      }
      if (typeof a.activo === 'boolean') { d.activo = a.activo; cambia.push(a.activo ? 'reactivar' : 'cancelar'); }
      if (typeof a.mover_a === 'string') {
        const hacia = libroDe(cat, a.mover_a);
        if (hacia && r.tipo !== 'gasto') throw new ErrorValidacion('Solo un pago puede ir a otra cuenta, no un cobro');
        if (hacia && hacia.id === r.libroId) throw new ErrorValidacion('mover_a tiene que ser otra cuenta');
        d.haciaLibroId = hacia?.id ?? null;
        if (hacia) d.categoriaId = null;
        cambia.push('cuenta a la que va');
      }
      if (cambia.length === 0) {
        throw new ErrorValidacion('Dime qué cambiar: nuevo_nombre, monto, frecuencia, dia, categoria, cliente, hasta, activo o mover_a');
      }

      await editarRecurrente(env, ctx, r.id, d);
      await avisar(env, ctx, 'pagos');
      const per = periodoDe(hoyPanama());
      const { pagos } = await pagosDe(env, ctx, per);
      const delMes = pagos.filter((p) => p.recurrenteId === r.id);
      const cobro = r.tipo === 'ingreso';
      const ahora = r.formula === 'diezmo' ? `se calcula solo, ${cuando(d)}` : `${usd(d.monto)} ${cuando(d)}`;
      return [
        !d.activo
          ? `Listo: ${d.nombre} (${libro.nombre}) quedó cancelado. Desde este mes ya no se crean sus ${cobro ? 'cobros' : 'pagos'}; lo ya ${cobro ? 'cobrado' : 'pagado'} queda en el historial.`
          : `Listo: ${d.nombre} (${libro.nombre}) ahora es ${ahora}.${r.nombre !== d.nombre ? ` Antes se llamaba ${r.nombre}.` : ''}${d.haciaLibroId !== r.haciaLibroId ? (d.haciaLibroId ? ` Ahora se mueve a ${nombreLibro(d.haciaLibroId)}: al marcarlo listo no cuenta como gasto.` : ' Ya no se mueve a otra cuenta: vuelve a ser un gasto.') : ''}`,
        d.activo && (r.monto !== d.monto || r.frecuencia !== d.frecuencia || r.dia !== d.dia)
          ? `Antes: ${usd(r.monto)} ${cuando(r)}.` : '',
        `Vale desde ${nombreMes(per)}: lo pendiente se rehízo y lo ya ${cobro ? 'cobrado' : 'pagado'} no se tocó.`,
        delMes.length
          ? `${nombreMes(per, false)[0].toUpperCase()}${nombreMes(per, false).slice(1)}: ${delMes.map((p) => `${fechaCorta(p.fecha)} ${usd(p.monto)} ${ESTADO_PAGO[p.estado]?.[cobro ? 1 : 0] ?? p.estado}`).join(' · ')}`
          : d.activo ? `En ${nombreMes(per, false)} no le toca nada más.` : '',
      ].filter(Boolean).join('\n');
    }

    case 'agregar_cliente': {
      const libro = libroDe(cat, a.libro, true);
      const nombreC = typeof a.nombre === 'string' ? a.nombre.trim().slice(0, 60) : '';
      if (!nombreC) throw new ErrorValidacion('Falta el nombre');
      const tipoF = a.tipo === 'producto' || a.tipo === 'negocio' ? a.tipo : 'cliente';
      await nuevaFuente(env, ctx, { libroId: libro.id, nombre: nombreC, tipo: tipoF });
      await avisar(env, ctx, 'base');
      return `Listo: ${tipoF} ${nombreC} agregado en ${libro.nombre}.`;
    }

    case 'cambiar_cliente': {
      const soloLibro = libroDe(cat, a.libro);
      const enL = enLibros(ctx, 1);
      const { results } = await env.DB.prepare(
        `SELECT * FROM fuente WHERE libro_id IN ${enL.sql} ORDER BY archivado, orden`,
      ).bind(...enL.valores).all<Fila>();
      const fuentes = results.map(aFuente)
        .filter((f) => cat.libros.some((l) => l.id === f.libroId) && (!soloLibro || f.libroId === soloLibro.id));
      const f = unoPorNombre(fuentes, a.nombre, 'cliente', (x) => nombreLibro(x.libroId));
      const nuevo = typeof a.nuevo_nombre === 'string' && a.nuevo_nombre.trim() ? a.nuevo_nombre.trim().slice(0, 60) : undefined;
      const archivar = typeof a.archivar === 'boolean' ? a.archivar : undefined;
      if (nuevo === undefined && archivar === undefined) throw new ErrorValidacion('Dime el nuevo_nombre o si lo archivo (archivar)');
      const hecho = await cambiarFuente(env, ctx, f.id, { nombre: nuevo, archivado: archivar });
      await avisar(env, ctx, 'base');
      return [
        hecho.nombre !== hecho.antes
          ? `Listo: ${hecho.antes} ahora se llama ${hecho.nombre} en ${nombreLibro(hecho.libroId)}. Sus movimientos de antes salen con el nombre nuevo.`
          : `Listo: ${hecho.nombre} (${nombreLibro(hecho.libroId)}).`,
        hecho.pagosFijos ? `También cambié el nombre de ${hecho.pagosFijos === 1 ? 'su pago fijo' : `sus ${hecho.pagosFijos} pagos fijos`}.` : '',
        archivar === true ? 'Quedó archivado: ya no sale para escoger, pero su historial queda.' : '',
        archivar === false && f.archivado ? 'Volvió a estar activo.' : '',
      ].filter(Boolean).join('\n');
    }

    case 'buscar_movimientos': {
      const soloLibro = libroDe(cat, a.libro);
      const movs = await buscarMovimientos(env, ctx, {
        periodo: a.mes ? mesDe(a.mes) : null,
        desde: typeof a.desde === 'string' ? a.desde : null,
        hasta: typeof a.hasta === 'string' ? a.hasta : null,
        libroId: soloLibro?.id ?? null,
        tipo: a.tipo === 'gasto' || a.tipo === 'ingreso' ? a.tipo : null,
        texto: typeof a.texto === 'string' ? a.texto : null,
        limite: Math.min(Number(a.limite ?? 50) || 50, 200),
      });
      if (movs.length === 0) return 'No encontré movimientos con esos filtros.';
      const total = movs.reduce((s, m) => s + (m.tipo === 'gasto' ? -m.monto : m.monto), 0);
      return [
        `${movs.length} movimiento(s). Neto: ${usd(total)}`,
        ...movs.map((m) => `- ${m.fecha} · ${m.tipo === 'gasto' ? '−' : '+'}${usd(m.monto)} · ${nombreLibro(m.libroId)} · ${nombreCat(m.categoriaId)}${m.nota ? ` · ${m.nota}` : ''}`),
      ].join('\n');
    }

    case 'deudas': {
      const soloLibro = libroDe(cat, a.libro);
      const deudas = (await listarDeudas(env, ctx)).filter((d) => d.saldo !== 0 && (!soloLibro || d.libroId === soloLibro.id));
      if (deudas.length === 0) return 'No hay deudas abiertas.';
      const linea = (d: typeof deudas[number]) =>
        `- ${d.persona}${d.concepto ? ` (${d.concepto})` : ''} · saldo ${usd(d.saldo)} de ${usd(d.montoInicial)} · ${nombreLibro(d.libroId)}`;
      const debo = deudas.filter((d) => d.direccion === 'debo');
      const meDeben = deudas.filter((d) => d.direccion === 'me_deben');
      return [
        debo.length ? `Lo que debemos (${usd(debo.reduce((s, d) => s + d.saldo, 0))}):\n${debo.map(linea).join('\n')}` : '',
        meDeben.length ? `Lo que nos deben (${usd(meDeben.reduce((s, d) => s + d.saldo, 0))}):\n${meDeben.map(linea).join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
    }

    case 'ajustar_saldo': {
      const saldos = (a.saldos ?? {}) as Record<string, unknown>;
      const porLibro: Record<string, number> = {};
      for (const [nombreL, v] of Object.entries(saldos)) {
        porLibro[libroDe(cat, nombreL, true).id] = aCentavos(v, `saldo de ${nombreL}`);
      }
      const hechos = await ajustarSaldos(env, ctx, porLibro);
      return [
        `Listo: saldo de hoy anotado. Desde ahora "en el banco" parte de ahí.`,
        ...hechos.map((h) => `- ${nombreLibro(h.libroId)}: ${usd(h.saldo)}${h.antes !== null ? ` (la app estimaba ${usd(h.antes)}, diferencia ${h.saldo - h.antes >= 0 ? '+' : ''}${usd(h.saldo - h.antes)})` : ''}`),
      ].join('\n');
    }

    case 'cerrar_mes': {
      const per = mesDe(a.mes);
      const saldos = (a.saldos ?? {}) as Record<string, unknown>;
      const capitales: Record<string, number> = {};
      for (const [nombreL, v] of Object.entries(saldos)) {
        capitales[libroDe(cat, nombreL, true).id] = aCentavos(v, `saldo de ${nombreL}`);
      }
      const r = await cerrarMes(env, ctx, per, capitales);
      await avisar(env, ctx, 'cierre');
      return [
        `Listo: ${nombreMes(per)} cerrado. Se abrió ${nombreMes(r.siguiente)} con sus pagos fijos.`,
        ...r.cierres.map((c) => `- ${nombreLibro(c.libroId)}: ingresos ${usd(c.ingresos)}, gastos ${usd(c.gastos)}, ganancia ${usd(c.ingresos - c.gastos)}, banco ${usd(c.capital)}${c.diezmo ? `, diezmo ${usd(c.diezmo)}` : ''}${c.generosidad ? `, generosidad ${usd(c.generosidad)}` : ''}`),
      ].join('\n');
    }
  }
  throw new ErrorValidacion(`No existe la herramienta ${nombre}`);
}

// --- JSON-RPC ------------------------------------------------------------------------

interface Pedido {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

async function atender(env: Env, ctx: Contexto, p: Pedido): Promise<unknown | null> {
  const id = p.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const mal = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

  // Las notificaciones no llevan id y no se contestan.
  if (p.id === undefined || (typeof p.method === 'string' && p.method.startsWith('notifications/'))) return null;

  switch (p.method) {
    case 'initialize': {
      const pedida = String(p.params?.protocolVersion ?? '');
      return ok({
        protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'gestor-de-gastos', title: 'Gestor de gastos', version: '2.0.0' },
        instructions: `Gestor de gastos de ${ctx.displayName}. Cuentas: Juancito Ads (agencia), Baby Caleb (tienda de pañales), Hogar y las que hayan creado (ver_libros las lista). Pasar plata de una cuenta a otra se hace con mover_plata, no como gasto; si sale de un negocio para los dueños queda como retiro de los dueños. Montos en dólares. Fechas en hora de Panamá; hoy es ${hoyPanama()}. Antes de cerrar un mes, confirma los saldos con la persona.`,
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: HERRAMIENTAS.filter((h) => !h.soloDueno || ctx.rol === 'dueno')
          .map(({ soloDueno: _s, ...h }) => h),
      });
    case 'tools/call': {
      const nombre = String(p.params?.name ?? '');
      const args = (p.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const texto = await ejecutar(env, ctx, nombre, args);
        return ok({ content: [{ type: 'text', text: texto }], isError: false });
      } catch (e) {
        if (e instanceof ErrorValidacion || e instanceof ErrorHttp) {
          return ok({ content: [{ type: 'text', text: e.message }], isError: true });
        }
        console.error('MCP: error en herramienta', nombre, e);
        return ok({ content: [{ type: 'text', text: 'Algo salió mal de nuestro lado. Intenta de nuevo.' }], isError: true });
      }
    }
    default:
      return mal(-32601, `Método no soportado: ${String(p.method)}`);
  }
}

export async function manejarMcp(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const deRuta = url.pathname.startsWith('/mcp/') ? decodeURIComponent(url.pathname.slice(5)) : '';
  const deEncabezado = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const clave = deRuta || deEncabezado;
  const sesion = clave ? await sesionDeClave(env, clave) : null;
  if (!sesion) {
    return respuesta({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Clave inválida. Crea una en la app: Más → Conectar con Claude.' } }, 401);
  }

  if (req.method === 'GET') {
    // No hay mensajes del servidor por iniciativa propia (sin SSE).
    return new Response('Usa POST para hablar con este servidor MCP.', { status: 405, headers: { Allow: 'POST', ...CORS } });
  }
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST', ...CORS } });

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return respuesta({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }, 400);
  }

  const ctx = await contexto(env, sesion);
  if (Array.isArray(cuerpo)) {
    const salidas = (await Promise.all(cuerpo.map((p) => atender(env, ctx, p as Pedido)))).filter((x) => x !== null);
    return salidas.length ? respuesta(salidas) : new Response(null, { status: 202, headers: CORS });
  }
  const salida = await atender(env, ctx, cuerpo as Pedido);
  return salida === null ? new Response(null, { status: 202, headers: CORS }) : respuesta(salida);
}

// --- claves (desde la app) ---------------------------------------------------------------

function claveNueva(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  const base64 = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `gg_${base64}`;
}

export async function listarClaves(env: Env, sesion: Sesion) {
  const { results } = await env.DB.prepare(
    'SELECT prefijo, nombre, creado_en, usado_en FROM clave_mcp WHERE member_id = ?1 ORDER BY creado_en DESC',
  ).bind(sesion.memberId).all<Fila>();
  return results.map((f) => ({
    prefijo: String(f.prefijo), nombre: String(f.nombre), creadoEn: Number(f.creado_en),
    usadoEn: f.usado_en ? Number(f.usado_en) : null,
  }));
}

export async function crearClave(env: Env, sesion: Sesion, nombre: string): Promise<{ clave: string; prefijo: string }> {
  const clave = claveNueva();
  const prefijo = clave.slice(0, 10);
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO clave_mcp (token_hash, prefijo, member_id, nombre, creado_en) VALUES (?1, ?2, ?3, ?4, ?5)',
    ).bind(await sha256Hex(clave), prefijo, sesion.memberId, nombre, Date.now()),
    env.DB.prepare(
      `INSERT INTO bitacora (household_id, member_id, accion, detalle, libro_id, creado_en)
       VALUES (?1, ?2, 'mcp.clave', ?3, NULL, ?4)`,
    ).bind(sesion.householdId, sesion.memberId, `Creó una clave para Claude (${nombre})`, Date.now()),
  ]);
  return { clave, prefijo };
}

export async function borrarClave(env: Env, sesion: Sesion, prefijo: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM clave_mcp WHERE member_id = ?1 AND prefijo = ?2').bind(sesion.memberId, prefijo),
    env.DB.prepare(
      `INSERT INTO bitacora (household_id, member_id, accion, detalle, libro_id, creado_en)
       VALUES (?1, ?2, 'mcp.clave', ?3, NULL, ?4)`,
    ).bind(sesion.householdId, sesion.memberId, `Borró la clave para Claude ${prefijo}…`, Date.now()),
  ]);
}
