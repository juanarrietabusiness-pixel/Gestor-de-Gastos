/**
 * Deudas: lo que debo y lo que me deben, por libro, con sus abonos.
 * El saldo no se guarda: es el monto inicial menos lo abonado.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { Deuda } from '../../shared/tipos.ts';
import { hoyPanama } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, enLibros, exigirAutor, exigirLibro, type Contexto,
} from '../acceso.ts';
import type { Fila } from '../filas.ts';
import { ErrorHttp, cuerpo, entero, fecha, json, nuevoId, ref, texto, textoOpcional, unoDe } from '../http.ts';

export async function listarDeudas(env: Env, ctx: Contexto): Promise<Deuda[]> {
  const enL = enLibros(ctx, 1);
  const [deudas, abonos] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM deuda WHERE libro_id IN ${enL.sql} ORDER BY fecha DESC`).bind(...enL.valores),
    env.DB.prepare(
      `SELECT a.* FROM abono a JOIN deuda d ON d.id = a.deuda_id WHERE d.libro_id IN ${enL.sql} ORDER BY a.fecha`,
    ).bind(...enL.valores),
  ]);
  const porDeuda = new Map<string, Deuda['abonos']>();
  for (const a of abonos.results as Fila[]) {
    const lista = porDeuda.get(String(a.deuda_id)) ?? [];
    lista.push({ id: String(a.id), monto: Number(a.monto), fecha: String(a.fecha), nota: a.nota ? String(a.nota) : null });
    porDeuda.set(String(a.deuda_id), lista);
  }
  return (deudas.results as Fila[]).map((d) => {
    const lista = porDeuda.get(String(d.id)) ?? [];
    const inicial = Number(d.monto_inicial);
    return {
      id: String(d.id),
      libroId: String(d.libro_id),
      direccion: String(d.direccion) === 'me_deben' ? 'me_deben' : 'debo',
      persona: String(d.persona),
      concepto: d.concepto ? String(d.concepto) : null,
      montoInicial: inicial,
      fecha: String(d.fecha),
      abonos: lista,
      saldo: inicial - lista.reduce((s, a) => s + a.monto, 0),
    };
  });
}

export async function listar(_req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  return json({ deudas: await listarDeudas(env, ctx) });
}

export async function crear(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  const libroId = ref(body.libroId, 'libroId');
  exigirLibro(ctx, libroId);
  const direccion = unoDe(body.direccion, ['debo', 'me_deben'] as const, 'direccion');
  const persona = texto(body.persona, 'persona', { max: 60, min: 1 });
  const monto = entero(body.monto, 'monto', { min: 1 });
  const id = nuevoId();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO deuda (id, household_id, libro_id, direccion, persona, concepto, monto_inicial, fecha, creado_por, creado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    ).bind(id, ctx.householdId, libroId, direccion, persona, textoOpcional(body.concepto, 'concepto', 120), monto,
           body.fecha ? fecha(body.fecha) : hoyPanama(), ctx.memberId, Date.now()),
    anotar(env, ctx, 'deuda.crear',
      direccion === 'debo' ? `Anotó que debe ${dolares(monto)} a ${persona}` : `Anotó que ${persona} le debe ${dolares(monto)}`,
      libroId),
  ]);
  await avisar(env, ctx, 'deudas');
  return json({ id });
}

async function traerDeuda(env: Env, ctx: Contexto, id: string): Promise<Fila> {
  const d = await env.DB.prepare('SELECT * FROM deuda WHERE id = ?1 AND household_id = ?2')
    .bind(id, ctx.householdId).first<Fila>();
  if (!d) throw new ErrorHttp(404, 'Esa deuda no existe');
  exigirLibro(ctx, String(d.libro_id));
  return d;
}

export async function abonar(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const d = await traerDeuda(env, ctx, id);
  const body = await cuerpo(req);
  const monto = entero(body.monto, 'monto', { min: 1 });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO abono (id, deuda_id, monto, fecha, nota, creado_por, creado_en) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    ).bind(nuevoId(), id, monto, body.fecha ? fecha(body.fecha) : hoyPanama(),
           textoOpcional(body.nota, 'nota', 120), ctx.memberId, Date.now()),
    anotar(env, ctx, 'deuda.abono', `Abono de ${dolares(monto)} a la deuda con ${String(d.persona)}`, String(d.libro_id)),
  ]);
  await avisar(env, ctx, 'deudas');
  return json({ ok: true });
}

export async function borrar(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const d = await traerDeuda(env, ctx, id);
  exigirAutor(ctx, d.creado_por ? String(d.creado_por) : null);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM deuda WHERE id = ?1').bind(id),
    anotar(env, ctx, 'deuda.borrar', `Borró la deuda con ${String(d.persona)}`, String(d.libro_id)),
  ]);
  await avisar(env, ctx, 'deudas');
  return json({ ok: true });
}

export async function borrarAbono(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const a = await env.DB.prepare(
    `SELECT a.*, d.libro_id, d.persona FROM abono a JOIN deuda d ON d.id = a.deuda_id
      WHERE a.id = ?1 AND d.household_id = ?2`,
  ).bind(id, ctx.householdId).first<Fila>();
  if (!a) throw new ErrorHttp(404, 'Ese abono no existe');
  exigirLibro(ctx, String(a.libro_id));
  exigirAutor(ctx, a.creado_por ? String(a.creado_por) : null);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM abono WHERE id = ?1').bind(id),
    anotar(env, ctx, 'deuda.abono.borrar', `Borró un abono de ${dolares(Number(a.monto))} (${String(a.persona)})`,
      String(a.libro_id)),
  ]);
  await avisar(env, ctx, 'deudas');
  return json({ ok: true });
}
