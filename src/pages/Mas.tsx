/**
 * Más: lo que no se usa todos los días, en una sola lista.
 * Cada opción abre su pantalla; "atrás" vuelve aquí.
 */

import type { ReactNode } from 'react';
import { useApp } from '../store/app.tsx';
import { Encabezado } from '../components/comunes.tsx';
import { Icono, Tarjeta } from '../components/ui/base.tsx';

export type Seccion =
  | 'pagos' | 'deudas' | 'renta' | 'claude' | 'consejero' | 'libros' | 'personas' | 'bitacora' | 'cuenta';

interface Opcion {
  id: Seccion;
  titulo: string;
  texto: string;
  icono: string;
  soloDueno?: boolean;
}

const GRUPOS: { titulo: string; opciones: Opcion[] }[] = [
  {
    titulo: 'Cada mes',
    opciones: [
      { id: 'pagos', titulo: 'Pagos fijos', texto: 'Lo que se paga o se cobra cada mes o quincena', icono: 'repeat' },
      { id: 'deudas', titulo: 'Deudas', texto: 'Quién nos debe y a quién le debemos', icono: 'hand-coins' },
      { id: 'renta', titulo: 'Renta y Excel', texto: 'Lo del año listo para el contador', icono: 'file-spreadsheet' },
    ],
  },
  {
    titulo: 'Ayuda',
    opciones: [
      { id: 'claude', titulo: 'Conectar con Claude', texto: 'Registrar y preguntar desde Claude', icono: 'bot' },
      { id: 'consejero', titulo: 'Consejero', texto: 'Preguntas sobre el dinero, en lenguaje normal', icono: 'sparkles' },
    ],
  },
  {
    titulo: 'Ajustes',
    opciones: [
      { id: 'libros', titulo: 'Cuentas y categorías', texto: 'Categorías, deducibles y clientes', icono: 'layers' },
      { id: 'personas', titulo: 'Personas y permisos', texto: 'Quién entra y qué cuentas ve', icono: 'users', soloDueno: true },
      { id: 'bitacora', titulo: 'Bitácora', texto: 'Quién hizo qué y cuándo', icono: 'history', soloDueno: true },
      { id: 'cuenta', titulo: 'Mi usuario', texto: 'Contraseña y salir', icono: 'user-cog' },
    ],
  },
];

export function Mas({ alAbrir }: { alAbrir: (s: Seccion) => void }) {
  const { esDueno, base } = useApp();
  return (
    <div>
      <Encabezado titulo="Más" />
      <div className="lg:grid lg:grid-cols-3 lg:gap-6 lg:items-start">
      {GRUPOS.map((g) => (
        <section key={g.titulo} className="mb-5">
          <h2 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">{g.titulo}</h2>
          <Tarjeta className="p-0 overflow-hidden">
            <div className="divide-y divide-[var(--borde)]">
              {g.opciones.filter((o) => !o.soloDueno || esDueno).map((o) => (
                <button
                  key={o.id}
                  onClick={() => alAbrir(o.id)}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left active:superficie-2"
                >
                  <div className="w-9 h-9 rounded-xl bg-marca-600/12 text-marca-700 dark:text-marca-100 flex items-center justify-center shrink-0">
                    <Icono nombre={o.icono} size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="t-fila font-medium txt">{o.titulo}</p>
                    <p className="t-nota txt-3 truncate">{o.texto}</p>
                  </div>
                  <Icono nombre="chevron-right" size={18} className="txt-3" />
                </button>
              ))}
            </div>
          </Tarjeta>
        </section>
      ))}
      </div>
      <p className="t-nota txt-3 text-center">{base?.hogar.nombre} · {base?.yo.nombre}{esDueno ? ' (dueño)' : ''}</p>
    </div>
  );
}

/** Encabezado de una sub-pantalla de Más, con "atrás". */
export function Subencabezado({ titulo, alVolver, accion }: { titulo: string; alVolver: () => void; accion?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-4 -ml-2">
      <button onClick={alVolver} aria-label="Atrás" className="w-10 h-10 rounded-full flex items-center justify-center txt-2 active:superficie-2">
        <Icono nombre="chevron-left" size={22} />
      </button>
      <h1 className="text-[1.5rem] leading-8 font-bold txt tracking-tight flex-1 truncate">{titulo}</h1>
      {accion}
    </div>
  );
}
