/**
 * "Ajustar saldo de hoy": anotar lo que dice el banco de cada cuenta, sin
 * cerrar el mes. Desde ahí, "En el banco" suma solo lo que pase después.
 *
 * Los campos arrancan vacíos a propósito, igual que en el cierre: el número
 * tiene que salir del banco, no del cálculo. Se puede llenar uno solo.
 */

import { useMemo, useState } from 'react';
import { parseMonto } from '@shared/money';
import { fechaCorta, hoyPanama } from '@shared/quincena';
import type { AjusteSaldo, FilaResumen, Libro, Pago } from '@shared/tipos';
import { del, post } from '../api/client.ts';
import { useApp } from '../store/app.tsx';
import { useConfirmar } from './ui/confirmar.tsx';
import { Boton, Campo, Hoja, Icono } from './ui/base.tsx';
import { PuntoLibro, dinero } from './comunes.tsx';

export function HojaSaldo({ abierta, alCerrar, libros, filas, ajustes, pendientes }: {
  abierta: boolean;
  alCerrar: () => void;
  libros: Libro[];
  filas: FilaResumen[];
  ajustes: AjusteSaldo[];
  /** Pagos fijos con fecha de hoy o antes que siguen sin marcar. */
  pendientes: Pago[];
}) {
  const { avisar, tocar } = useApp();
  const confirmar = useConfirmar();
  const [saldos, setSaldos] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const hoy = hoyPanama();

  const valores = useMemo(() => {
    const v: Record<string, number> = {};
    for (const l of libros) {
      const c = parseMonto(saldos[l.id] ?? '');
      if (c !== null) v[l.id] = c;
    }
    return v;
  }, [libros, saldos]);
  const cuantos = Object.keys(valores).length;

  function cerrar() {
    setSaldos({});
    alCerrar();
  }

  async function guardar() {
    setEnviando(true);
    try {
      const r = await post<{ ajustes: AjusteSaldo[] }>('/api/ajustes', { saldos: valores });
      setSaldos({});
      alCerrar();
      tocar();
      avisar(cuantos === 1 ? 'Saldo de hoy guardado' : `Saldo de hoy guardado en ${cuantos} cuentas`, 'ok', () => {
        void Promise.all(r.ajustes.map((a) => del(`/api/ajustes/${a.id}`)))
          .then(() => { tocar(); avisar('Ajuste deshecho'); })
          .catch((e) => avisar(e instanceof Error ? e.message : 'No se pudo deshacer', 'error'));
      });
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    } finally {
      setEnviando(false);
    }
  }

  async function quitar(a: AjusteSaldo, nombre: string) {
    const ok = await confirmar({
      titulo: '¿Quitar este ajuste?',
      detalle: `${nombre}: ${dinero(a.saldo)} del ${fechaCorta(a.fecha)}. "En el banco" vuelve a calcularse como antes.`,
      confirmar: 'Quitar',
      destructivo: true,
    });
    if (ok !== true) return;
    try {
      await del(`/api/ajustes/${a.id}`);
      tocar();
      avisar('Ajuste quitado');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo quitar', 'error');
    }
  }

  const nombresPendientes = pendientes.slice(0, 3).map((p) => p.nombre).join(', ') + (pendientes.length > 3 ? '…' : '');

  return (
    <Hoja
      abierta={abierta}
      alCerrar={cerrar}
      titulo="Saldo de hoy en el banco"
      pie={
        <Boton className="w-full min-h-12" disabled={cuantos === 0 || enviando} onClick={() => void guardar()}>
          {enviando ? 'Guardando…' : 'Guardar saldo'}
        </Boton>
      }
    >
      <p className="t-fila txt-2 mb-4">
        Escribe lo que dice el banco hoy. Desde ahí la app suma lo que registren después. No cierra ni cambia ningún mes, y puedes llenar solo una cuenta.
      </p>

      {pendientes.length > 0 && (
        <div className="flex gap-2.5 rounded-2xl px-3.5 py-3 mb-4 bg-amber-500/12 border border-amber-500/30">
          <Icono nombre="triangle-alert" size={18} className="text-amber-600 dark:text-amber-500 shrink-0 mt-0.5" />
          <p className="t-nota txt">
            Hay {pendientes.length === 1 ? '1 pago fijo' : `${pendientes.length} pagos fijos`} de hasta hoy sin marcar ({nombresPendientes}).
            Si ya salieron o entraron al banco, márcalos <strong>Listo</strong> antes de ajustar, para no contarlos dos veces.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {libros.map((l) => {
          const f = filas.find((x) => x.libroId === l.id);
          const a = ajustes.find((x) => x.libroId === l.id);
          const escrito = valores[l.id];
          return (
            <div key={l.id} className="superficie-2 rounded-2xl p-3.5">
              <div className="flex items-center gap-2 mb-2">
                <PuntoLibro libro={l} size={10} />
                <span className="t-fila font-semibold txt flex-1">{l.nombre}</span>
                {f?.capital != null && <span className="t-nota txt-2">la app dice <strong className="txt">{dinero(f.capital)}</strong></span>}
              </div>
              <Campo
                etiqueta="Saldo en el banco hoy"
                inputMode="decimal"
                placeholder="Lo que dice el banco"
                value={saldos[l.id] ?? ''}
                onChange={(e) => setSaldos((s) => ({ ...s, [l.id]: e.target.value }))}
              />
              {escrito !== undefined && f?.capital != null && escrito !== f.capital && (
                <p className="t-nota txt-2 mt-1.5">
                  Diferencia: <strong className="txt">{escrito - f.capital > 0 ? '+' : '−'}{dinero(Math.abs(escrito - f.capital))}</strong>
                </p>
              )}
              {a && (
                <p className="t-nota txt-3 mt-1.5 flex items-center gap-2">
                  Último ajuste: {dinero(a.saldo)} {a.fecha === hoy ? 'hoy' : `el ${fechaCorta(a.fecha)}`}
                  <button type="button" onClick={() => void quitar(a, l.nombre)} className="font-semibold text-marca-600 dark:text-marca-500 min-h-8">
                    Quitar
                  </button>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Hoja>
  );
}
