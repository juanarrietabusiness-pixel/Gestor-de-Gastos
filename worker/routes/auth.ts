/**
 * Alta del hogar, ingreso y salida.
 *
 * No hay registro publico: el hogar se crea una sola vez con SETUP_KEY y a la
 * segunda persona la invita la primera. Son dos y nada mas que dos.
 */

import {
  cerrarSesion, cookieDeSesion, cookieVacia, crearSesion, hashearPassword,
  limpiarSesiones, verificarPassword, type Sesion,
} from '../auth.ts';
import type { Env } from '../env.ts';
import { ahora, claveDerivada, color, cuerpo, email, error, json, nuevoId, texto } from '../http.ts';
import { LIBROS_MIEMBRO, idLibro, sentenciasPlantilla } from '../plantilla.ts';

const esHttps = (req: Request): boolean => new URL(req.url).protocol === 'https:';

/**
 * Crea el hogar y la primera persona. Solo funciona si todavia no existe
 * ningun hogar, y exige SETUP_KEY. Las dos condiciones importan: la primera
 * para que no se pueda correr dos veces, la segunda para que nadie se adelante
 * entre el deploy y el primer uso.
 */
export async function setup(req: Request, env: Env): Promise<Response> {
  const body = await cuerpo(req);

  if (!env.SETUP_KEY) {
    return error('Falta configurar SETUP_KEY. Cargala como secreto en GitHub y vuelve a publicar.', 503);
  }
  if (texto(body.setupKey, 'setupKey', { max: 200 }) !== env.SETUP_KEY) {
    return error('Clave de instalación incorrecta', 403);
  }

  const existente = await env.DB.prepare('SELECT id FROM household LIMIT 1').first();
  if (existente) return error('El hogar ya fue creado. Entra con tu email y contraseña.', 409);

  const mail = email(body.email);
  const pass = claveDerivada(body.password);
  const nombre = texto(body.displayName, 'displayName', { max: 60, min: 1 });
  const nombreHogar = texto(body.householdName ?? 'Nuestra casa', 'householdName', { max: 60, min: 1 });
  const moneda = texto(body.currency ?? 'USD', 'currency', { max: 3, min: 3 }).toUpperCase();

  const t = ahora();
  const householdId = nuevoId();
  const memberId = nuevoId();
  const { hash, salt, iterations } = await hashearPassword(pass);

  // D1 batch = una sola transaccion atomica. O entra todo o no entra nada:
  // nunca queda un hogar sin persona ni una persona sin categorias.
  const sentencias = [
    env.DB.prepare('INSERT INTO household (id, name, currency, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(householdId, nombreHogar, moneda, t),
    env.DB.prepare(
      `INSERT INTO member (id, household_id, email, password_hash, password_salt, iterations, display_name, color,
                           created_at, rol)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'dueno')`,
    ).bind(memberId, householdId, mail, hash, salt, iterations, nombre, color(body.color, '#10b981'), t),
    // Los tres libros del Excel, con sus categorías y pagos fijos.
    ...sentenciasPlantilla(env, householdId, t),
  ];

  await env.DB.batch(sentencias);

  const token = await crearSesion(env, memberId, req.headers.get('User-Agent'));
  return json({ ok: true, householdId }, {
    headers: { 'Set-Cookie': cookieDeSesion(token, esHttps(req)) },
  });
}

/**
 * El dueño invita a su pareja. Tope duro de dos.
 * Entra como miembro y ve Baby Caleb y Hogar, hasta que el dueño cambie eso.
 */
export async function invitar(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  if (sesion.rol !== 'dueno') return error('Solo el dueño puede invitar', 403);
  const body = await cuerpo(req);

  const { total } = await env.DB.prepare(
    'SELECT COUNT(*) AS total FROM member WHERE household_id = ?1',
  ).bind(sesion.householdId).first<{ total: number }>() ?? { total: 0 };

  if (total >= 2) {
    return error('El hogar ya tiene dos personas. Esta app está pensada para una pareja.', 409);
  }

  const mail = email(body.email);
  const pass = claveDerivada(body.password);
  const nombre = texto(body.displayName, 'displayName', { max: 60, min: 1 });

  const yaExiste = await env.DB.prepare('SELECT id FROM member WHERE LOWER(email) = ?1')
    .bind(mail).first();
  if (yaExiste) return error('Ese email ya está registrado', 409);

  const t = ahora();
  const memberId = nuevoId();
  const { hash, salt, iterations } = await hashearPassword(pass);

  const libros = Array.isArray(body.libros)
    ? (body.libros as unknown[]).map(String)
    : LIBROS_MIEMBRO.map((clave) => idLibro(sesion.householdId, clave));

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO member (id, household_id, email, password_hash, password_salt, iterations, display_name, color,
                           created_at, rol)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'miembro')`,
    ).bind(memberId, sesion.householdId, mail, hash, salt, iterations, nombre, color(body.color, '#8b5cf6'), t),
    ...libros.map((l) => env.DB.prepare(
      `INSERT OR IGNORE INTO permiso (member_id, libro_id)
       SELECT ?1, id FROM libro WHERE id = ?2 AND household_id = ?3`,
    ).bind(memberId, l, sesion.householdId)),
    env.DB.prepare(
      `INSERT INTO bitacora (household_id, member_id, accion, detalle, libro_id, creado_en)
       VALUES (?1, ?2, 'persona.invitar', ?3, NULL, ?4)`,
    ).bind(sesion.householdId, sesion.memberId, `Invitó a ${nombre}`, t),
  ]);

  return json({ id: memberId });
}

export async function login(req: Request, env: Env): Promise<Response> {
  const body = await cuerpo(req);
  const mail = email(body.email);
  const pass = typeof body.password === 'string' ? body.password : '';

  const fila = await env.DB.prepare(
    `SELECT id, password_hash, password_salt, iterations FROM member WHERE LOWER(email) = ?1`,
  ).bind(mail).first<{
    id: string; password_hash: string; password_salt: string; iterations: number;
  }>();

  // Si el email no existe igual se corre un PBKDF2 descartable. Sin esto, la
  // respuesta a un email inexistente volveria mucho mas rapido que a uno real,
  // y eso permite averiguar quien tiene cuenta.
  if (!fila) {
    await hashearPassword(pass, '00'.repeat(16));
    return error('Email o contraseña incorrectos', 401);
  }

  const ok = await verificarPassword(pass, fila.password_hash, fila.password_salt, fila.iterations);
  if (!ok) return error('Email o contraseña incorrectos', 401);

  const token = await crearSesion(env, fila.id, req.headers.get('User-Agent'));

  // Momento oportuno para barrer sesiones vencidas: no es critico y pasa poco.
  await limpiarSesiones(env).catch(() => {});

  return json({ ok: true }, { headers: { 'Set-Cookie': cookieDeSesion(token, esHttps(req)) } });
}

export async function logout(req: Request, env: Env): Promise<Response> {
  await cerrarSesion(req, env);
  return json({ ok: true }, { headers: { 'Set-Cookie': cookieVacia(esHttps(req)) } });
}

/** Cambio de contraseña. Pide la actual: una sesion robada no alcanza. */
export async function cambiarPassword(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const body = await cuerpo(req);
  const actual = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const nueva = claveDerivada(body.newPassword);

  const fila = await env.DB.prepare(
    'SELECT password_hash, password_salt, iterations FROM member WHERE id = ?1',
  ).bind(sesion.memberId).first<{
    password_hash: string; password_salt: string; iterations: number;
  }>();
  if (!fila) return error('No encontrado', 404);

  const ok = await verificarPassword(actual, fila.password_hash, fila.password_salt, fila.iterations);
  if (!ok) return error('La contraseña actual no es correcta', 403);

  const { hash, salt, iterations } = await hashearPassword(nueva);

  await env.DB.batch([
    env.DB.prepare(
      'UPDATE member SET password_hash = ?1, password_salt = ?2, iterations = ?3 WHERE id = ?4',
    ).bind(hash, salt, iterations, sesion.memberId),
    // Se cierran las demas sesiones: si la contraseña cambio, lo que estaba
    // abierto en otro lado deja de valer.
    env.DB.prepare('DELETE FROM session WHERE member_id = ?1').bind(sesion.memberId),
  ]);

  const token = await crearSesion(env, sesion.memberId, req.headers.get('User-Agent'));
  return json({ ok: true }, { headers: { 'Set-Cookie': cookieDeSesion(token, esHttps(req)) } });
}

/** Si ya existe un hogar, la pantalla de instalacion no se muestra. */
export async function estado(_req: Request, env: Env): Promise<Response> {
  const hogar = await env.DB.prepare('SELECT id FROM household LIMIT 1').first();
  return json({ instalado: Boolean(hogar) });
}
