/**
 * Movimientos: cada ingreso o gasto, en un libro.
 *
 * La lógica vive en funciones sueltas (crearMovimiento, buscarMovimientos)
 * para que el servidor MCP haga exactamente lo mismo que la app.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import { METODOS, type Movimiento, type Tipo } from '../../shared/tipos.ts';
import { hoyPanama, rangoMes } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, enLibros, exigirAutor, exigirLibro, exigirMesAbierto, type Contexto,
} from '../acceso.ts';
import { aMovimiento, type Fila } from '../filas.ts';
import { buscarTraspasos } from './traspasos.ts';
import {
  ErrorHttp, cuerpo, entero, fecha, json, nuevoId, periodo, ref, refOpcional, textoOpcional, unoDe,
} from '../http.ts';

export interface DatosMovimiento {
  libroId: string;
  tipo: Tipo;
  monto: number;
  fecha: string;
  categoriaId: string | null;
  fuenteId: string | null;
  metodo: string | null;
  nota: string | null;
  reciboId: string | null;
  pagoId?: string | null;
}

export function leerDatos(body: Record<string, unknown>): DatosMovimiento {
  return {
    libroId: ref(body.libroId, 'libroId'),
    tipo: unoDe(body.tipo ?? 'gasto', ['gasto', 'ingreso'] as const, 'tipo'),
    monto: entero(body.monto, 'monto', { min: 1, max: 100_000_000_00 }),
    fecha: body.fecha ? fecha(body.fecha) : hoyPanama(),
    categoriaId: refOpcional(body.categoriaId, 'categoriaId'),
    fuenteId: refOpcional(body.fuenteId, 'fuenteId'),
    metodo: body.metodo ? unoDe(body.metodo, METODOS, 'metodo') : null,
    nota: textoOpcional(body.nota, 'nota', 300),
    reciboId: refOpcional(body.reciboId, 'reciboId'),
  };
}

/** Comprueba que la categoría y el cliente/producto sean de ese libro. */
async function validarReferencias(env: Env, d: DatosMovimiento): Promise<void> {
  const [cat, fuente] = await env.DB.batch([
    env.DB.prepare('SELECT libro_id, tipo FROM categoria WHERE id = ?1').bind(d.categoriaId ?? ''),
    env.DB.prepare('SELECT libro_id FROM fuente WHERE id = ?1').bind(d.fuenteId ?? ''),
  ]);
  const c = (cat.results as Fila[])[0];
  if (d.categoriaId && (!c || c.libro_id !== d.libroId)) throw new ErrorHttp(400, 'Esa categoría no es de esa cuenta');
  if (d.categoriaId && c && c.tipo !== d.tipo) {
    throw new ErrorHttp(400, d.tipo === 'gasto' ? 'Esa categoría es de ingresos' : 'Esa categoría es de gastos');
  }
  const f = (fuente.results as Fila[])[0];
  if (d.fuenteId && (!f || f.libro_id !== d.libroId)) throw new ErrorHttp(400, 'Ese cliente o producto no es de esa cuenta');
}

export async function crearMovimiento(env: Env, ctx: Contexto, d: DatosMovimiento): Promise<Movimiento> {
  exigirLibro(ctx, d.libroId);
  await exigirMesAbierto(env, ctx.householdId, d.fecha);
  await validarReferencias(env, d);

  const id = nuevoId();
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO movimiento (id, household_id, libro_id, tipo, monto, fecha, categoria_id, fuente_id, metodo, nota,
                               recibo_id, pago_id, creado_por, creado_en, editado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)`,
    ).bind(id, ctx.householdId, d.libroId, d.tipo, d.monto, d.fecha, d.categoriaId, d.fuenteId, d.metodo, d.nota,
           d.reciboId, d.pagoId ?? null, ctx.memberId, t),
    anotar(env, ctx, 'movimiento.crear',
      `Registró ${d.tipo === 'gasto' ? 'un gasto' : 'un ingreso'} de ${dolares(d.monto)}${d.nota ? ` (${d.nota})` : ''}`,
      d.libroId),
  ]);
  const fila = await env.DB.prepare('SELECT * FROM movimiento WHERE id = ?1').bind(id).first<Fila>();
  return aMovimiento(fila!);
}

export interface Filtro {
  periodo?: string | null;
  desde?: string | null;
  hasta?: string | null;
  libroId?: string | null;
  tipo?: Tipo | null;
  texto?: string | null;
  categoriaId?: string | null;
  limite?: number;
}

/** Movimientos de los libros que la persona ve, con filtros opcionales. */
export async function buscarMovimientos(env: Env, ctx: Contexto, f: Filtro): Promise<Movimiento[]> {
  const enL = enLibros(ctx, 1);
  const cond: string[] = [`m.libro_id IN ${enL.sql}`];
  const valores: unknown[] = [...enL.valores];
  const p = (v: unknown) => { valores.push(v); return `?${valores.length}`; };

  if (f.periodo) {
    const r = rangoMes(f.periodo);
    cond.push(`m.fecha >= ${p(r.desde)} AND m.fecha < ${p(r.hasta)}`);
  }
  if (f.desde) cond.push(`m.fecha >= ${p(f.desde)}`);
  if (f.hasta) cond.push(`m.fecha <= ${p(f.hasta)}`);
  if (f.libroId) cond.push(`m.libro_id = ${p(f.libroId)}`);
  if (f.tipo) cond.push(`m.tipo = ${p(f.tipo)}`);
  if (f.categoriaId) cond.push(`m.categoria_id = ${p(f.categoriaId)}`);
  if (f.texto) {
    const q = `%${f.texto.toLowerCase().slice(0, 40)}%`;
    const a = p(q);
    cond.push(`(LOWER(COALESCE(m.nota, '')) LIKE ${a} OR LOWER(COALESCE(c.nombre, '')) LIKE ${a}
                OR LOWER(COALESCE(fu.nombre, '')) LIKE ${a})`);
  }
  const limite = Math.min(Math.max(f.limite ?? 500, 1), 2000);

  const { results } = await env.DB.prepare(
    `SELECT m.* FROM movimiento m
       LEFT JOIN categoria c ON c.id = m.categoria_id
       LEFT JOIN fuente fu ON fu.id = m.fuente_id
      WHERE ${cond.join(' AND ')}
      ORDER BY m.fecha DESC, m.creado_en DESC
      LIMIT ${limite}`,
  ).bind(...valores).all<Fila>();
  return results.map(aMovimiento);
}

// --- rutas -------------------------------------------------------------------

export async function listar(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const q = new URL(req.url).searchParams;
  const texto = q.get('q')?.trim() || null;
  const movimientos = await buscarMovimientos(env, ctx, {
    periodo: q.get('periodo') ? periodo(q.get('periodo'), 'periodo') : null,
    libroId: q.get('libro') || null,
    tipo: q.get('tipo') === 'gasto' || q.get('tipo') === 'ingreso' ? (q.get('tipo') as Tipo) : null,
    texto,
    categoriaId: q.get('categoria') || null,
    limite: Number(q.get('limite') ?? 500),
  });
  // Lo movido entre cuentas va aparte: no es gasto ni ingreso ni tiene categoría.
  const conTraspasos = !q.get('tipo') && !q.get('categoria');
  const traspasos = conTraspasos ? await buscarTraspasos(env, ctx, {
    periodo: q.get('periodo') ? periodo(q.get('periodo'), 'periodo') : null,
    libroId: q.get('libro') || null,
    texto,
    limite: Number(q.get('limite') ?? 500),
  }) : [];
  return json({ movimientos, traspasos });
}

export async function crear(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const mov = await crearMovimiento(env, ctx, leerDatos(await cuerpo(req)));
  await avisar(env, ctx, 'movimientos');
  return json({ movimiento: mov });
}

async function traerPropio(env: Env, ctx: Contexto, id: string): Promise<Fila> {
  const fila = await env.DB.prepare('SELECT * FROM movimiento WHERE id = ?1 AND household_id = ?2')
    .bind(id, ctx.householdId).first<Fila>();
  if (!fila) throw new ErrorHttp(404, 'Ese movimiento no existe');
  exigirLibro(ctx, String(fila.libro_id));
  exigirAutor(ctx, fila.creado_por ? String(fila.creado_por) : null);
  await exigirMesAbierto(env, ctx.householdId, String(fila.fecha));
  return fila;
}

export async function editar(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const actual = await traerPropio(env, ctx, id);
  const d = leerDatos(await cuerpo(req));
  exigirLibro(ctx, d.libroId);
  await exigirMesAbierto(env, ctx.householdId, d.fecha);
  await validarReferencias(env, d);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE movimiento SET libro_id = ?1, tipo = ?2, monto = ?3, fecha = ?4, categoria_id = ?5, fuente_id = ?6,
                             metodo = ?7, nota = ?8, recibo_id = ?9, editado_en = ?10
        WHERE id = ?11`,
    ).bind(d.libroId, d.tipo, d.monto, d.fecha, d.categoriaId, d.fuenteId, d.metodo, d.nota, d.reciboId, Date.now(), id),
    // Si venía de un pago fijo, el pago sigue la plata de verdad.
    env.DB.prepare('UPDATE pago SET monto = ?1 WHERE movimiento_id = ?2').bind(d.monto, id),
    anotar(env, ctx, 'movimiento.cambiar',
      `Cambió un ${d.tipo} de ${dolares(Number(actual.monto))} a ${dolares(d.monto)}${d.nota ? ` (${d.nota})` : ''}`,
      d.libroId),
  ]);
  await avisar(env, ctx, 'movimientos');
  const fila = await env.DB.prepare('SELECT * FROM movimiento WHERE id = ?1').bind(id).first<Fila>();
  return json({ movimiento: aMovimiento(fila!) });
}

export async function borrar(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const actual = await traerPropio(env, ctx, id);
  await env.DB.batch([
    // Si era el pago de un pago fijo, vuelve a quedar pendiente.
    env.DB.prepare(
      `UPDATE pago SET estado = 'pendiente', monto = monto_plan, movimiento_id = NULL, marcado_por = NULL, marcado_en = NULL
        WHERE movimiento_id = ?1`,
    ).bind(id),
    env.DB.prepare('DELETE FROM movimiento WHERE id = ?1').bind(id),
    anotar(env, ctx, 'movimiento.borrar',
      `Borró un ${String(actual.tipo)} de ${dolares(Number(actual.monto))}${actual.nota ? ` (${String(actual.nota)})` : ''}`,
      String(actual.libro_id)),
  ]);
  await avisar(env, ctx, 'movimientos');
  return json({ ok: true });
}

// --- recibos -------------------------------------------------------------------

const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_RECIBO = 1_500_000;

export async function subirRecibo(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const tipo = (req.headers.get('Content-Type') ?? '').split(';')[0].trim();
  if (!TIPOS_IMAGEN.includes(tipo)) throw new ErrorHttp(400, 'La foto debe ser JPG, PNG o WebP');
  const datos = await req.arrayBuffer();
  if (datos.byteLength === 0) throw new ErrorHttp(400, 'La foto llegó vacía');
  if (datos.byteLength > MAX_RECIBO) throw new ErrorHttp(413, 'La foto es muy pesada (máximo 1.5 MB)');
  const id = nuevoId();
  await env.DB.prepare(
    `INSERT INTO recibo (id, household_id, tipo_mime, datos, tamano, creado_por, creado_en)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  ).bind(id, sesion.householdId, tipo, datos, datos.byteLength, sesion.memberId, Date.now()).run();
  return json({ id });
}

export async function verRecibo(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const fila = await env.DB.prepare('SELECT tipo_mime, datos FROM recibo WHERE id = ?1 AND household_id = ?2')
    .bind(id, sesion.householdId).first<{ tipo_mime: string; datos: ArrayBuffer | number[] }>();
  if (!fila) throw new ErrorHttp(404, 'No existe');
  const bytes = fila.datos instanceof ArrayBuffer ? new Uint8Array(fila.datos) : new Uint8Array(fila.datos);
  return new Response(bytes, {
    headers: { 'Content-Type': fila.tipo_mime, 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}
