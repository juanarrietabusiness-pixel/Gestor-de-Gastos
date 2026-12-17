/**
 * Mi usuario: cambiar la contraseña y salir.
 */

import { useState } from 'react';
import { api } from '../../api/client.ts';
import { useApp } from '../../store/app.tsx';
import { Avatar, Boton, Campo, Icono, Tarjeta } from '../../components/ui/base.tsx';
import { Subencabezado } from '../Mas.tsx';

export function Cuenta({ alVolver }: { alVolver: () => void }) {
  const { base, salir, avisar } = useApp();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [enviando, setEnviando] = useState(false);
  const yo = base?.yo;

  async function cambiar() {
    if (!yo) return;
    setEnviando(true);
    try {
      await api.cambiarPassword(yo.email, actual, nueva);
      avisar('Contraseña cambiada');
      setActual(''); setNueva('');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cambiar', 'error');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div>
      <Subencabezado titulo="Mi usuario" alVolver={alVolver} />
      {yo && (
        <Tarjeta className="p-4 mb-4 flex items-center gap-3">
          <Avatar nombre={yo.nombre} color={yo.color} size={44} />
          <div className="min-w-0">
            <p className="t-fila font-semibold txt">{yo.nombre}</p>
            <p className="t-nota txt-3 truncate">{yo.email}</p>
          </div>
        </Tarjeta>
      )}
      <Tarjeta className="p-4 mb-4">
        <p className="t-fila font-semibold txt mb-3">Cambiar contraseña</p>
        <div className="space-y-3">
          <Campo etiqueta="Contraseña actual" type="password" value={actual} onChange={(e) => setActual(e.target.value)} autoComplete="current-password" />
          <Campo etiqueta="Nueva (mínimo 8)" type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} autoComplete="new-password" />
          <Boton className="w-full" disabled={!actual || nueva.length < 8 || enviando} onClick={() => void cambiar()}>Cambiar</Boton>
        </div>
      </Tarjeta>
      <Boton variante="secundario" className="w-full" onClick={() => void salir()}>
        <Icono nombre="log-out" size={17} /> Salir de este teléfono
      </Boton>
      <p className="t-nota txt-3 text-center mt-4">El tema claro u oscuro sigue al del teléfono.</p>
    </div>
  );
}
