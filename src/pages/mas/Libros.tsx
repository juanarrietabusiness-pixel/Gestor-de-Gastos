/**
 * Cuentas y categorías: las categorías de cada cuenta (por grupo y con su marca
 * de deducible), los clientes o productos, y el diezmo de cada cuenta.
 */

import { useState } from 'react';
import { GRUPOS_GASTO, GRUPO_INGRESO, type Categoria, type Fuente, type Libro, type Tipo, type TipoFuente } from '@shared/tipos';
import { post, put } from '../../api/client.ts';
import { useApp } from '../../store/app.tsx';
import { ChipsLibro, DeQuienEs, PuntoLibro, Segmentado } from '../../components/comunes.tsx';
import { Boton, Campo, Hoja, Icono, Selector, SelectorIcono, Tarjeta } from '../../components/ui/base.tsx';
import { cn } from '../../lib/utils.ts';
import { Subencabezado } from '../Mas.tsx';

const TIPO_FUENTE: Record<TipoFuente, string> = { cliente: 'Cliente', producto: 'Producto', negocio: 'Negocio' };

export function Libros({ alVolver, alNuevaCuenta }: { alVolver: () => void; alNuevaCuenta: () => void }) {
  const { libros, base, libro, esDueno } = useApp();
  const [libroId, setLibroId] = useState<string>(() => libros[0]?.id ?? '');
  const [categoria, setCategoria] = useState<Categoria | 'nueva' | null>(null);
  const [fuente, setFuente] = useState<Fuente | 'nueva' | null>(null);
  const [editandoLibro, setEditandoLibro] = useState(false);
  const [verArchivadas, setVerArchivadas] = useState(false);
  const l = libro(libroId);

  const categorias = (base?.categorias ?? []).filter((c) => c.libroId === libroId);
  const visibles = categorias.filter((c) => verArchivadas || !c.archivado);
  const grupos = [GRUPO_INGRESO, ...GRUPOS_GASTO]
    .map((g) => ({ grupo: g, lista: visibles.filter((c) => c.grupo === g) }))
    .filter((g) => g.lista.length > 0);
  const fuentes = (base?.fuentes ?? []).filter((f) => f.libroId === libroId && (verArchivadas || !f.archivado));

  return (
    <div>
      <Subencabezado
        titulo="Cuentas y categorías"
        alVolver={alVolver}
        accion={esDueno ? <Boton className="min-h-9 px-3" onClick={alNuevaCuenta}><Icono nombre="plus" size={16} /> Nueva cuenta</Boton> : undefined}
      />
      <ChipsLibro valor={libroId} alCambiar={(id) => id && setLibroId(id)} conTodos={false} className="mb-4" />

      {l && (
        <Tarjeta className="p-4 mb-5">
          <div className="flex items-center gap-2">
            <PuntoLibro libro={l} size={12} />
            <span className="t-seccion font-semibold txt flex-1">{l.nombre}</span>
            {esDueno && <Boton variante="secundario" className="min-h-9 px-3" onClick={() => setEditandoLibro(true)}>Cambiar</Boton>}
          </div>
          <p className="t-nota txt-2 mt-1">
            {l.tipo === 'ahorro' && <>{l.deLibroId ? `Ahorro de ${libro(l.deLibroId)?.nombre ?? 'un negocio'}` : 'Ahorro de nosotros'} · </>}
            {l.diezmoBase === null ? 'Sin diezmo al cerrar el mes' : `Diezmo ${l.diezmoBp / 100} % ${l.diezmoBase === 'capital' ? 'del saldo del banco' : 'de lo que entra'}`}
            {l.generosidadBp > 0 && ` · generosidad ${l.generosidadBp / 100} %`}
          </p>
        </Tarjeta>
      )}

      <div className="flex items-center justify-between px-1 mb-2">
        <h2 className="t-seccion font-semibold txt">Categorías</h2>
        <Boton className="min-h-9 px-3" onClick={() => setCategoria('nueva')}><Icono nombre="plus" size={16} /> Nueva</Boton>
      </div>
      {grupos.map((g) => (
        <section key={g.grupo} className="mb-4">
          <h3 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">{g.grupo}</h3>
          <Tarjeta className="py-1 px-4">
            <div className="divide-y divide-[var(--borde)]">
              {g.lista.map((c) => (
                <button key={c.id} onClick={() => setCategoria(c)} className={cn('w-full flex items-center gap-3 py-2.5 text-left active:opacity-60', c.archivado && 'opacity-50')}>
                  <div className="ficha w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ ['--c' as string]: l?.color ?? '#6b7280' }}>
                    <Icono nombre={c.icono} size={17} />
                  </div>
                  <span className="t-fila txt flex-1 truncate">{c.nombre}{c.archivado ? ' (archivada)' : ''}</span>
                  {c.deducible && (
                    <span className="t-nota font-semibold rounded-full px-2 py-0.5 bg-marca-600/12 text-marca-700 dark:text-marca-100">deducible</span>
                  )}
                  <Icono nombre="chevron-right" size={16} className="txt-3" />
                </button>
              ))}
            </div>
          </Tarjeta>
        </section>
      ))}

      <div className="flex items-center justify-between px-1 mb-2 mt-6">
        <h2 className="t-seccion font-semibold txt">Clientes y productos</h2>
        <Boton className="min-h-9 px-3" onClick={() => setFuente('nueva')}><Icono nombre="plus" size={16} /> Nuevo</Boton>
      </div>
      <p className="t-nota txt-3 px-1 mb-2">Sirven para saber de dónde entra cada ingreso.</p>
      {fuentes.length > 0 && (
        <Tarjeta className="py-1 px-4 mb-4">
          <div className="divide-y divide-[var(--borde)]">
            {fuentes.map((f) => (
              <button key={f.id} onClick={() => setFuente(f)} className={cn('w-full flex items-center gap-3 py-2.5 text-left active:opacity-60', f.archivado && 'opacity-50')}>
                <span className="t-fila txt flex-1 truncate">{f.nombre}</span>
                <span className="t-nota txt-3">{TIPO_FUENTE[f.tipo]}</span>
              </button>
            ))}
          </div>
        </Tarjeta>
      )}

      <button onClick={() => setVerArchivadas((v) => !v)} className="t-fila text-marca-600 dark:text-marca-500 font-medium px-1 min-h-10">
        {verArchivadas ? 'Ocultar archivadas' : 'Ver también las archivadas'}
      </button>

      {l && <EditorCategoria abierto={categoria !== null} categoria={categoria === 'nueva' ? null : categoria} libro={l} alCerrar={() => setCategoria(null)} />}
      {l && <EditorFuente abierto={fuente !== null} fuente={fuente === 'nueva' ? null : fuente} libro={l} alCerrar={() => setFuente(null)} />}
      {l && editandoLibro && <EditorLibro libro={l} alCerrar={() => setEditandoLibro(false)} />}
    </div>
  );
}

function EditorCategoria({ abierto, categoria, libro, alCerrar }: {
  abierto: boolean; categoria: Categoria | null; libro: Libro; alCerrar: () => void;
}) {
  const { esDueno, avisar, recargarBase } = useApp();
  const [para, setPara] = useState<string | null>(null);
  const [tipo, setTipo] = useState<Tipo>('gasto');
  const [nombre, setNombre] = useState('');
  const [grupo, setGrupo] = useState<string>('Gastos variables');
  const [icono, setIcono] = useState('tag');
  const [deducible, setDeducible] = useState(false);

  const clave = abierto ? (categoria?.id ?? 'nueva') : null;
  if (clave !== para) {
    setPara(clave);
    if (clave) {
      setTipo(categoria?.tipo ?? 'gasto');
      setNombre(categoria?.nombre ?? '');
      setGrupo(categoria?.grupo ?? 'Gastos variables');
      setIcono(categoria?.icono ?? 'tag');
      setDeducible(categoria?.deducible ?? false);
    }
  }
  if (!abierto) return null;

  async function guardar(archivado?: boolean) {
    try {
      if (categoria) {
        await put(`/api/categorias/${categoria.id}`, { nombre: nombre.trim(), grupo, icono, deducible, archivado: archivado ?? categoria.archivado });
      } else {
        await post('/api/categorias', { libroId: libro.id, tipo, nombre: nombre.trim(), grupo, icono, deducible });
      }
      await recargarBase();
      avisar(archivado ? 'Categoría archivada' : 'Guardado');
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    }
  }

  return (
    <Hoja
      abierta
      alCerrar={alCerrar}
      titulo={categoria ? categoria.nombre : `Nueva categoría en ${libro.nombre}`}
      pie={<Boton className="w-full min-h-12" disabled={!nombre.trim()} onClick={() => void guardar()}>Guardar</Boton>}
    >
      <div className="space-y-4">
        {!categoria && (
          <Segmentado<Tipo> opciones={[{ valor: 'gasto', etiqueta: 'Gasto' }, { valor: 'ingreso', etiqueta: 'Ingreso' }]} valor={tipo} alCambiar={setTipo} />
        )}
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} />
        {tipo === 'gasto' && (
          <Selector etiqueta="Grupo" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            {GRUPOS_GASTO.map((g) => <option key={g} value={g}>{g}</option>)}
          </Selector>
        )}
        {tipo === 'gasto' && (
          <label className={cn('flex items-center gap-3 superficie-2 rounded-2xl px-3.5 min-h-12', !esDueno && 'opacity-60')}>
            <input type="checkbox" checked={deducible} disabled={!esDueno} onChange={(e) => setDeducible(e.target.checked)} className="w-5 h-5 accent-[var(--color-marca-600)]" />
            <span className="t-fila txt flex-1">Deducible de la renta</span>
            {!esDueno && <span className="t-nota txt-3">lo decide Juan</span>}
          </label>
        )}
        <div>
          <span className="block t-nota font-medium txt-2 mb-1.5">Icono</span>
          <SelectorIcono valor={icono} alElegir={setIcono} color={libro.color} />
        </div>
        {categoria && (
          <Boton variante="secundario" className="w-full" onClick={() => void guardar(!categoria.archivado)}>
            <Icono nombre="archive" size={16} /> {categoria.archivado ? 'Volver a usarla' : 'Archivar (ya no se usa)'}
          </Boton>
        )}
      </div>
    </Hoja>
  );
}

function EditorFuente({ abierto, fuente, libro, alCerrar }: {
  abierto: boolean; fuente: Fuente | null; libro: Libro; alCerrar: () => void;
}) {
  const { avisar, recargarBase } = useApp();
  const [para, setPara] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState<TipoFuente>('cliente');
  const clave = abierto ? (fuente?.id ?? 'nueva') : null;
  if (clave !== para) {
    setPara(clave);
    if (clave) { setNombre(fuente?.nombre ?? ''); setTipo(fuente?.tipo ?? (libro.tipo === 'hogar' ? 'negocio' : 'cliente')); }
  }
  if (!abierto) return null;

  async function guardar(archivado?: boolean) {
    try {
      if (fuente) await put(`/api/fuentes/${fuente.id}`, { nombre: nombre.trim(), archivado: archivado ?? fuente.archivado });
      else await post('/api/fuentes', { libroId: libro.id, nombre: nombre.trim(), tipo });
      await recargarBase();
      avisar('Guardado');
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    }
  }

  return (
    <Hoja
      abierta
      alCerrar={alCerrar}
      titulo={fuente ? fuente.nombre : 'Nuevo cliente o producto'}
      pie={<Boton className="w-full min-h-12" disabled={!nombre.trim()} onClick={() => void guardar()}>Guardar</Boton>}
    >
      <div className="space-y-4">
        {!fuente && (
          <Segmentado<TipoFuente>
            opciones={[{ valor: 'cliente', etiqueta: 'Cliente' }, { valor: 'producto', etiqueta: 'Producto' }, { valor: 'negocio', etiqueta: 'Negocio' }]}
            valor={tipo}
            alCambiar={setTipo}
          />
        )}
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} />
        {fuente && (
          <Boton variante="secundario" className="w-full" onClick={() => void guardar(!fuente.archivado)}>
            <Icono nombre="archive" size={16} /> {fuente.archivado ? 'Volver a usarlo' : 'Archivar'}
          </Boton>
        )}
      </div>
    </Hoja>
  );
}

function EditorLibro({ libro, alCerrar }: { libro: Libro; alCerrar: () => void }) {
  const { avisar, recargarBase } = useApp();
  const [nombre, setNombre] = useState(libro.nombre);
  const [base, setBase] = useState<string>(libro.diezmoBase ?? '');
  const [diezmo, setDiezmo] = useState(String(libro.diezmoBp / 100));
  const [generosidad, setGenerosidad] = useState(String(libro.generosidadBp / 100));
  const [deLibroId, setDeLibroId] = useState<string | null>(libro.deLibroId ?? null);

  async function guardar() {
    try {
      await put(`/api/libros/${libro.id}`, {
        nombre: nombre.trim(), tipo: libro.tipo, color: libro.color, icono: libro.icono,
        diezmoBase: base || null,
        diezmoBp: Math.round(Number(diezmo.replace(',', '.')) * 100) || 0,
        generosidadBp: Math.round(Number(generosidad.replace(',', '.')) * 100) || 0,
        archivado: libro.archivado,
        deLibroId: libro.tipo === 'ahorro' ? deLibroId : null,
      });
      await recargarBase();
      avisar('Cuenta guardada');
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    }
  }

  return (
    <Hoja abierta alCerrar={alCerrar} titulo={libro.nombre} pie={<Boton className="w-full min-h-12" disabled={!nombre.trim()} onClick={() => void guardar()}>Guardar</Boton>}>
      <div className="space-y-4">
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} />
        {libro.tipo === 'ahorro' && <DeQuienEs valor={deLibroId} alCambiar={setDeLibroId} excluir={libro.id} />}
        <Selector etiqueta="Diezmo al cerrar el mes" value={base} onChange={(e) => setBase(e.target.value)}>
          <option value="">Sin diezmo</option>
          <option value="ingresos">Sobre lo que entra</option>
          <option value="capital">Sobre el saldo del banco</option>
        </Selector>
        {base && <Campo etiqueta="Porcentaje del diezmo" inputMode="decimal" value={diezmo} onChange={(e) => setDiezmo(e.target.value)} />}
        <Campo etiqueta="Generosidad (% de lo que entra, 0 si no aplica)" inputMode="decimal" value={generosidad} onChange={(e) => setGenerosidad(e.target.value)} />
      </div>
    </Hoja>
  );
}
