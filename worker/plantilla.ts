/**
 * La plantilla con la que nace cada hogar: los tres libros con sus
 * categorías, clientes, productos y pagos fijos, tal como estaban en el Excel
 * de diciembre 2026, más los cierres de agosto, octubre y noviembre.
 *
 * Los ids son fijos (hogar + libro + nombre) y todo entra con INSERT OR
 * IGNORE: si dos pedidos llegan juntos o se corre dos veces, no se duplica
 * nada.
 *
 * Reglas de la importación:
 * - "(x/y)" en el Excel → por quincena (el 15 y el 30).
 * - "día N" → mensual, ese día.
 * - Clientes de Juancito → por quincena (se puede cambiar).
 * - Lo demás sin día → mensual, el 30.
 * - Lo que estaba en cero queda pausado, para ponerle monto cuando haga falta.
 */

import type { Env } from './env.ts';
import type { BaseDiezmo, Frecuencia, TipoFuente } from '../shared/tipos.ts';

const DESDE = '2026-12';

interface Item {
  nombre: string;
  grupo: string;
  monto: number; // dólares
  frecuencia?: Frecuencia; // por defecto mensual
  dia?: number; // por defecto 30
  hasta?: string;
  deducible?: boolean;
  icono: string;
  nota?: string;
  formula?: 'diezmo';
  /** Categoría sin pago fijo (solo para registrar a mano). */
  soloCategoria?: boolean;
}

interface Ingreso {
  nombre: string;
  monto: number;
  frecuencia?: Frecuencia;
  fuente?: string;
  nota?: string;
}

interface LibroPlantilla {
  clave: string;
  nombre: string;
  tipo: 'negocio' | 'hogar';
  color: string;
  icono: string;
  diezmoBase: BaseDiezmo;
  generosidadBp: number;
  categoriaIngreso: { nombre: string; icono: string };
  fuentes: { nombre: string; tipo: TipoFuente }[];
  ingresos: Ingreso[];
  gastos: Item[];
  historico: { periodo: string; ingresos: number; gastos: number; capital: number }[];
}

export const PLANTILLA: LibroPlantilla[] = [
  {
    clave: 'juancito',
    nombre: 'Juancito Ads',
    tipo: 'negocio',
    color: '#2563eb',
    icono: 'megaphone',
    diezmoBase: null,
    generosidadBp: 0,
    categoriaIngreso: { nombre: 'Cobro a clientes', icono: 'handshake' },
    fuentes: [
      { nombre: 'DCASA', tipo: 'cliente' },
      { nombre: 'Feria del Lente Oeste', tipo: 'cliente' },
      { nombre: 'Feria del Lente Ciudad', tipo: 'cliente' },
      { nombre: 'Ale y Naty', tipo: 'cliente' },
      { nombre: 'Baby Caleb', tipo: 'cliente' },
      { nombre: 'Comunidad Emprendedor', tipo: 'cliente' },
    ],
    ingresos: [
      { nombre: 'DCASA', monto: 850, frecuencia: 'quincenal', fuente: 'DCASA' },
      { nombre: 'Feria del Lente Oeste', monto: 400, frecuencia: 'quincenal', fuente: 'Feria del Lente Oeste' },
      { nombre: 'Feria del Lente Ciudad', monto: 400, frecuencia: 'quincenal', fuente: 'Feria del Lente Ciudad' },
      { nombre: 'Ale y Naty', monto: 300, frecuencia: 'quincenal', fuente: 'Ale y Naty' },
      { nombre: 'Baby Caleb', monto: 200, frecuencia: 'quincenal', fuente: 'Baby Caleb' },
      { nombre: 'Comunidad Emprendedor', monto: 150, frecuencia: 'quincenal', fuente: 'Comunidad Emprendedor' },
    ],
    gastos: [
      { nombre: 'Honorarios Juan', grupo: 'Gastos fijos', monto: 1200, frecuencia: 'quincenal', icono: 'user-round' },
      { nombre: 'Honorarios Abrinay', grupo: 'Gastos fijos', monto: 400, frecuencia: 'quincenal', icono: 'users', deducible: true },
      { nombre: 'Publicidad Juancito Ads', grupo: 'Gastos fijos', monto: 0, icono: 'megaphone', deducible: true },
      { nombre: 'Internet móvil', grupo: 'Gastos fijos', monto: 28, dia: 5, icono: 'smartphone', deducible: true },
      { nombre: 'Transporte', grupo: 'Gastos fijos', monto: 40, icono: 'car', deducible: true },
      { nombre: 'Ahorro empresa', grupo: 'Gastos fijos', monto: 0, icono: 'piggy-bank' },
      { nombre: 'Curso Meta AI', grupo: 'Membresías', monto: 65, hasta: '2026-12', icono: 'graduation-cap', deducible: true, nota: 'Último mes: diciembre 2026' },
      { nombre: 'Claude', grupo: 'Membresías', monto: 100, dia: 4, icono: 'sparkles', deducible: true },
      { nombre: 'Membresías', grupo: 'Membresías', monto: 80, icono: 'laptop', deducible: true, nota: 'Cloudflare, Google Suite, Suno' },
      { nombre: 'APIs', grupo: 'Membresías', monto: 20, icono: 'plug', deducible: true },
      { nombre: 'Dominio', grupo: 'Membresías', monto: 1, icono: 'globe', deducible: true, nota: 'Cuesta $12 al año: se aparta $1 cada mes' },
      { nombre: 'Pago seguro educativo', grupo: 'Otros gastos', monto: 155, icono: 'school' },
      { nombre: 'Ofrenda Angel', grupo: 'Otros gastos', monto: 100, icono: 'hand-heart' },
      { nombre: 'Varios', grupo: 'Gastos variables', monto: 0, icono: 'circle-ellipsis', soloCategoria: true },
    ],
    historico: [
      { periodo: '2026-08', ingresos: 2250, gastos: 2231, capital: 833 },
      { periodo: '2026-10', ingresos: 2250, gastos: 1999, capital: 580 },
      { periodo: '2026-11', ingresos: 2300, gastos: 2390, capital: 580 },
    ],
  },
  {
    clave: 'babycaleb',
    nombre: 'Baby Caleb',
    tipo: 'negocio',
    color: '#db2777',
    icono: 'baby',
    diezmoBase: 'capital',
    generosidadBp: 0,
    categoriaIngreso: { nombre: 'Ventas', icono: 'shopping-bag' },
    fuentes: [
      { nombre: 'Pañales normales', tipo: 'producto' },
      { nombre: 'Pañales pants', tipo: 'producto' },
      { nombre: 'Wipes Dany Baby', tipo: 'producto' },
      { nombre: 'Fulares', tipo: 'producto' },
    ],
    ingresos: [
      { nombre: 'Ventas del mes', monto: 612, nota: 'Total del Excel. Falta separarlo por producto.' },
    ],
    gastos: [
      { nombre: 'Honorarios Yuli', grupo: 'Gastos fijos', monto: 200, frecuencia: 'quincenal', icono: 'user-round', deducible: true },
      { nombre: 'Honorarios Juancito', grupo: 'Gastos fijos', monto: 200, frecuencia: 'quincenal', icono: 'megaphone', deducible: true },
      { nombre: 'Publicidad Baby Caleb', grupo: 'Gastos fijos', monto: 500, frecuencia: 'quincenal', icono: 'megaphone', deducible: true },
      { nombre: 'Municipio', grupo: 'Gastos fijos', monto: 36, dia: 5, icono: 'landmark', deducible: true },
      { nombre: 'Transporte', grupo: 'Gastos fijos', monto: 0, icono: 'car', deducible: true },
      { nombre: 'Claude página', grupo: 'Gastos variables', monto: 0, icono: 'sparkles', deducible: true },
      { nombre: 'Dominio', grupo: 'Gastos variables', monto: 0, icono: 'globe', deducible: true },
      { nombre: 'Ahorro empresa', grupo: 'Gastos variables', monto: 700, icono: 'piggy-bank' },
      { nombre: 'Compra de mercancía', grupo: 'Gastos variables', monto: 0, icono: 'package', deducible: true, soloCategoria: true },
      { nombre: 'Varios', grupo: 'Otros gastos', monto: 0, icono: 'circle-ellipsis', soloCategoria: true },
    ],
    historico: [
      { periodo: '2026-08', ingresos: 612, gastos: 622, capital: 1112 },
      { periodo: '2026-10', ingresos: 612, gastos: 836, capital: 1230 },
      { periodo: '2026-11', ingresos: 612, gastos: 941, capital: 1230 },
    ],
  },
  {
    clave: 'hogar',
    nombre: 'Hogar',
    tipo: 'hogar',
    color: '#14655a',
    icono: 'house',
    diezmoBase: 'ingresos',
    generosidadBp: 100,
    categoriaIngreso: { nombre: 'Pago de los negocios', icono: 'hand-coins' },
    fuentes: [
      { nombre: 'Juancito Ads (pago Juan)', tipo: 'negocio' },
      { nombre: 'Baby Caleb (pago Yuli)', tipo: 'negocio' },
    ],
    ingresos: [
      { nombre: 'Pago Juan (Juancito Ads)', monto: 600, frecuencia: 'quincenal', fuente: 'Juancito Ads (pago Juan)' },
      { nombre: 'Pago Yuli (Baby Caleb)', monto: 100, frecuencia: 'quincenal', fuente: 'Baby Caleb (pago Yuli)' },
    ],
    gastos: [
      { nombre: 'Diezmo', grupo: 'El Señor', monto: 84, icono: 'church', formula: 'diezmo', nota: '12 % de lo que entra al hogar' },
      { nombre: 'Metanoia', grupo: 'El Señor', monto: 20, icono: 'heart' },
      { nombre: 'Generosidad', grupo: 'El Señor', monto: 0, icono: 'gift', soloCategoria: true },
      { nombre: 'Alquiler', grupo: 'Gastos fijos', monto: 430, frecuencia: 'quincenal', icono: 'house' },
      { nombre: 'Comida', grupo: 'Gastos fijos', monto: 270, icono: 'shopping-cart' },
      { nombre: 'Auto / Transporte', grupo: 'Gastos fijos', monto: 60, icono: 'car' },
      { nombre: 'Seguro de salud', grupo: 'Gastos fijos', monto: 72, dia: 26, icono: 'heart-pulse' },
      { nombre: 'Luz', grupo: 'Gastos fijos', monto: 20, dia: 5, icono: 'lightbulb' },
      { nombre: 'Universidad Yuli', grupo: 'Gastos fijos', monto: 81, dia: 28, icono: 'graduation-cap' },
      { nombre: 'Membresías', grupo: 'Gastos fijos', monto: 11, dia: 4, icono: 'tv', nota: 'YouTube' },
      { nombre: 'Internet Burunga', grupo: 'Gastos fijos', monto: 6, dia: 14, icono: 'wifi' },
      { nombre: 'Personales Yuli y Juan', grupo: 'Gastos fijos', monto: 160, icono: 'users' },
      { nombre: 'Familia', grupo: 'Gastos fijos', monto: 50, icono: 'heart-handshake' },
      { nombre: 'Varios', grupo: 'Gastos variables', monto: 0, icono: 'circle-ellipsis', soloCategoria: true },
    ],
    historico: [
      { periodo: '2026-08', ingresos: 1740, gastos: 1681.8, capital: 0 },
      { periodo: '2026-10', ingresos: 1400, gastos: 1348, capital: 0 },
      { periodo: '2026-11', ingresos: 1400, gastos: 1348, capital: 0 },
    ],
  },
];

const slug = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cent = (dolares: number): number => Math.round(dolares * 100);

export const idLibro = (householdId: string, clave: string): string => `${householdId}:${clave}`;

/** Las sentencias que cargan la plantilla en un hogar. Todas idempotentes. */
export function sentenciasPlantilla(env: Env, householdId: string, t = Date.now()): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  const db = env.DB;

  for (const [orden, l] of PLANTILLA.entries()) {
    const libroId = idLibro(householdId, l.clave);
    out.push(db.prepare(
      `INSERT OR IGNORE INTO libro (id, household_id, nombre, tipo, color, icono, diezmo_base, diezmo_bp,
                                    generosidad_bp, orden, archivado, creado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1200, ?8, ?9, 0, ?10)`,
    ).bind(libroId, householdId, l.nombre, l.tipo, l.color, l.icono, l.diezmoBase, l.generosidadBp, orden, t));

    const fuenteId = (nombre: string) => `${libroId}:f:${slug(nombre)}`;
    for (const [i, f] of l.fuentes.entries()) {
      out.push(db.prepare(
        `INSERT OR IGNORE INTO fuente (id, libro_id, nombre, tipo, orden, archivado, creado_en)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)`,
      ).bind(fuenteId(f.nombre), libroId, f.nombre, f.tipo, i, t));
    }

    const catIngreso = `${libroId}:c:${slug(l.categoriaIngreso.nombre)}`;
    out.push(db.prepare(
      `INSERT OR IGNORE INTO categoria (id, libro_id, nombre, tipo, grupo, deducible, icono, orden, archivado, creado_en)
       VALUES (?1, ?2, ?3, 'ingreso', 'Ingresos', 0, ?4, 0, 0, ?5)`,
    ).bind(catIngreso, libroId, l.categoriaIngreso.nombre, l.categoriaIngreso.icono, t));

    for (const ing of l.ingresos) {
      out.push(db.prepare(
        `INSERT OR IGNORE INTO recurrente (id, household_id, libro_id, tipo, nombre, monto, frecuencia, dia, mes,
                                           categoria_id, fuente_id, desde, hasta, activo, formula, nota,
                                           creado_por, creado_en, editado_en)
         VALUES (?1, ?2, ?3, 'ingreso', ?4, ?5, ?6, 30, NULL, ?7, ?8, ?9, NULL, 1, NULL, ?10, NULL, ?11, ?11)`,
      ).bind(
        `${libroId}:r:i-${slug(ing.nombre)}`, householdId, libroId, ing.nombre, cent(ing.monto),
        ing.frecuencia ?? 'mensual', catIngreso, ing.fuente ? fuenteId(ing.fuente) : null, DESDE,
        ing.nota ?? null, t,
      ));
    }

    for (const [i, g] of l.gastos.entries()) {
      const catId = `${libroId}:c:${slug(g.nombre)}`;
      out.push(db.prepare(
        `INSERT OR IGNORE INTO categoria (id, libro_id, nombre, tipo, grupo, deducible, icono, orden, archivado, creado_en)
         VALUES (?1, ?2, ?3, 'gasto', ?4, ?5, ?6, ?7, 0, ?8)`,
      ).bind(catId, libroId, g.nombre, g.grupo, g.deducible ? 1 : 0, g.icono, i + 1, t));

      if (g.soloCategoria) continue;
      out.push(db.prepare(
        `INSERT OR IGNORE INTO recurrente (id, household_id, libro_id, tipo, nombre, monto, frecuencia, dia, mes,
                                           categoria_id, fuente_id, desde, hasta, activo, formula, nota,
                                           creado_por, creado_en, editado_en)
         VALUES (?1, ?2, ?3, 'gasto', ?4, ?5, ?6, ?7, NULL, ?8, NULL, ?9, ?10, ?11, ?12, ?13, NULL, ?14, ?14)`,
      ).bind(
        `${libroId}:r:g-${slug(g.nombre)}`, householdId, libroId, g.nombre, cent(g.monto),
        g.frecuencia ?? 'mensual', g.dia ?? 30, catId, DESDE, g.hasta ?? null, g.monto > 0 ? 1 : 0,
        g.formula ?? null, g.nota ?? null, t,
      ));
    }

    for (const h of l.historico) {
      out.push(db.prepare(
        `INSERT OR IGNORE INTO cierre (id, household_id, libro_id, periodo, ingresos, gastos, capital, diezmo,
                                       generosidad, origen, cerrado_por, cerrado_en)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 0, 'importado', NULL, ?8)`,
      ).bind(`${libroId}:cierre:${h.periodo}`, householdId, libroId, h.periodo,
             cent(h.ingresos), cent(h.gastos), cent(h.capital), t));
    }
  }

  for (const periodo of new Set(PLANTILLA.flatMap((l) => l.historico.map((h) => h.periodo)))) {
    out.push(db.prepare(
      `INSERT OR IGNORE INTO mes_cerrado (household_id, periodo, cerrado_por, cerrado_en) VALUES (?1, ?2, NULL, ?3)`,
    ).bind(householdId, periodo, t));
  }

  return out;
}

/**
 * Si el hogar todavía no tiene libros, le carga la plantilla. Así el hogar de
 * Juan, que se creó con la versión anterior, la recibe la primera vez que entra.
 */
export async function asegurarPlantilla(env: Env, householdId: string): Promise<boolean> {
  const hay = await env.DB.prepare('SELECT 1 FROM libro WHERE household_id = ?1 LIMIT 1').bind(householdId).first();
  if (hay) return false;
  // Si ya había una pareja en el hogar, ve los libros de siempre (Baby Caleb y Hogar).
  const permisos = LIBROS_MIEMBRO.map((slug) => env.DB.prepare(
    `INSERT OR IGNORE INTO permiso (member_id, libro_id)
     SELECT id, ?2 FROM member WHERE household_id = ?1 AND rol = 'miembro'`,
  ).bind(householdId, idLibro(householdId, slug)));
  await env.DB.batch([...sentenciasPlantilla(env, householdId), ...permisos]);
  return true;
}

/** Libros que ve un miembro nuevo hasta que el dueño diga otra cosa: Baby Caleb y Hogar. */
export const LIBROS_MIEMBRO = ['babycaleb', 'hogar'];
