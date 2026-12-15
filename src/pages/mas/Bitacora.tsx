/**
 * Bitácora (solo el dueño): quién hizo qué y cuándo.
 */

import { useEffect, useState } from 'react';
import type { EntradaBitacora } from '@shared/tipos';
import { get } from '../../api/client.ts';
import { useApp } from '../../store/app.tsx';
import { Cargando, ErrorCarga, PuntoLibro } from '../../components/comunes.tsx';
import { Avatar, Boton, Tarjeta } from '../../components/ui/base.tsx';
import { Subencabezado } from '../Mas.tsx';

const hora = (t: number) => new Date(t).toLocaleString('es-PA', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Panama',
});

export function Bitacora({ alVolver }: { alVolver: () => void }) {
  const { persona, libro, version } = useApp();
  const [entradas, setEntradas] = useState<EntradaBitacora[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hayMas, setHayMas] = useState(false);

  useEffect(() => {
    get<{ entradas: EntradaBitacora[] }>('/api/bitacora')
      .then((r) => { setEntradas(r.entradas); setHayMas(r.entradas.length === 100); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Error'));
  }, [version]);

  async function mas() {
    const ultimo = entradas?.[entradas.length - 1];
    if (!ultimo) return;
    const r = await get<{ entradas: EntradaBitacora[] }>(`/api/bitacora?antes=${ultimo.id}`);
    setEntradas((xs) => [...(xs ?? []), ...r.entradas]);
    setHayMas(r.entradas.length === 100);
  }

  return (
    <div>
      <Subencabezado titulo="Bitácora" alVolver={alVolver} />
      {error && <ErrorCarga texto={error} />}
      {!entradas && !error && <Cargando />}
      {entradas && (
        <Tarjeta className="py-1 px-4">
          <div className="divide-y divide-[var(--borde)]">
            {entradas.map((e) => {
              const p = persona(e.memberId);
              const l = libro(e.libroId);
              return (
                <div key={e.id} className="flex gap-3 py-2.5">
                  <Avatar nombre={p?.nombre ?? '?'} color={p?.color ?? '#9ca3af'} size={30} />
                  <div className="flex-1 min-w-0">
                    <p className="t-fila txt">{e.detalle}</p>
                    <p className="t-nota txt-3 flex items-center gap-1.5">
                      {p?.nombre ?? 'Sistema'} · {hora(e.creadoEn)}
                      {l && <><span>·</span><PuntoLibro libro={l} size={7} /> {l.nombre}</>}
                    </p>
                  </div>
                </div>
              );
            })}
            {entradas.length === 0 && <p className="t-fila txt-3 py-4 text-center">Todavía no hay nada.</p>}
          </div>
        </Tarjeta>
      )}
      {hayMas && <Boton variante="secundario" className="w-full mt-3" onClick={() => void mas()}>Ver más</Boton>}
    </div>
  );
}
