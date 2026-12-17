/**
 * Conectar con Claude: cada persona crea su propia clave y la pega en Claude.
 * Desde ahí puede registrar gastos, preguntar el resumen o marcar pagos.
 * La clave se muestra una sola vez; se guarda solo su huella.
 */

import { useState } from 'react';
import { del, post } from '../../api/client.ts';
import { useApp, useDatos } from '../../store/app.tsx';
import { Cargando, ErrorCarga } from '../../components/comunes.tsx';
import { Boton, Campo, Icono, Tarjeta } from '../../components/ui/base.tsx';
import { useConfirmar } from '../../components/ui/confirmar.tsx';
import { Subencabezado } from '../Mas.tsx';

interface Clave { prefijo: string; nombre: string; creadoEn: number; usadoEn: number | null }

const fecha = (t: number) => new Date(t).toLocaleDateString('es-PA', { day: 'numeric', month: 'short', year: 'numeric' });

export function Claude({ alVolver }: { alVolver: () => void }) {
  const { avisar, tocar, esDueno } = useApp();
  const confirmar = useConfirmar();
  const { datos, error, cargando } = useDatos<{ claves: Clave[] }>('/api/claves');
  const [nombre, setNombre] = useState('Claude');
  const [nueva, setNueva] = useState<string | null>(null);
  const url = nueva ? `${window.location.origin}/mcp/${nueva}` : '';

  async function crear() {
    try {
      const r = await post<{ clave: string }>('/api/claves', { nombre: nombre.trim() || 'Claude' });
      setNueva(r.clave);
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo crear', 'error');
    }
  }

  async function borrar(c: Clave) {
    if (!(await confirmar({ titulo: `¿Borrar la clave ${c.nombre}?`, detalle: 'Claude dejará de poder entrar con ella.', confirmar: 'Borrar', destructivo: true }))) return;
    try {
      await del(`/api/claves/${encodeURIComponent(c.prefijo)}`);
      avisar('Clave borrada');
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      avisar('Copiado');
    } catch {
      avisar('Mantén presionado el enlace para copiarlo', 'error');
    }
  }

  return (
    <div>
      <Subencabezado titulo="Conectar con Claude" alVolver={alVolver} />
      <Tarjeta className="p-4 mb-4">
        <p className="t-fila txt mb-2">Con esto puedes escribirle a Claude cosas como:</p>
        <ul className="t-fila txt-2 space-y-1 mb-1 list-disc pl-5">
          <li>«Gasté $12 en gasolina, Hogar»</li>
          <li>«¿Cómo vamos este mes?»</li>
          <li>«¿Qué pagos faltan esta quincena?» · «Ya pagué el alquiler»</li>
          {esDueno && <li>«Cierra noviembre: Juancito 580, Baby Caleb 1230, Hogar 0»</li>}
        </ul>
      </Tarjeta>

      {nueva ? (
        <Tarjeta className="p-4 mb-4 border-marca-500">
          <p className="t-fila font-semibold txt mb-1">Tu enlace para Claude</p>
          <p className="t-nota text-amber-600 dark:text-amber-500 mb-3">Cópialo ahora: por seguridad no se vuelve a mostrar. No lo compartas.</p>
          <div className="superficie-2 rounded-2xl px-3 py-2.5 t-nota txt font-mono break-all select-all mb-3">{url}</div>
          <Boton className="w-full mb-4" onClick={() => void copiar()}><Icono nombre="copy" size={16} /> Copiar enlace</Boton>
          <p className="t-fila font-semibold txt mb-1">Cómo pegarlo</p>
          <ol className="t-fila txt-2 space-y-1.5 list-decimal pl-5">
            <li>En Claude (web o app): <strong className="txt">Configuración → Conectores → Agregar conector personalizado</strong>.</li>
            <li>Nombre: <strong className="txt">Nuestras cuentas</strong>. URL: pega el enlace. Guarda.</li>
            <li>En un chat nuevo, activa el conector y escribe «¿cómo vamos este mes?».</li>
          </ol>
          <p className="t-nota txt-3 mt-3">En Claude Code: <span className="font-mono">claude mcp add --transport http cuentas &lt;enlace&gt;</span></p>
          <Boton variante="secundario" className="w-full mt-4" onClick={() => setNueva(null)}>Listo, ya lo copié</Boton>
        </Tarjeta>
      ) : (
        <Tarjeta className="p-4 mb-4">
          <p className="t-fila font-semibold txt mb-3">Crear una clave</p>
          <Campo etiqueta="Para qué es (para reconocerla)" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} />
          <Boton className="w-full mt-3" onClick={() => void crear()}><Icono nombre="key" size={16} /> Crear clave</Boton>
        </Tarjeta>
      )}

      <h2 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">Mis claves</h2>
      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {datos && datos.claves.length === 0 && <p className="t-fila txt-3 px-1">Todavía no tienes ninguna.</p>}
      {datos && datos.claves.length > 0 && (
        <Tarjeta className="py-1 px-4">
          <div className="divide-y divide-[var(--borde)]">
            {datos.claves.map((c) => (
              <div key={c.prefijo} className="flex items-center gap-3 py-2.5">
                <Icono nombre="key" size={17} className="txt-3" />
                <div className="flex-1 min-w-0">
                  <p className="t-fila txt truncate">{c.nombre} <span className="t-nota txt-3 font-mono">{c.prefijo}…</span></p>
                  <p className="t-nota txt-3">Creada {fecha(c.creadoEn)} · {c.usadoEn ? `usada ${fecha(c.usadoEn)}` : 'sin usar'}</p>
                </div>
                <button onClick={() => void borrar(c)} aria-label="Borrar clave" className="w-10 h-10 flex items-center justify-center txt-3">
                  <Icono nombre="trash-2" size={17} />
                </button>
              </div>
            ))}
          </div>
        </Tarjeta>
      )}
    </div>
  );
}
