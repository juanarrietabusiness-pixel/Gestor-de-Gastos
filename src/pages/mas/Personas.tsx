/**
 * Personas y permisos (solo el dueño): quién entra a la app y qué cuentas ve.
 * La otra persona registra y ve solo las cuentas que tenga marcadas.
 */

import { useState } from 'react';
import type { Persona } from '@shared/tipos';
import { api, put } from '../../api/client.ts';
import { useApp } from '../../store/app.tsx';
import { PuntoLibro } from '../../components/comunes.tsx';
import { Avatar, Boton, Campo, Icono, Tarjeta } from '../../components/ui/base.tsx';
import { cn } from '../../lib/utils.ts';
import { Subencabezado } from '../Mas.tsx';

export function Personas({ alVolver }: { alVolver: () => void }) {
  const { base } = useApp();
  const personas = base?.personas ?? [];
  return (
    <div>
      <Subencabezado titulo="Personas y permisos" alVolver={alVolver} />
      <div className="space-y-3 mb-6">
        {personas.map((p) => <TarjetaPersona key={p.id} persona={p} />)}
      </div>
      {personas.length < 2 && <Invitar />}
    </div>
  );
}

function TarjetaPersona({ persona }: { persona: Persona }) {
  const { libros, avisar, recargarBase } = useApp();
  const esDueno = persona.rol === 'dueno';

  async function alternar(libroId: string) {
    const nuevos = persona.libros.includes(libroId) ? persona.libros.filter((x) => x !== libroId) : [...persona.libros, libroId];
    try {
      await put(`/api/permisos/${persona.id}`, { libros: nuevos });
      await recargarBase();
      avisar('Permisos guardados');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  return (
    <Tarjeta className="p-4">
      <div className="flex items-center gap-3 mb-3">
        <Avatar nombre={persona.nombre} color={persona.color} size={40} />
        <div className="flex-1 min-w-0">
          <p className="t-fila font-semibold txt">{persona.nombre}</p>
          <p className="t-nota txt-3 truncate">{persona.email}</p>
        </div>
        <span className="t-nota font-semibold rounded-full px-2.5 py-1 superficie-2 txt-2">{esDueno ? 'Dueño' : 'Registra'}</span>
      </div>
      {esDueno ? (
        <p className="t-nota txt-2">Ve todas las cuentas, cierra los meses y ve la bitácora.</p>
      ) : (
        <>
          <p className="t-nota txt-2 mb-2">Cuentas que ve y donde puede registrar:</p>
          <div className="space-y-1.5">
            {libros.map((l) => {
              const ve = persona.libros.includes(l.id);
              return (
                <button
                  key={l.id}
                  onClick={() => void alternar(l.id)}
                  className={cn('w-full flex items-center gap-3 rounded-2xl px-3.5 min-h-11 border', ve ? 'border-marca-500 bg-marca-600/8' : 'borde superficie-2')}
                >
                  <PuntoLibro libro={l} size={10} />
                  <span className="t-fila txt flex-1 text-left">{l.nombre}</span>
                  <Icono nombre={ve ? 'circle-check' : 'circle'} size={20} className={ve ? 'text-marca-600' : 'txt-3'} />
                </button>
              );
            })}
          </div>
          <p className="t-nota txt-3 mt-2">Puede corregir lo suyo, pero no borrar lo de otros ni cerrar meses.</p>
        </>
      )}
    </Tarjeta>
  );
}

function Invitar() {
  const { libros, avisar, recargarBase } = useApp();
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [elegidos, setElegidos] = useState<string[]>(
    () => libros.filter((l) => /:(babycaleb|hogar)$/.test(l.id)).map((l) => l.id),
  );
  const [enviando, setEnviando] = useState(false);
  const valido = nombre.trim() && /\S+@\S+\.\S+/.test(email) && pass.length >= 8;

  async function invitar() {
    setEnviando(true);
    try {
      await api.invitar({ email: email.trim().toLowerCase(), password: pass, displayName: nombre.trim(), libros: elegidos });
      await recargarBase();
      avisar(`${nombre.trim()} ya puede entrar con su email y esa contraseña`);
      setNombre(''); setEmail(''); setPass('');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo invitar', 'error');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tarjeta className="p-4">
      <h2 className="t-seccion font-semibold txt mb-1">Sumar a tu esposa</h2>
      <p className="t-nota txt-2 mb-4">Crea su usuario aquí y dile su email y contraseña. Después la puede cambiar en Más → Mi usuario.</p>
      <div className="space-y-3">
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" />
        <Campo etiqueta="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder="su@email.com" />
        <Campo etiqueta="Contraseña (mínimo 8)" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
        <div>
          <span className="block t-nota font-medium txt-2 mb-1.5">Cuentas que verá</span>
          <div className="flex flex-wrap gap-2">
            {libros.map((l) => {
              const si = elegidos.includes(l.id);
              return (
                <button
                  key={l.id}
                  onClick={() => setElegidos((xs) => (si ? xs.filter((x) => x !== l.id) : [...xs, l.id]))}
                  className={cn('inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-full t-fila border', si ? 'border-marca-500 bg-marca-600/10 txt' : 'borde txt-2')}
                >
                  <PuntoLibro libro={l} /> {l.nombre}
                  {si && <Icono nombre="check" size={14} />}
                </button>
              );
            })}
          </div>
        </div>
        <Boton className="w-full min-h-12" disabled={!valido || enviando} onClick={() => void invitar()}>
          <Icono nombre="user-plus" size={18} /> Crear su usuario
        </Boton>
      </div>
    </Tarjeta>
  );
}
