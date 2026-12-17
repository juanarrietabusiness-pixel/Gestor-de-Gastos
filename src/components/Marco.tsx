/**
 * Armazón: barra de abajo con cuatro lugares (Inicio, Movimientos, Resumen,
 * Más) y el botón + para registrar. En pantalla grande, barra lateral con las
 * cuentas, y los tableros usan todo el ancho.
 */

import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '../store/app.tsx';
import { cn } from '../lib/utils.ts';
import { Avatar, Icono } from './ui/base.tsx';

export type Pantalla = 'inicio' | 'movimientos' | 'resumen' | 'mas';

const DESTINOS: { id: Pantalla; etiqueta: string; icono: string }[] = [
  { id: 'inicio', etiqueta: 'Inicio', icono: 'house' },
  { id: 'movimientos', etiqueta: 'Movimientos', icono: 'receipt-text' },
  { id: 'resumen', etiqueta: 'Resumen', icono: 'chart-pie' },
  { id: 'mas', etiqueta: 'Más', icono: 'ellipsis' },
];

export function Marco({ pantalla, alCambiar, alRegistrar, alNuevaCuenta, amplio, children }: {
  pantalla: Pantalla;
  alCambiar: (p: Pantalla) => void;
  alRegistrar: () => void;
  alNuevaCuenta: () => void;
  /** Tableros (Inicio, Resumen, Movimientos) usan todo el ancho en computadora; los ajustes, una columna. */
  amplio: boolean;
  children: ReactNode;
}) {
  const { base, enLinea, estadoLive, libros, libroActivo, setLibroActivo, esDueno } = useApp();
  const cuentas = libros.filter((l) => !l.archivado);
  const pareja = base?.personas.find((p) => p.id !== base.yo.id);
  const parejaEnLinea = pareja ? enLinea.includes(pareja.id) : false;

  return (
    <div className="min-h-dvh flex flex-col md:flex-row">
      {/* Barra lateral, pantalla grande */}
      <aside className="hidden md:flex flex-col w-60 barra-vidrio borde border-r p-5 sticky top-0 h-dvh shrink-0 z-30">
        <div className="flex items-center gap-2.5 mb-8">
          <div className="w-9 h-9 bg-marca-600 text-white rounded-xl flex items-center justify-center shadow-md shadow-marca-600/25">
            <Icono nombre="wallet" size={18} />
          </div>
          <span className="t-seccion font-semibold txt tracking-tight">Nuestras cuentas</span>
        </div>
        <nav className="space-y-1">
          {DESTINOS.map((d) => (
            <button
              key={d.id}
              onClick={() => alCambiar(d.id)}
              className={cn(
                'w-full flex items-center gap-3 px-3 min-h-11 rounded-xl t-fila font-medium transition-all duration-100',
                pantalla === d.id ? 'bg-marca-600/12 text-marca-700 dark:text-marca-100 font-semibold' : 'txt-2 hover:superficie-2',
              )}
            >
              <Icono nombre={d.icono} size={18} />
              {d.etiqueta}
            </button>
          ))}
        </nav>
        {/* Cuentas: tocar una la muestra sola en el Inicio */}
        <div className="mt-6 min-h-0 overflow-y-auto sin-barra">
          <p className="t-nota font-semibold uppercase tracking-wide txt-3 px-3 mb-1.5">Cuentas</p>
          <div className="space-y-0.5">
            {cuentas.map((l) => (
              <button
                key={l.id}
                onClick={() => { setLibroActivo(libroActivo === l.id ? null : l.id); alCambiar('inicio'); }}
                className={cn(
                  'w-full flex items-center gap-2.5 px-3 min-h-9 rounded-xl t-fila transition-all duration-100',
                  libroActivo === l.id && pantalla === 'inicio' ? 'superficie-2 txt font-medium' : 'txt-2 hover:superficie-2',
                )}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: l.color }} />
                <span className="truncate flex-1 text-left">{l.nombre}</span>
                {l.tipo === 'ahorro' && <Icono nombre="piggy-bank" size={14} className="txt-3" />}
              </button>
            ))}
            {esDueno && (
              <button
                onClick={alNuevaCuenta}
                className="w-full flex items-center gap-2.5 px-3 min-h-9 rounded-xl t-fila txt-3 hover:superficie-2 hover:txt-2"
              >
                <Plus size={14} /> Nueva cuenta
              </button>
            )}
          </div>
        </div>
        <div className="flex-1" />
        <button
          onClick={alRegistrar}
          className="mt-6 bg-marca-600 hover:brightness-110 active:scale-[0.97] text-white min-h-12 rounded-2xl font-semibold flex items-center justify-center gap-2 shadow-md shadow-marca-600/30"
        >
          <Plus size={18} /> Registrar
        </button>
        <div className="mt-6 pt-5 borde border-t flex items-center gap-2.5">
          <Avatar nombre={base?.yo.nombre ?? '?'} color={base?.yo.color ?? '#10b981'} size={30} />
          <div className="min-w-0">
            <p className="t-fila font-medium txt truncate">{base?.yo.nombre}</p>
            <p className="t-nota txt-3 truncate">
              {estadoLive !== 'conectado' ? 'Sin conexión en vivo' : pareja && parejaEnLinea ? `${pareja.nombre} está en línea` : 'En vivo'}
            </p>
          </div>
        </div>
      </aside>

      <main className={cn(
        'flex-1 w-full max-w-2xl mx-auto px-4 pt-3 pb-40 md:pb-10 md:px-8 md:pt-8 safe-top min-w-0',
        amplio ? 'lg:max-w-6xl lg:px-10 2xl:max-w-7xl' : 'lg:max-w-3xl',
      )}>
        {children}
      </main>

      {/* Botón + (celular) */}
      <button
        onClick={alRegistrar}
        aria-label="Registrar gasto o ingreso"
        className="md:hidden fixed right-4 w-14 h-14 rounded-full bg-marca-600 text-white border border-white/20 shadow-lg shadow-marca-600/40 flex items-center justify-center active:scale-[0.92] transition-transform z-30"
        style={{ bottom: 'calc(5.25rem + var(--piso))' }}
      >
        <Plus size={26} />
      </button>

      {/* Barra de abajo (celular) */}
      <nav className="md:hidden fixed inset-x-0 flex justify-center px-3 pointer-events-none z-30" style={{ bottom: 'var(--piso)' }}>
        <div className="barra-flotante pointer-events-auto w-full max-w-[430px] rounded-[26px] px-2 py-1.5 flex">
          {DESTINOS.map((d) => (
            <button
              key={d.id}
              onClick={() => alCambiar(d.id)}
              aria-current={pantalla === d.id ? 'page' : undefined}
              className={cn(
                'flex-1 flex flex-col items-center justify-center gap-0.5 h-14 rounded-2xl active:scale-[0.94] transition-transform',
                pantalla === d.id ? 'text-marca-600 dark:text-marca-500' : 'txt-3',
              )}
            >
              <Icono nombre={d.icono} size={23} />
              <span className="text-[0.6875rem] leading-none font-medium">{d.etiqueta}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
