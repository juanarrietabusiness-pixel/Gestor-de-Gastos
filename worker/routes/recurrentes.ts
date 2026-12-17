/**
 * Pagos fijos (recurrentes) y sus pagos del mes.
 *
 * Marcar "Listo" crea el movimiento de verdad y deja el pago como pagado.
 * Deshacer borra ese movimiento y lo deja pendiente otra vez.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { Pago, Recurrente } from '../../shared/tipos.ts';
import { METODOS } from '../../shared/tipos.ts';
import { hoyPanama, periodoDe } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, enLibros, exigirLibro, mesCerrado, type Contexto,
} from '../acceso.ts';
import { aRecurrente, type Fila } from '../filas.ts';
import {
  ErrorHttp, booleano, cuerpo, entero, fecha, json, nuevoId, periodo, ref, refOpcional, texto, textoOpcional, unoDe,
} from '../http.ts';
import { SELECT_PAGOS, aPago, asegurarPagos, sentenciasRehacerPagos } from '../pagos.ts';

// --- pagos fijos -------------------------------------------------------------

export async function listarRecurrentes(env: Env, ctx: Contexto): Promise<Recurrente[]> {
  const enL = enLibros(ctx, 1);
  const { results } = await env.DB.prepare(
    `SELECT * FROM recurrente WHERE libro_id IN ${enL.sql} ORDER BY activo DESC, tipo DESC, nombre`,
  ).bind(...enL.valores).all<Fila>();
  return results.map(aRecurrente);
}

export async function listar(_req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  return json({ recurrentes: await listarRecurrentes(env, ctx) });
}

export interface DatosRecurrente {
  libroId: string;
  tipo: 'gasto' | 'ingreso';
  nombre: string;
  monto: number;
  frecuencia: 'mensual' | 'quincenal' | 'anual';
  dia: number;
  mes: number | null;
  categoriaId: string | null;
  fuenteId: string | null;
  desde: string;
  hasta: string | null;
  activo: boolean;
  nota: string | null;
  /** Un pago que no es gasto: va a otra cuenta (el ahorro del mes, por ejemplo). */
  haciaLibroId: string | null;
}

export function leerRecurrente(body: Record<string, unknown>): DatosRecurrente {
  const frecuencia = unoDe(body.frecuencia ?? 'mensual', ['mensual', 'quincenal', 'anual'] as const, 'frecuencia');
  const desde = body.desde ? periodo(body.desde, 'desde') : periodoDe(hoyPanama());
  const hasta = body.hasta ? periodo(body.hasta, 'hasta') : null;
  if (hasta && hasta < desde) throw new ErrorHttp(400, 'El último mes no puede ser antes del primero');
  const libroId = ref(body.libroId, 'libroId');
  const tipo = unoDe(body.tipo ?? 'gasto', ['gasto', 'ingreso'] as const, 'tipo');
  const haciaLibroId = refOpcional(body.haciaLibroId, 'haciaLibroId');
  if (haciaLibroId && tipo !== 'gasto') throw new ErrorHttp(400, 'Solo un pago puede ir a otra cuenta');
  if (haciaLibroId === libroId) throw new ErrorHttp(400, 'Tiene que ir a otra cuenta, no a la misma');
  return {
    libroId,
    tipo,
    nombre: texto(body.nombre, 'nombre', { max: 60, min: 1 }),
    monto: entero(body.monto ?? 0, 'monto', { min: 0, max: 100_000_000_00 }),
    frecuencia,
    dia: entero(body.dia ?? 30, 'dia', { min: 1, max: 31 }),
    mes: frecuencia === 'anual' ? entero(body.mes ?? 1, 'mes', { min: 1, max: 12 }) : null,
    // Lo que va a otra cuenta no es un gasto: no lleva categoría.
    categoriaId: haciaLibroId ? null : refOpcional(body.categoriaId, 'categoriaId'),
    fuenteId: refOpcional(body.fuenteId, 'fuenteId'),
    desde,
    hasta,
    activo: body.activo === undefined ? true : booleano(body.activo),
    nota: textoOpcional(body.nota, 'nota', 200),
    haciaLibroId,
  };
}

export const FRECUENCIA: Record<string, string> = { mensual: 'al mes', quincenal: 'al mes, por quincena', anual: 'al año' };

export async function crearRecurrente(env: Env, ctx: Contexto, d: DatosRecurrente): Promise<string> {
  exigirLibro(ctx, d.libroId);
  if (d.haciaLibroId) exigirLibro(ctx, d.haciaLibroId);
  const id = nuevoId();
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO recurrente (id, household_id, libro_id, tipo, nombre, monto, frecuencia, dia, mes, categoria_id,
                               fuente_id, desde, hasta, activo, formula, nota, creado_por, creado_en, editado_en,
                               hacia_libro_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, NULL, ?15, ?16, ?17, ?17, ?18)`,
    ).bind(id, ctx.householdId, d.libroId, d.tipo, d.nombre, d.monto, d.frecuencia, d.dia, d.mes, d.categoriaId,
           d.fuenteId, d.desde, d.hasta, d.activo ? 1 : 0, d.nota, ctx.memberId, t, d.haciaLibroId),
    ...sentenciasRehacerPagos(env, ctx.householdId, id, d.libroId, periodoDe(hoyPanama())),
    anotar(env, ctx, 'recurrente.crear',
      `Nuevo ${d.tipo === 'gasto' ? 'pago' : 'cobro'} fijo: ${d.nombre}, ${dolares(d.monto)} ${FRECUENCIA[d.frecuencia]}`,
      d.libroId),
  ]);
  return id;
}

export async function crear(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const id = await crearRecurrente(env, ctx, leerRecurrente(await cuerpo(req)));
  await avisar(env, ctx, 'pagos');
  return json({ id });
}

/**
 * Cambia un pago fijo. Vale desde este mes: los pagos pendientes de este mes
 * en adelante se vuelven a crear con los datos nuevos; los ya pagados quedan.
 * Devuelve cómo estaba antes y qué cambió, en palabras.
 */
export async function editarRecurrente(
  env: Env, ctx: Contexto, id: string, d: DatosRecurrente,
): Promise<{ antes: Recurrente; cambios: string[] }> {
  const actual = await env.DB.prepare('SELECT * FROM recurrente WHERE id = ?1 AND household_id = ?2')
    .bind(id, ctx.householdId).first<Fila>();
  if (!actual) throw new ErrorHttp(404, 'Ese pago fijo no existe');
  exigirLibro(ctx, String(actual.libro_id));
  exigirLibro(ctx, d.libroId);
  if (d.haciaLibroId) exigirLibro(ctx, d.haciaLibroId);

  const antes = aRecurrente(actual);
  const cambios: string[] = [];
  if (antes.monto !== d.monto) cambios.push(`monto ${dolares(antes.monto)} → ${dolares(d.monto)}`);
  if (antes.activo !== d.activo) cambios.push(d.activo ? 'reactivado' : 'cancelado');
  if (antes.frecuencia !== d.frecuencia) cambios.push(`ahora ${FRECUENCIA[d.frecuencia]}`);
  if (antes.dia !== d.dia) cambios.push(`día ${d.dia}`);
  if (antes.nombre !== d.nombre) cambios.push(`antes "${antes.nombre}"`);
  if (antes.haciaLibroId !== d.haciaLibroId) cambios.push(d.haciaLibroId ? 'ahora se mueve a otra cuenta' : 'ya no se mueve a otra cuenta');

  const accion = antes.activo && !d.activo ? 'recurrente.cancelar' : 'recurrente.cambiar';
  // Si deja de existir en el libro de antes, también se rehacen allá sus pagos (y diezmos).
  const libros = antes.libroId === d.libroId ? [d.libroId] : [antes.libroId, d.libroId];
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE recurrente SET libro_id = ?1, tipo = ?2, nombre = ?3, monto = ?4, frecuencia = ?5, dia = ?6, mes = ?7,
                             categoria_id = ?8, fuente_id = ?9, desde = ?10, hasta = ?11, activo = ?12, nota = ?13,
                             editado_en = ?14, hacia_libro_id = ?16
        WHERE id = ?15`,
    ).bind(d.libroId, d.tipo, d.nombre, d.monto, d.frecuencia, d.dia, d.mes, d.categoriaId, d.fuenteId, d.desde,
           d.hasta, d.activo ? 1 : 0, d.nota, Date.now(), id, d.haciaLibroId),
    ...libros.flatMap((l) => sentenciasRehacerPagos(env, ctx.householdId, id, l, periodoDe(hoyPanama()))),
    anotar(env, ctx, accion, `${d.nombre}: ${cambios.join(', ') || 'sin cambios de monto'}`, d.libroId),
  ]);
  return { antes, cambios };
}

export async function editar(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  await editarRecurrente(env, ctx, id, leerRecurrente(await cuerpo(req)));
  await avisar(env, ctx, 'pagos');
  return json({ ok: true });
}

// --- pagos del mes -----------------------------------------------------------

/** Pagos de un mes, más los pendientes de meses anteriores (lo atrasado). */
export async function pagosDe(env: Env, ctx: Contexto, per: string): Promise<{ pagos: Pago[]; atrasados: Pago[] }> {
  await asegurarPagos(env, ctx.householdId, per);
  const enL = enLibros(ctx, 3);
  const [delMes, atrasados] = await env.DB.batch([
    env.DB.prepare(
      `${SELECT_PAGOS} WHERE p.household_id = ?1 AND p.periodo = ?2 AND p.libro_id IN ${enL.sql}
        ORDER BY p.fecha, r.tipo DESC, r.nombre`,
    ).bind(ctx.householdId, per, ...enL.valores),
    env.DB.prepare(
      `${SELECT_PAGOS} WHERE p.household_id = ?1 AND p.periodo < ?2 AND p.estado = 'pendiente'
          AND p.libro_id IN ${enL.sql}
        ORDER BY p.fecha LIMIT 100`,
    ).bind(ctx.householdId, per, ...enL.valores),
  ]);
  return {
    pagos: (delMes.results as Fila[]).map(aPago),
    atrasados: (atrasados.results as Fila[]).map(aPago),
  };
}

export async function listarPagos(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const per = periodo(new URL(req.url).searchParams.get('periodo') ?? periodoDe(hoyPanama()), 'periodo');
  return json(await pagosDe(env, ctx, per));
}

async function traerPago(env: Env, ctx: Contexto, id: string): Promise<Pago> {
  const fila = await env.DB.prepare(`${SELECT_PAGOS} WHERE p.id = ?1 AND p.household_id = ?2`)
    .bind(id, ctx.householdId).first<Fila>();
  if (!fila) throw new ErrorHttp(404, 'Ese pago no existe');
  const pago = aPago(fila);
  exigirLibro(ctx, pago.libroId);
  return pago;
}

/**
 * La fecha del movimiento al marcar Listo: hoy si es el mismo mes del pago;
 * si se paga por adelantado o atrasado, la fecha del pago (para que cuente
 * en su mes); y si ese mes ya está cerrado, hoy.
 */
async function fechaDelListo(env: Env, ctx: Contexto, pago: Pago): Promise<string> {
  const hoy = hoyPanama();
  if (periodoDe(hoy) === pago.periodo) return hoy;
  if (await mesCerrado(env, ctx.householdId, pago.periodo)) return hoy;
  return pago.fecha;
}

export async function marcarPagado(
  env: Env, ctx: Contexto, pagoId: string, opciones: { monto?: number; fecha?: string; metodo?: string | null } = {},
): Promise<Pago> {
  const pago = await traerPago(env, ctx, pagoId);
  if (pago.estado === 'pagado') throw new ErrorHttp(409, 'Ese pago ya está marcado como listo');

  const f = opciones.fecha ?? await fechaDelListo(env, ctx, pago);
  if (await mesCerrado(env, ctx.householdId, periodoDe(f))) {
    throw new ErrorHttp(409, 'Ese mes ya está cerrado. Solo el dueño lo puede reabrir.');
  }
  const monto = opciones.monto ?? pago.monto;
  if (monto <= 0) throw new ErrorHttp(400, 'El monto tiene que ser mayor que cero');

  const movId = nuevoId();
  const t = Date.now();
  const etiqueta = pago.quincena ? `${pago.nombre} (quincena del ${pago.quincena === 1 ? '15' : '30'})` : pago.nombre;

  // Si el pago fijo va a otra cuenta, no es un gasto: se mueve la plata.
  if (pago.haciaLibroId) {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO traspaso (id, household_id, desde_libro_id, hacia_libro_id, monto, fecha, nota, pago_id,
                               creado_por, creado_en, editado_en)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
      ).bind(movId, ctx.householdId, pago.libroId, pago.haciaLibroId, monto, f, etiqueta, pago.id, ctx.memberId, t),
      env.DB.prepare(
        `UPDATE pago SET estado = 'pagado', traspaso_id = ?1, monto = ?2, marcado_por = ?3, marcado_en = ?4
          WHERE id = ?5`,
      ).bind(movId, monto, ctx.memberId, t, pago.id),
      anotar(env, ctx, 'pago.listo', `Movió ${etiqueta}: ${dolares(monto)}`, pago.libroId),
    ]);
    return { ...pago, estado: 'pagado', traspasoId: movId, monto };
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO movimiento (id, household_id, libro_id, tipo, monto, fecha, categoria_id, fuente_id, metodo, nota,
                               recibo_id, pago_id, creado_por, creado_en, editado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?12, ?13, ?13)`,
    ).bind(movId, ctx.householdId, pago.libroId, pago.tipo, monto, f, pago.categoriaId, pago.fuenteId,
           opciones.metodo ?? null, etiqueta, pago.id, ctx.memberId, t),
    env.DB.prepare(
      `UPDATE pago SET estado = 'pagado', movimiento_id = ?1, monto = ?2, marcado_por = ?3, marcado_en = ?4
        WHERE id = ?5`,
    ).bind(movId, monto, ctx.memberId, t, pago.id),
    anotar(env, ctx, 'pago.listo',
      `${pago.tipo === 'gasto' ? 'Pagó' : 'Cobró'} ${etiqueta}: ${dolares(monto)}`, pago.libroId),
  ]);
  return { ...pago, estado: 'pagado', movimientoId: movId, monto };
}

export async function listo(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req).catch(() => ({} as Record<string, unknown>));
  const pago = await marcarPagado(env, ctx, id, {
    monto: body.monto === undefined ? undefined : entero(body.monto, 'monto', { min: 1 }),
    fecha: body.fecha ? fecha(body.fecha) : undefined,
    metodo: body.metodo ? unoDe(body.metodo, METODOS, 'metodo') : null,
  });
  await avisar(env, ctx, 'pagos');
  return json({ pago });
}

export async function deshacer(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const pago = await traerPago(env, ctx, id);
  const sentencias: D1PreparedStatement[] = [];
  if (pago.movimientoId) {
    const mov = await env.DB.prepare('SELECT fecha FROM movimiento WHERE id = ?1').bind(pago.movimientoId)
      .first<{ fecha: string }>();
    if (mov && await mesCerrado(env, ctx.householdId, periodoDe(mov.fecha))) {
      throw new ErrorHttp(409, 'Ese pago quedó en un mes cerrado. Solo el dueño lo puede reabrir.');
    }
    sentencias.push(env.DB.prepare('DELETE FROM movimiento WHERE id = ?1').bind(pago.movimientoId));
  }
  if (pago.traspasoId) {
    const tr = await env.DB.prepare('SELECT fecha FROM traspaso WHERE id = ?1').bind(pago.traspasoId)
      .first<{ fecha: string }>();
    if (tr && await mesCerrado(env, ctx.householdId, periodoDe(tr.fecha))) {
      throw new ErrorHttp(409, 'Ese pago quedó en un mes cerrado. Solo el dueño lo puede reabrir.');
    }
    sentencias.push(env.DB.prepare('DELETE FROM traspaso WHERE id = ?1').bind(pago.traspasoId));
  }
  sentencias.push(
    env.DB.prepare(
      `UPDATE pago SET estado = 'pendiente', monto = monto_plan, movimiento_id = NULL, traspaso_id = NULL,
                       marcado_por = NULL, marcado_en = NULL
        WHERE id = ?1`,
    ).bind(id),
    anotar(env, ctx, 'pago.deshacer', `Volvió a dejar pendiente ${pago.nombre}`, pago.libroId),
  );
  await env.DB.batch(sentencias);
  await avisar(env, ctx, 'pagos');
  return json({ ok: true });
}

export async function omitir(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const pago = await traerPago(env, ctx, id);
  if (pago.estado !== 'pendiente') throw new ErrorHttp(409, 'Solo se puede saltar un pago pendiente');
  await env.DB.batch([
    env.DB.prepare(`UPDATE pago SET estado = 'omitido', marcado_por = ?1, marcado_en = ?2 WHERE id = ?3`)
      .bind(ctx.memberId, Date.now(), id),
    anotar(env, ctx, 'pago.omitir', `Saltó ${pago.nombre} este mes`, pago.libroId),
  ]);
  await avisar(env, ctx, 'pagos');
  return json({ ok: true });
}
