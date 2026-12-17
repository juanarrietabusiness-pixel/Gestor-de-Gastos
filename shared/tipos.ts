/**
 * Tipos que comparten el Worker y la app.
 *
 * Montos siempre en centavos (enteros). Fechas de movimientos como texto
 * 'YYYY-MM-DD' en hora de Panamá; periodos como 'YYYY-MM'.
 */

import type { ClaseTraspaso } from './cuentas.ts';

export type Rol = 'dueno' | 'miembro';
export type Tipo = 'gasto' | 'ingreso';
export type Frecuencia = 'mensual' | 'quincenal' | 'anual';
export type EstadoPago = 'pendiente' | 'pagado' | 'omitido';
export type Direccion = 'debo' | 'me_deben';
export type TipoFuente = 'cliente' | 'producto' | 'negocio';
export type BaseDiezmo = 'ingresos' | 'capital' | null;

export const METODOS = ['efectivo', 'tarjeta', 'transferencia', 'yappy', 'otro'] as const;
export type Metodo = (typeof METODOS)[number];

export const GRUPOS_GASTO = [
  'Gastos fijos', 'Membresías', 'Gastos variables', 'Otros gastos', 'El Señor',
] as const;
export const GRUPO_INGRESO = 'Ingresos';

export interface Persona {
  id: string;
  nombre: string;
  email: string;
  color: string;
  rol: Rol;
  /** Libros que ve. El dueño los ve todos. */
  libros: string[];
}

/** negocio y hogar llevan ingresos y gastos; ahorro es una cuenta donde se guarda plata. */
export type TipoLibro = 'negocio' | 'hogar' | 'ahorro';
export const TIPOS_LIBRO: TipoLibro[] = ['negocio', 'hogar', 'ahorro'];

export interface Libro {
  id: string;
  nombre: string;
  tipo: TipoLibro;
  color: string;
  icono: string;
  diezmoBase: BaseDiezmo;
  diezmoBp: number;
  generosidadBp: number;
  orden: number;
  archivado: boolean;
  /** Solo en un ahorro: el negocio al que pertenece. null = es de los dueños. */
  deLibroId: string | null;
}

export interface Categoria {
  id: string;
  libroId: string;
  nombre: string;
  tipo: Tipo;
  grupo: string;
  deducible: boolean;
  icono: string;
  orden: number;
  archivado: boolean;
}

export interface Fuente {
  id: string;
  libroId: string;
  nombre: string;
  tipo: TipoFuente;
  orden: number;
  archivado: boolean;
}

export interface Movimiento {
  id: string;
  libroId: string;
  tipo: Tipo;
  monto: number;
  fecha: string;
  categoriaId: string | null;
  fuenteId: string | null;
  metodo: Metodo | null;
  nota: string | null;
  reciboId: string | null;
  pagoId: string | null;
  creadoPor: string | null;
  creadoEn: number;
}

/** Plata que se mueve de una cuenta a otra. No es gasto ni ingreso. */
export interface Traspaso {
  id: string;
  desdeLibroId: string;
  haciaLibroId: string;
  monto: number;
  fecha: string;
  nota: string | null;
  pagoId: string | null;
  creadoPor: string | null;
  creadoEn: number;
  /** Sale sola de las dos cuentas: transferencia, retiro de los dueños, aporte… */
  clase: ClaseTraspaso;
}

export interface Recurrente {
  id: string;
  libroId: string;
  tipo: Tipo;
  nombre: string;
  monto: number;
  frecuencia: Frecuencia;
  dia: number;
  mes: number | null;
  categoriaId: string | null;
  fuenteId: string | null;
  desde: string;
  hasta: string | null;
  activo: boolean;
  formula: 'diezmo' | null;
  nota: string | null;
  /** Si es un gasto que en realidad va a otra cuenta (un ahorro, por ejemplo). */
  haciaLibroId: string | null;
}

export interface Pago {
  id: string;
  recurrenteId: string;
  libroId: string;
  periodo: string;
  quincena: 0 | 1 | 2;
  fecha: string;
  monto: number;
  estado: EstadoPago;
  movimientoId: string | null;
  /** El traspaso que se hizo al marcarlo, si el pago fijo va a otra cuenta. */
  traspasoId: string | null;
  /** Del recurrente, para no tener que cruzar en la pantalla. */
  nombre: string;
  tipo: Tipo;
  categoriaId: string | null;
  fuenteId: string | null;
  haciaLibroId: string | null;
}

export interface Abono {
  id: string;
  monto: number;
  fecha: string;
  nota: string | null;
}

export interface Deuda {
  id: string;
  libroId: string;
  direccion: Direccion;
  persona: string;
  concepto: string | null;
  montoInicial: number;
  fecha: string;
  abonos: Abono[];
  saldo: number;
}

export interface Cierre {
  libroId: string;
  periodo: string;
  ingresos: number;
  gastos: number;
  capital: number;
  diezmo: number;
  generosidad: number;
  origen: 'app' | 'importado';
}

/** Lo que decía el banco de un libro un día: el estimado parte de ahí. */
export interface AjusteSaldo {
  id: string;
  libroId: string;
  fecha: string;
  saldo: number;
  creadoPor: string | null;
  creadoEn: number;
}

export interface EntradaBitacora {
  id: number;
  memberId: string | null;
  accion: string;
  detalle: string;
  libroId: string | null;
  creadoEn: number;
}

/** Lo que la app necesita al abrir: quién soy y con qué trabajo. */
export interface Base {
  yo: Persona;
  hogar: { id: string; nombre: string; moneda: string };
  personas: Persona[];
  libros: Libro[];
  categorias: Categoria[];
  fuentes: Fuente[];
}

/** Totales de un libro en un mes. */
export interface Totales {
  ingresos: number;
  gastos: number;
}

export interface FilaResumen {
  libroId: string;
  periodo: string;
  ingresos: number;
  gastos: number;
  ganancia: number;
  /** Capital en banco: el del cierre si el mes está cerrado; si no, estimado. */
  capital: number | null;
  capitalEstimado: boolean;
  cerrado: boolean;
  origen: 'movimientos' | 'cierre';
  /** Lo que dicen los pagos fijos del mes. */
  plan: Totales;
  /** Lo que entró (+) o salió (−) de esta cuenta movido desde o hacia otra. */
  traspasos: number;
  /** De lo movido, lo que salió de esta cuenta para los dueños (positivo). */
  retiros: number;
  /** De lo movido, lo que los dueños le metieron a esta cuenta (positivo). */
  aportes: number;
}

export type LiveEvent =
  | { kind: 'hello'; online: string[] }
  | { kind: 'presence'; online: string[] }
  | { kind: 'cambio'; que: string; by: string };
