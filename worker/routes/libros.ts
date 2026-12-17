/**
 * Libros, categorías, clientes/productos, personas y permisos.
 *
 * GET /api/base es lo primero que pide la app: quién soy, con qué libros
 * trabajo y sus categorías. Si el hogar todavía no tiene libros, carga la
 * plantilla del Excel.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { Base, Persona } from '../../shared/tipos.ts';
import { GRUPO_INGRESO, GRUPOS_GASTO, TIPOS_LIBRO } from '../../shared/tipos.ts';
import { anotar, avisar, contexto, enLibros, exigirDueno, exigirLibro, type Contexto } from '../acceso.ts';
import { aCategoria, aFuente, aLibro, type Fila } from '../filas.ts';
import {
  ErrorHttp, booleano, color, cuerpo, entero, json, nuevoId, ref, refOpcional, texto, unoDe,
} from '../http.ts';
import { asegurarPlantilla } from '../plantilla.ts';

export async function base(_req: Request, env: Env, sesion: Sesion): Promise<Response> {
  await asegurarPlantilla(env, sesion.householdId);
  const ctx = await contexto(env, sesion);
  const enL = enLibros(ctx, 1);

  const [hogar, miembros, permisos, libros, categorias, fuentes] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, currency FROM household WHERE id = ?1').bind(sesion.householdId),
    env.DB.prepare(
      'SELECT id, display_name, email, color, rol FROM member WHERE household_id = ?1 ORDER BY created_at',
    ).bind(sesion.householdId),
    env.DB.prepare(
      `SELECT p.member_id, p.libro_id FROM permiso p JOIN member m ON m.id = p.member_id
        WHERE m.household_id = ?1`,
    ).bind(sesion.householdId),
    env.DB.prepare(`SELECT * FROM libro WHERE id IN ${enL.sql} ORDER BY orden, creado_en`).bind(...enL.valores),
    env.DB.prepare(`SELECT * FROM categoria WHERE libro_id IN ${enL.sql} ORDER BY orden, nombre`).bind(...enL.valores),
    env.DB.prepare(`SELECT * FROM fuente WHERE libro_id IN ${enL.sql} ORDER BY orden, nombre`).bind(...enL.valores),
  ]);

  const todosLosLibros = (libros.results as Fila[]).map(aLibro);
  const permisoDe = new Map<string, string[]>();
  for (const p of permisos.results as Fila[]) {
    const lista = permisoDe.get(String(p.member_id)) ?? [];
    lista.push(String(p.libro_id));
    permisoDe.set(String(p.member_id), lista);
  }

  const personas: Persona[] = (miembros.results as Fila[]).map((m) => {
    const rol = m.rol === 'dueno' ? 'dueno' : 'miembro';
    return {
      id: String(m.id),
      nombre: String(m.display_name),
      // El email de la otra persona solo lo ve el dueño.
      email: ctx.rol === 'dueno' || m.id === ctx.memberId ? String(m.email) : '',
      color: String(m.color),
      rol,
      libros: rol === 'dueno' ? ctx.rol === 'dueno' ? ctx.libros : [] : permisoDe.get(String(m.id)) ?? [],
    };
  });

  const h = (hogar.results as Fila[])[0] ?? {};
  const salida: Base = {
    yo: personas.find((p) => p.id === ctx.memberId) ?? {
      id: ctx.memberId, nombre: ctx.displayName, email: ctx.email, color: ctx.color, rol: ctx.rol, libros: ctx.libros,
    },
    hogar: { id: String(h.id ?? ''), nombre: String(h.name ?? ''), moneda: String(h.currency ?? 'USD') },
    personas,
    libros: todosLosLibros,
    categorias: (categorias.results as Fila[]).map(aCategoria),
    fuentes: (fuentes.results as Fila[]).map(aFuente),
  };
  return json(salida);
}

// --- libros (solo el dueño) ----------------------------------------------

const CATEGORIAS_INICIALES: Record<(typeof TIPOS_LIBRO)[number], [string, 'ingreso' | 'gasto', string, string][]> = {
  negocio: [['Ingresos', 'ingreso', 'Ingresos', 'coins'], ['Varios', 'gasto', 'Gastos variables', 'circle-ellipsis']],
  hogar: [['Ingresos', 'ingreso', 'Ingresos', 'coins'], ['Varios', 'gasto', 'Gastos variables', 'circle-ellipsis']],
  ahorro: [
    ['Depósitos', 'ingreso', 'Ingresos', 'piggy-bank'],
    ['Intereses', 'ingreso', 'Ingresos', 'percent'],
    ['Retiros', 'gasto', 'Gastos variables', 'arrow-up-right'],
  ],
};

function datosLibro(body: Record<string, unknown>) {
  return {
    nombre: texto(body.nombre, 'nombre', { max: 40, min: 1 }),
    tipo: unoDe(body.tipo ?? 'negocio', TIPOS_LIBRO, 'tipo'),
    color: color(body.color, '#10b981'),
    icono: texto(body.icono ?? 'briefcase', 'icono', { max: 40, min: 1 }),
    diezmoBase: body.diezmoBase === null || body.diezmoBase === undefined || body.diezmoBase === ''
      ? null : unoDe(body.diezmoBase, ['ingresos', 'capital'] as const, 'diezmoBase'),
    diezmoBp: entero(body.diezmoBp ?? 1200, 'diezmoBp', { min: 0, max: 10_000 }),
    generosidadBp: entero(body.generosidadBp ?? 0, 'generosidadBp', { min: 0, max: 10_000 }),
    deLibroId: refOpcional(body.deLibroId, 'deLibroId'),
  };
}

/**
 * Un ahorro puede ser de un negocio (su reserva) o de los dueños (null). Solo
 * un ahorro, y solo de un negocio de la misma casa. Devuelve el nombre del
 * negocio para la bitácora.
 */
async function duenoDelAhorro(
  env: Env, ctx: Contexto, d: ReturnType<typeof datosLibro>, propioId?: string,
): Promise<string | null> {
  if (d.tipo !== 'ahorro') { d.deLibroId = null; return null; }
  if (!d.deLibroId) return null;
  if (d.deLibroId === propioId) throw new ErrorHttp(400, 'Un ahorro no puede ser de sí mismo');
  const negocio = await env.DB.prepare('SELECT nombre, tipo FROM libro WHERE id = ?1 AND household_id = ?2')
    .bind(d.deLibroId, ctx.householdId).first<{ nombre: string; tipo: string }>();
  if (!negocio || negocio.tipo !== 'negocio') throw new ErrorHttp(400, 'Un ahorro solo puede ser de un negocio');
  return negocio.nombre;
}

const queAhorro = (negocio: string | null) => (negocio ? `ahorro de ${negocio}` : 'ahorro de los dueños');
const deQuien = (negocio: string | null, tipo: string) => (tipo === 'ahorro' ? ` (${queAhorro(negocio)})` : '');

export async function crearLibro(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Crear cuentas');
  const d = datosLibro(await cuerpo(req));
  // Dos cuentas con el mismo nombre confunden; las archivadas también cuentan.
  const { results: otros } = await env.DB.prepare('SELECT nombre FROM libro WHERE household_id = ?1')
    .bind(ctx.householdId).all<{ nombre: string }>();
  if (otros.some((l) => comparable(l.nombre) === comparable(d.nombre))) {
    throw new ErrorHttp(409, `Ya hay una cuenta que se llama ${d.nombre}`);
  }
  const negocio = await duenoDelAhorro(env, ctx, d);
  const id = nuevoId();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO libro (id, household_id, nombre, tipo, color, icono, diezmo_base, diezmo_bp, generosidad_bp,
                          orden, archivado, creado_en, de_libro_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
               (SELECT COALESCE(MAX(orden), -1) + 1 FROM libro WHERE household_id = ?2), 0, ?10, ?11)`,
    ).bind(id, ctx.householdId, d.nombre, d.tipo, d.color, d.icono, d.diezmoBase, d.diezmoBp, d.generosidadBp, Date.now(),
      d.deLibroId),
    // Cada libro nace con categorías para poder registrar ya.
    ...CATEGORIAS_INICIALES[d.tipo].map(([nombre, tipo, grupo, icono], orden) => env.DB.prepare(
      `INSERT INTO categoria (id, libro_id, nombre, tipo, grupo, deducible, icono, orden, archivado, creado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, 0, ?8)`,
    ).bind(nuevoId(), id, nombre, tipo, grupo, icono, orden, Date.now())),
    // Las cuentas nuevas las ven los dos: la pareja la ve y registra en ella como el dueño.
    env.DB.prepare(
      `INSERT OR IGNORE INTO permiso (member_id, libro_id)
       SELECT id, ?2 FROM member WHERE household_id = ?1 AND rol = 'miembro'`,
    ).bind(ctx.householdId, id),
    anotar(env, ctx, 'libro.crear', `Creó la cuenta ${d.nombre}${deQuien(negocio, d.tipo)}`, id),
  ]);
  await avisar(env, ctx, 'base');
  return json({ id });
}

export async function editarLibro(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Cambiar cuentas');
  exigirLibro(ctx, id);
  const body = await cuerpo(req);
  const d = datosLibro(body);
  const archivado = booleano(body.archivado) ? 1 : 0;
  // Un negocio con ahorros suyos no puede dejar de ser negocio: esos ahorros
  // quedarían sin dueño.
  if (d.tipo !== 'negocio') {
    const hijo = await env.DB.prepare(
      "SELECT nombre FROM libro WHERE de_libro_id = ?1 AND household_id = ?2 AND tipo = 'ahorro' LIMIT 1",
    ).bind(id, ctx.householdId).first<{ nombre: string }>();
    if (hijo) throw new ErrorHttp(409, `${hijo.nombre} es un ahorro de esta cuenta. Primero cambia de quién es.`);
  }
  const negocio = await duenoDelAhorro(env, ctx, d, id);
  const antes = await env.DB.prepare('SELECT de_libro_id FROM libro WHERE id = ?1').bind(id).first<{ de_libro_id: string | null }>();
  const cambioDueno = d.tipo === 'ahorro' && (antes?.de_libro_id ?? null) !== d.deLibroId;
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE libro SET nombre = ?1, tipo = ?2, color = ?3, icono = ?4, diezmo_base = ?5, diezmo_bp = ?6,
                        generosidad_bp = ?7, archivado = ?8, de_libro_id = ?11
        WHERE id = ?9 AND household_id = ?10`,
    ).bind(d.nombre, d.tipo, d.color, d.icono, d.diezmoBase, d.diezmoBp, d.generosidadBp, archivado, id, ctx.householdId,
      d.deLibroId),
    anotar(env, ctx, 'libro.cambiar',
      `Cambió la cuenta ${d.nombre}${cambioDueno ? `: ahora es ${queAhorro(negocio)}` : ''}${archivado ? ' (archivada)' : ''}`,
      id),
  ]);
  await avisar(env, ctx, 'base');
  return json({ ok: true });
}

// --- categorías ------------------------------------------------------------

const GRUPOS = [...GRUPOS_GASTO, GRUPO_INGRESO] as const;

export async function crearCategoria(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  const libroId = ref(body.libroId, 'libroId');
  exigirLibro(ctx, libroId);
  const tipo = unoDe(body.tipo ?? 'gasto', ['gasto', 'ingreso'] as const, 'tipo');
  const nombre = texto(body.nombre, 'nombre', { max: 60, min: 1 });
  const grupo = tipo === 'ingreso' ? GRUPO_INGRESO : unoDe(body.grupo ?? 'Otros gastos', GRUPOS, 'grupo');
  const deducible = ctx.rol === 'dueno' && booleano(body.deducible) ? 1 : 0;
  const icono = texto(body.icono ?? 'tag', 'icono', { max: 40, min: 1 });
  const id = nuevoId();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO categoria (id, libro_id, nombre, tipo, grupo, deducible, icono, orden, archivado, creado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, (SELECT COALESCE(MAX(orden), -1) + 1 FROM categoria WHERE libro_id = ?2), 0, ?8)`,
    ).bind(id, libroId, nombre, tipo, grupo, deducible, icono, Date.now()),
    anotar(env, ctx, 'categoria.crear', `Creó la categoría ${nombre}`, libroId),
  ]);
  await avisar(env, ctx, 'base');
  return json({ id });
}

export async function editarCategoria(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const actual = await env.DB.prepare('SELECT * FROM categoria WHERE id = ?1').bind(id).first<Fila>();
  if (!actual) throw new ErrorHttp(404, 'Esa categoría no existe');
  const libroId = String(actual.libro_id);
  exigirLibro(ctx, libroId);
  const body = await cuerpo(req);
  const tipo = String(actual.tipo);
  const nombre = body.nombre === undefined ? String(actual.nombre) : texto(body.nombre, 'nombre', { max: 60, min: 1 });
  const grupo = tipo === 'ingreso'
    ? GRUPO_INGRESO
    : body.grupo === undefined ? String(actual.grupo) : unoDe(body.grupo, GRUPOS, 'grupo');
  // Qué es deducible lo decide el dueño (con su contador).
  const deducible = body.deducible === undefined || ctx.rol !== 'dueno'
    ? Number(actual.deducible) : booleano(body.deducible) ? 1 : 0;
  const icono = body.icono === undefined ? String(actual.icono) : texto(body.icono, 'icono', { max: 40, min: 1 });
  const archivado = body.archivado === undefined ? Number(actual.archivado) : booleano(body.archivado) ? 1 : 0;
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE categoria SET nombre = ?1, grupo = ?2, deducible = ?3, icono = ?4, archivado = ?5 WHERE id = ?6',
    ).bind(nombre, grupo, deducible, icono, archivado, id),
    anotar(env, ctx, 'categoria.cambiar', `Cambió la categoría ${nombre}`, libroId),
  ]);
  await avisar(env, ctx, 'base');
  return json({ ok: true });
}

// --- clientes, productos y negocios ---------------------------------------

const comparable = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Que no haya dos clientes/productos con el mismo nombre en un libro (sin importar tildes ni mayúsculas). */
async function exigirNombreLibre(env: Env, libroId: string, nombre: string, salvo: string | null): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id, nombre FROM fuente WHERE libro_id = ?1')
    .bind(libroId).all<{ id: string; nombre: string }>();
  if (results.some((f) => f.id !== salvo && comparable(f.nombre) === comparable(nombre))) {
    throw new ErrorHttp(409, `Ya hay uno que se llama ${nombre} en esa cuenta`);
  }
}

/** Agrega un cliente, producto o negocio a un libro. No deja dos con el mismo nombre. */
export async function nuevaFuente(
  env: Env, ctx: Contexto, d: { libroId: string; nombre: string; tipo: 'cliente' | 'producto' | 'negocio' },
): Promise<string> {
  exigirLibro(ctx, d.libroId);
  await exigirNombreLibre(env, d.libroId, d.nombre, null);
  const id = nuevoId();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO fuente (id, libro_id, nombre, tipo, orden, archivado, creado_en)
       VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(orden), -1) + 1 FROM fuente WHERE libro_id = ?2), 0, ?5)`,
    ).bind(id, d.libroId, d.nombre, d.tipo, Date.now()),
    anotar(env, ctx, 'fuente.crear', `Agregó ${d.tipo} ${d.nombre}`, d.libroId),
  ]);
  return id;
}

export async function crearFuente(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  const id = await nuevaFuente(env, ctx, {
    libroId: ref(body.libroId, 'libroId'),
    nombre: texto(body.nombre, 'nombre', { max: 60, min: 1 }),
    tipo: unoDe(body.tipo ?? 'cliente', ['cliente', 'producto', 'negocio'] as const, 'tipo'),
  });
  await avisar(env, ctx, 'base');
  return json({ id });
}

/**
 * Renombra o archiva un cliente/producto. Sus pagos fijos que se llamaban
 * igual que él cambian de nombre con él, para que no queden dos nombres.
 */
export async function cambiarFuente(
  env: Env, ctx: Contexto, id: string, cambio: { nombre?: string; archivado?: boolean },
): Promise<{ antes: string; nombre: string; archivado: boolean; libroId: string; pagosFijos: number }> {
  const actual = await env.DB.prepare(
    'SELECT f.* FROM fuente f JOIN libro l ON l.id = f.libro_id WHERE f.id = ?1 AND l.household_id = ?2',
  ).bind(id, ctx.householdId).first<Fila>();
  if (!actual) throw new ErrorHttp(404, 'No existe');
  const libroId = String(actual.libro_id);
  exigirLibro(ctx, libroId);
  const antes = String(actual.nombre);
  const nombre = cambio.nombre ?? antes;
  const archivado = cambio.archivado ?? Number(actual.archivado) === 1;
  const detalle = nombre !== antes
    ? `Cambió el nombre de ${antes} a ${nombre}${archivado ? ' y lo archivó' : ''}`
    : archivado !== (Number(actual.archivado) === 1) ? `${archivado ? 'Archivó' : 'Volvió a activar'} ${nombre}` : `Cambió ${nombre}`;
  if (nombre !== antes) await exigirNombreLibre(env, libroId, nombre, id);
  const [, renombrados] = await env.DB.batch([
    env.DB.prepare('UPDATE fuente SET nombre = ?1, archivado = ?2 WHERE id = ?3').bind(nombre, archivado ? 1 : 0, id),
    env.DB.prepare('UPDATE recurrente SET nombre = ?1, editado_en = ?2 WHERE fuente_id = ?3 AND nombre = ?4')
      .bind(nombre, Date.now(), id, antes),
    anotar(env, ctx, 'fuente.cambiar', detalle, libroId),
  ]);
  return { antes, nombre, archivado, libroId, pagosFijos: renombrados?.meta.changes ?? 0 };
}

export async function editarFuente(req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  await cambiarFuente(env, ctx, id, {
    nombre: body.nombre === undefined ? undefined : texto(body.nombre, 'nombre', { max: 60, min: 1 }),
    archivado: body.archivado === undefined ? undefined : booleano(body.archivado),
  });
  await avisar(env, ctx, 'base');
  return json({ ok: true });
}

// --- permisos y bitácora (solo el dueño) -----------------------------------

export async function guardarPermisos(req: Request, env: Env, sesion: Sesion, memberId: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Dar permisos');
  const persona = await env.DB.prepare('SELECT display_name, rol FROM member WHERE id = ?1 AND household_id = ?2')
    .bind(memberId, ctx.householdId).first<{ display_name: string; rol: string }>();
  if (!persona) throw new ErrorHttp(404, 'Esa persona no está en el hogar');
  if (persona.rol === 'dueno') throw new ErrorHttp(400, 'El dueño ya ve todas las cuentas');

  const body = await cuerpo(req);
  if (!Array.isArray(body.libros)) throw new ErrorHttp(400, 'Faltan las cuentas');
  const libros = (body.libros as unknown[]).map(String).filter((id) => ctx.libros.includes(id));

  await env.DB.batch([
    env.DB.prepare('DELETE FROM permiso WHERE member_id = ?1').bind(memberId),
    ...libros.map((l) => env.DB.prepare('INSERT INTO permiso (member_id, libro_id) VALUES (?1, ?2)').bind(memberId, l)),
    anotar(env, ctx, 'permisos', `Cambió las cuentas que ve ${persona.display_name} (${libros.length})`),
  ]);
  await avisar(env, ctx, 'base');
  return json({ ok: true });
}

export async function bitacora(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Ver la bitácora');
  const antes = Number(new URL(req.url).searchParams.get('antes') ?? Number.MAX_SAFE_INTEGER);
  const { results } = await env.DB.prepare(
    `SELECT * FROM bitacora WHERE household_id = ?1 AND id < ?2 ORDER BY id DESC LIMIT 100`,
  ).bind(ctx.householdId, antes).all<Fila>();
  return json({
    entradas: results.map((f) => ({
      id: Number(f.id),
      memberId: f.member_id ? String(f.member_id) : null,
      accion: String(f.accion),
      detalle: String(f.detalle),
      libroId: f.libro_id ? String(f.libro_id) : null,
      creadoEn: Number(f.creado_en),
    })),
  });
}
