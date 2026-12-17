/**
 * Nueva cuenta: un negocio, la casa, o una cuenta de ahorro.
 *
 * Si se anota cuánto hay hoy, entra al patrimonio de una vez (es un "ajustar
 * saldo de hoy" de la cuenta nueva).
 */

import { useState } from 'react';
import type { TipoLibro } from '@shared/tipos';
import { parseMonto } from '@shared/money';
import { post } from '../api/client.ts';
import { useApp } from '../store/app.tsx';
import { cn } from '../lib/utils.ts';
import { Boton, Campo, Ficha, Hoja, Icono, SelectorColor, SelectorIcono } from './ui/base.tsx';
import { DeQuienEs, dinero } from './comunes.tsx';

const TIPOS: { valor: TipoLibro; titulo: string; texto: string; icono: string; color: string }[] = [
  { valor: 'ahorro', titulo: 'Ahorro', texto: 'Plata guardada. Suma al patrimonio.', icono: 'piggy-bank', color: '#0ea5e9' },
  { valor: 'negocio', titulo: 'Negocio', texto: 'Entra y sale plata de un trabajo.', icono: 'briefcase', color: '#8b5cf6' },
  { valor: 'hogar', titulo: 'Casa', texto: 'Los gastos de la familia.', icono: 'house', color: '#14b8a6' },
];

export function HojaCuenta({ abierta, alCerrar, alCrear }: {
  abierta: boolean; alCerrar: () => void; alCrear?: (id: string) => void;
}) {
  const { avisar, recargarBase, tocar, libro } = useApp();
  const [tipo, setTipo] = useState<TipoLibro>('ahorro');
  const [nombre, setNombre] = useState('');
  const [color, setColor] = useState(TIPOS[0].color);
  const [icono, setIcono] = useState(TIPOS[0].icono);
  const [saldo, setSaldo] = useState('');
  /** Solo para un ahorro: el negocio al que pertenece, o null si es de la casa. */
  const [deLibroId, setDeLibroId] = useState<string | null>(null);
  const [masOpciones, setMasOpciones] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [abiertaAntes, setAbiertaAntes] = useState(false);

  // Cada vez que se abre, empieza limpia.
  if (abierta !== abiertaAntes) {
    setAbiertaAntes(abierta);
    if (abierta) {
      setTipo('ahorro'); setNombre(''); setColor(TIPOS[0].color); setIcono(TIPOS[0].icono);
      setSaldo(''); setDeLibroId(null); setMasOpciones(false); setGuardando(false);
    }
  }

  const elegirTipo = (t: (typeof TIPOS)[number]) => { setTipo(t.valor); setColor(t.color); setIcono(t.icono); };
  const saldoC = saldo.trim() ? parseMonto(saldo) : null;
  const saldoMalo = saldo.trim() !== '' && saldoC === null;

  async function guardar() {
    setGuardando(true);
    try {
      const { id } = await post<{ id: string }>('/api/libros', {
        nombre: nombre.trim(), tipo, color, icono, diezmoBase: null, diezmoBp: 1200, generosidadBp: 0,
        deLibroId: tipo === 'ahorro' ? deLibroId : null,
      });
      if (saldoC !== null) await post('/api/ajustes', { saldos: { [id]: saldoC } });
      await recargarBase();
      tocar();
      const de = tipo === 'ahorro' && deLibroId ? ` (ahorro de ${libro(deLibroId)?.nombre ?? 'un negocio'})` : '';
      avisar(saldoC !== null ? `Cuenta ${nombre.trim()}${de} creada con ${dinero(saldoC)}` : `Cuenta ${nombre.trim()}${de} creada`);
      alCrear?.(id);
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo crear la cuenta', 'error');
      setGuardando(false);
    }
  }

  return (
    <Hoja
      abierta={abierta}
      alCerrar={alCerrar}
      titulo="Nueva cuenta"
      pie={(
        <Boton className="w-full min-h-12" disabled={!nombre.trim() || saldoMalo || guardando} onClick={() => void guardar()}>
          {guardando ? 'Creando…' : 'Crear cuenta'}
        </Boton>
      )}
    >
      <p className="t-nota font-semibold uppercase tracking-wide txt-3 mb-2">¿Qué es?</p>
      <div className="grid grid-cols-3 gap-2 mb-5">
        {TIPOS.map((t) => (
          <button
            key={t.valor}
            type="button"
            onClick={() => elegirTipo(t)}
            aria-pressed={tipo === t.valor}
            className={cn(
              'flex flex-col items-start rounded-2xl p-3 text-left border transition-all duration-100 active:scale-[0.97]',
              tipo === t.valor ? 'border-transparent shadow-sm' : 'borde superficie-2',
            )}
            style={tipo === t.valor ? { boxShadow: `0 0 0 2px ${t.color}`, background: `color-mix(in srgb, ${t.color} 10%, var(--superficie))` } : undefined}
          >
            <Ficha color={t.color} icono={t.icono} size={32} />
            <p className="t-fila font-semibold txt mt-2">{t.titulo}</p>
            <p className="t-nota txt-3 leading-snug">{t.texto}</p>
          </button>
        ))}
      </div>

      <div className="space-y-4">
        <Campo
          etiqueta="Nombre"
          placeholder={tipo === 'ahorro' ? (deLibroId ? `Ej.: Ahorro ${libro(deLibroId)?.nombre ?? ''}` : 'Ej.: Ahorro, Fondo de emergencia') : tipo === 'negocio' ? 'Ej.: Panaclaw' : 'Ej.: Casa de playa'}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={40}
          autoFocus
        />
        {tipo === 'ahorro' && <DeQuienEs valor={deLibroId} alCambiar={setDeLibroId} />}
        <div>
          <Campo
            etiqueta="¿Cuánto hay hoy? (opcional)"
            placeholder="$0.00"
            inputMode="decimal"
            value={saldo}
            onChange={(e) => setSaldo(e.target.value)}
          />
          <p className={cn('t-nota mt-1 px-0.5', saldoMalo ? 'text-red-500' : 'txt-3')}>
            {saldoMalo ? 'Escribe solo el número, por ejemplo 3500.' : 'Queda como saldo de hoy y suma al patrimonio.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMasOpciones((m) => !m)}
          className="flex items-center gap-2 t-fila font-medium text-marca-600 dark:text-marca-500 min-h-10"
        >
          <Ficha color={color} icono={icono} size={28} />
          {masOpciones ? 'Listo con el color' : 'Cambiar color e ícono'}
          <Icono nombre={masOpciones ? 'chevron-up' : 'chevron-down'} size={16} />
        </button>
        {masOpciones && (
          <div className="space-y-3">
            <SelectorColor valor={color} alElegir={setColor} />
            <SelectorIcono valor={icono} alElegir={setIcono} color={color} />
          </div>
        )}
      </div>
    </Hoja>
  );
}
