/**
 * Mover plata entre cuentas (traspasos).
 *
 * Un traspaso baja el saldo de una cuenta y sube el de otra. No es gasto ni
 * ingreso: no cambia la ganancia de nadie, ni los totales del mes, ni la renta.
 *
 * Quien lo hace tiene que ver las dos cuentas. Un miembro solo cambia o borra
 * los que hizo él. Si salió de un pago fijo, borrarlo deja el pago pendiente.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { Traspaso } from '../../shared/tipos.ts';
import { hoyPanama, rangoMes } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, enLibros, exigirAutor, exigirLibro, exigirMesAbierto, type Contexto,
} from '../acceso.ts';
import { claseTraspaso, FRASE_CLASE } from '../../shared/cuentas.ts';
import { SELECT_TRASPASO, aLibro, aTraspaso, type Fila } from '../filas.ts';
import { ErrorHttp, cuerpo, entero, fecha, json, nuevoId, periodo, ref, textoOpcional } from '../http.ts';

export interface DatosTraspaso {
  desdeLibroId: string;
  haciaLibroId: string;
  monto: number;
  fecha: string;
  nota: string | null;
}

export function leerTraspaso(body: Record<string, unknown>): DatosTraspaso {
  const d = {
    desdeLibroId: ref(body.desdeLibroId, 'desdeLibroId'),
    haciaLibroId: ref(body.haciaLibroId, 'haciaLibroId'),
    monto: entero(body.monto, 'monto', { min: 1, max: 100_000_000_00 }),
    fecha: body.fecha ? fecha(body.fecha) : hoyPanama(),
    nota: textoOpcional(body.nota, 'nota', 300),
  };
  if (d.desdeLibroId === d.haciaLibroId) throw new ErrorHttp(400, 'Elige dos cuentas distintas');
  return d;
}

type Cuentas = Map<string, ReturnType<typeof aLibro>>;

async function cuentas(env: Env, ids: string[]): Promise<Cuentas> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM libro WHERE id IN (${ids.map((_, i) => `?${i + 1}`).join(', ')})`,
  ).bind(...ids).all<Fila>();
  return new Map(results.map((r) => [String(r.id), aLibro(r)]));
}

/** «$700.00 de Baby Caleb a Ahorro (nota) · retiro de los dueños» */
function detalle(c: Cuentas, d: DatosTraspaso): string {
  const desde = c.get(d.desdeLibroId);
  const hacia = c.get(d.haciaLibroId);
  const clase = desde && hacia ? claseTraspaso(desde, hacia) : 'transferencia';
  return `${dolares(d.monto)} de ${desde?.nombre ?? 'otra cuenta'} a ${hacia?.nombre ?? 'otra cuenta'}`
    + `${d.nota ? ` (${d.nota})` : ''}${clase === 'transferencia' ? '' : ` · ${FRASE_CLASE[clase]}`}`;
}

export async function crearTraspaso(env: Env, ctx: Contexto, d: DatosTraspaso): Promise<Traspaso> {
  exigirLibro(ctx, d.desdeLibroId);
  exigirLibro(ctx, d.haciaLibroId);
  await exigirMesAbierto(env, ctx.householdId, d.fecha);
  const n = await cuentas(env, [d.desdeLibroId, d.haciaLibroId]);
  const id = nuevoId();
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO traspaso (id, household_id, desde_libro_id, hacia_libro_id, monto, fecha, nota, pago_id,
                             creado_por, creado_en, editado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9, ?9)`,
    ).bind(id, ctx.householdId, d.desdeLibroId, d.haciaLibroId, d.monto, d.fecha, d.nota, ctx.memberId, t),
    anotar(env, ctx, 'traspaso.crear', `Movió ${detalle(n, d)}`, d.desdeLibroId),
  ]);
  const fila = await env.DB.prepare(`${SELECT_TRASPASO} WHERE t.id = ?1`).bind(id).first<Fila>();
  return aTraspaso(fila!);
}

export interface FiltroTraspasos {
  periodo?: string | null;
  libroId?: string | null;
  texto?: string | null;
  limite?: number;
}

/** Traspasos donde la persona ve al menos una de las dos cuentas. */
export async function buscarTraspasos(env: Env, ctx: Contexto, f: FiltroTraspasos): Promise<Traspaso[]> {
  const enL = enLibros(ctx, 1);
  const valores: unknown[] = [...enL.valores];
  const p = (v: unknown) => { valores.push(v); return `?${valores.length}`; };
  const cond = [`(t.desde_libro_id IN ${enL.sql} OR t.hacia_libro_id IN ${enL.sql})`];
  if (f.periodo) {
    const r = rangoMes(f.periodo);
    cond.push(`t.fecha >= ${p(r.desde)} AND t.fecha < ${p(r.hasta)}`);
  }
  if (f.libroId) {
    const l = p(f.libroId);
    cond.push(`(t.desde_libro_id = ${l} OR t.hacia_libro_id = ${l})`);
  }
  if (f.texto) {
    const q = p(`%${f.texto.toLowerCase().slice(0, 40)}%`);
    cond.push(`(LOWER(COALESCE(t.nota, '')) LIKE ${q} OR LOWER(d.nombre) LIKE ${q} OR LOWER(h.nombre) LIKE ${q}
                OR 'mover plata traspaso' LIKE ${q})`);
  }
  const limite = Math.min(Math.max(f.limite ?? 500, 1), 2000);
  const { results } = await env.DB.prepare(
    `${SELECT_TRASPASO}
      WHERE ${cond.join(' AND ')}
      ORDER BY t.fecha DESC, t.creado_en DESC
      LIMIT ${limite}`,
  ).bind(...valores).all<Fila>();
  return results.map(aTraspaso);
}

async function traerPropio(env: Env, ctx: Contexto, id: string): Promise<Traspaso> {
  const fila = await env.DB.prepare(`${SELECT_TRASPASO} WHERE t.id = ?1 AND t.household_id = ?2`)
    .bind(id, ctx.householdId).first<Fila>();
  if (!fila) throw new ErrorHttp(404, 'Esa plata movida ya no existe');
  const t = aTraspaso(fila);
  exigirLibro(ctx, t.desdeLibroId);
  exigirLibro(ctx, t.haciaLibroId);
  exigirAutor(ctx, t.creadoPor);
  await exigirMesAbierto(env, ctx.householdId, t.fecha);
  return t;
}

export async function editarTraspaso(env: Env, ctx: Contexto, id: string, d: DatosTraspaso): Promise<Traspaso> {
  const antes = await traerPropio(env, ctx, id);
  exigirLibro(ctx, d.desdeLibroId);
  exigirLibro(ctx, d.haciaLibroId);
  await exigirMesAbierto(env, ctx.householdId, d.fecha);
  const n = await cuentas(env, [d.desdeLibroId, d.haciaLibroId]);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE traspaso SET desde_libro_id = ?1, hacia_libro_id = ?2, monto = ?3, fecha = ?4, nota = ?5, editado_en = ?6
        WHERE id = ?7`,
    ).bind(d.desdeLibroId, d.haciaLibroId, d.monto, d.fecha, d.nota, Date.now(), id),
    // Si salió de un pago fijo, el pago sigue la plata de verdad.
    env.DB.prepare('UPDATE pago SET monto = ?1 WHERE traspaso_id = ?2').bind(d.monto, id),
    anotar(env, ctx, 'traspaso.cambiar', `Cambió lo movido de ${dolares(antes.monto)}: ahora ${detalle(n, d)}`,
      d.desdeLibroId),
  ]);
  const fila = await env.DB.prepare(`${SELECT_TRASPASO} WHERE t.id = ?1`).bind(id).first<Fila>();
  return aTraspaso(fila!);
}

export async function borrarTraspaso(env: Env, ctx: Contexto, id: string): Promise<void> {
  const t = await traerPropio(env, ctx, id);
  const n = await cuentas(env, [t.desdeLibroId, t.haciaLibroId]);
  await env.DB.batch([
    // Si era el pago de un pago fijo, vuelve a quedar pendiente.
    env.DB.prepare(
      `UPDATE pago SET estado = 'pendiente', monto = monto_plan, traspaso_id = NULL, marcado_por = NULL,
                       marcado_en = NULL
        WHERE traspaso_id = ?1`,
    ).bind(id),
    env.DB.prepare('DELETE FROM traspaso WHERE id = ?1').bind(id),
    anotar(env, ctx, 'traspaso.borrar', `Borró lo movido: ${detalle(n, t)}`, t.desdeLibroId),
  ]);
}

// --- rutas -------------------------------------------------------------------

export async function listar(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const q = new URL(req.url).searchParams;
  const traspasos = await buscarTraspasos(env, ctx, {
    periodo: q.get('periodo') ? periodo(q.get('periodo'), 'periodo') : null,
    libroId: q.get('libro') || null,
    texto: q.get('q')?.trim() || null,
    limite: Number(q.get('limite') ?? 500),
  });
  return json({ traspasos });
}

export async function crear(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const traspaso = await crearTraspaso(env, ctx, leerTraspaso(await cuerpo(req)));
  await avisar(env, ctx, 'movimientos');
  return json({ traspaso });
}

export async function editar(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const traspaso = await editarTraspaso(env, ctx, id, leerTraspaso(await cuerpo(req)));
  await avisar(env, ctx, 'movimientos');
  return json({ traspaso });
}

export async function borrar(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  await borrarTraspaso(env, ctx, id);
  await avisar(env, ctx, 'movimientos');
  return json({ ok: true });
}
