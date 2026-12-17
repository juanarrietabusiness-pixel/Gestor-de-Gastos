/**
 * La app: cuatro lugares abajo (Inicio, Movimientos, Resumen, Más), el botón +
 * para registrar y los avisos. "Atrás" del teléfono cierra lo abierto o vuelve
 * a la pantalla anterior, en vez de salir de la app.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Movimiento, Traspaso } from '@shared/tipos';
import { hoyPanama, moverMes, periodoDe } from '@shared/quincena';
import { useApp } from './store/app.tsx';
import { Marco, type Pantalla } from './components/Marco.tsx';
import { Registro, type Prellenado } from './components/Registro.tsx';
import { Acceso } from './pages/Acceso.tsx';
import { Inicio } from './pages/Inicio.tsx';
import { Movimientos } from './pages/Movimientos.tsx';
import { Resumen } from './pages/Resumen.tsx';
import { Mas, Subencabezado, type Seccion } from './pages/Mas.tsx';
import { PagosFijos } from './pages/mas/PagosFijos.tsx';
import { Deudas } from './pages/mas/Deudas.tsx';
import { Libros } from './pages/mas/Libros.tsx';
import { Personas } from './pages/mas/Personas.tsx';
import { Claude } from './pages/mas/Claude.tsx';
import { Bitacora } from './pages/mas/Bitacora.tsx';
import { Renta } from './pages/mas/Renta.tsx';
import { Cuenta } from './pages/mas/Cuenta.tsx';
import { Consejero } from './pages/Consejero.tsx';
import { HojaCuenta } from './components/HojaCuenta.tsx';
import { cn } from './lib/utils.ts';

interface Lugar { pantalla: Pantalla; seccion: Seccion | null }

export default function App() {
  const { cargando, base, aviso, cerrarAviso } = useApp();

  if (cargando) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 rounded-full border-2 border-marca-500 border-t-transparent animate-spin" />
        <p className="t-fila txt-3">Cargando…</p>
      </div>
    );
  }

  return (
    <>
      {base ? <Dentro /> : <Acceso />}
      {aviso && (
        <div
          key={aviso.id}
          role="status"
          className={cn(
            'fixed top-3 inset-x-3 md:left-1/2 md:-translate-x-1/2 md:inset-x-auto md:w-[26rem] z-[60] safe-top',
            'rounded-2xl pl-4 pr-2 py-2 t-fila font-medium shadow-lg flex items-center gap-2 min-h-12',
            'animate-[bajar_.2s_ease-out]',
            aviso.tipo === 'ok' ? 'bg-marca-600 text-white' : 'bg-red-600 text-white',
          )}
        >
          <span className="flex-1">{aviso.texto}</span>
          {aviso.deshacer && (
            <button
              onClick={() => { aviso.deshacer?.(); cerrarAviso(); }}
              className="shrink-0 min-h-9 px-3 rounded-xl bg-white/20 font-semibold active:bg-white/30"
            >
              Deshacer
            </button>
          )}
          <style>{`@keyframes bajar { from { transform: translateY(-120%); opacity: 0 } to { transform: translateY(0); opacity: 1 } }`}</style>
        </div>
      )}
    </>
  );
}

function Dentro() {
  const [lugar, setLugar] = useState<Lugar>({ pantalla: 'inicio', seccion: null });
  const [registro, setRegistro] = useState<{
    editando: Movimiento | null; traspaso?: Traspaso | null; prellenado: Prellenado | null;
  } | null>(null);
  const [cierrePedido, setCierrePedido] = useState(false);
  const [nuevaCuenta, setNuevaCuenta] = useState(false);
  const { setPeriodo, setLibroActivo } = useApp();
  const lugarRef = useRef(lugar);
  lugarRef.current = lugar;

  // Historial del navegador: cada cambio de lugar es una entrada, así "atrás" funciona.
  const ir = useCallback((nuevo: Lugar) => {
    const actual = lugarRef.current;
    if (actual.pantalla === nuevo.pantalla && actual.seccion === nuevo.seccion) return;
    history.pushState(nuevo, '');
    setLugar(nuevo);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    history.replaceState(lugarRef.current, '');
    const alVolver = (e: PopStateEvent) => {
      const destino = (e.state as Lugar | null) ?? { pantalla: 'inicio', seccion: null };
      setRegistro(null);
      setLugar(destino);
    };
    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, []);

  const volverAMas = () => (history.state?.seccion ? history.back() : ir({ pantalla: 'mas', seccion: null }));
  const abrirSeccion = (s: Seccion) => ir({ pantalla: 'mas', seccion: s });
  const editar = (m: Movimiento) => setRegistro({ editando: m, prellenado: null });
  const editarTraspaso = (t: Traspaso) => setRegistro({ editando: null, traspaso: t, prellenado: null });

  const irDesdeInicio = (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => {
    if (destino === 'pagos') return abrirSeccion('pagos');
    if (destino === 'cierre') {
      setPeriodo(moverMes(periodoDe(hoyPanama()), -1));
      setCierrePedido(true);
      return ir({ pantalla: 'resumen', seccion: null });
    }
    ir({ pantalla: destino, seccion: null });
  };

  let contenido;
  if (lugar.pantalla === 'inicio') contenido = <Inicio alEditar={editar} alEditarTraspaso={editarTraspaso} alIr={irDesdeInicio} alNuevaCuenta={() => setNuevaCuenta(true)} />;
  else if (lugar.pantalla === 'movimientos') contenido = <Movimientos alEditar={editar} alEditarTraspaso={editarTraspaso} />;
  else if (lugar.pantalla === 'resumen') {
    contenido = (
      <Resumen
        alIr={() => abrirSeccion('renta')}
        cierreAbierto={cierrePedido}
        alCerrarCierre={() => setCierrePedido(false)}
      />
    );
  } else {
    switch (lugar.seccion) {
      case 'pagos': contenido = <PagosFijos alVolver={volverAMas} />; break;
      case 'deudas': contenido = <Deudas alVolver={volverAMas} />; break;
      case 'renta': contenido = <Renta alVolver={volverAMas} />; break;
      case 'claude': contenido = <Claude alVolver={volverAMas} />; break;
      case 'libros': contenido = <Libros alVolver={volverAMas} alNuevaCuenta={() => setNuevaCuenta(true)} />; break;
      case 'personas': contenido = <Personas alVolver={volverAMas} />; break;
      case 'bitacora': contenido = <Bitacora alVolver={volverAMas} />; break;
      case 'cuenta': contenido = <Cuenta alVolver={volverAMas} />; break;
      case 'consejero':
        contenido = <><Subencabezado titulo="Consejero" alVolver={volverAMas} /><Consejero /></>;
        break;
      default: contenido = <Mas alAbrir={abrirSeccion} />;
    }
  }

  return (
    <>
      <Marco
        pantalla={lugar.pantalla}
        alCambiar={(p) => ir({ pantalla: p, seccion: null })}
        alRegistrar={() => setRegistro({ editando: null, prellenado: null })}
        alNuevaCuenta={() => setNuevaCuenta(true)}
        amplio={lugar.pantalla !== 'mas' || lugar.seccion === null}
      >
        {contenido}
      </Marco>
      <HojaCuenta abierta={nuevaCuenta} alCerrar={() => setNuevaCuenta(false)} alCrear={() => setLibroActivo(null)} />
      <Registro
        abierto={registro !== null}
        alCerrar={() => setRegistro(null)}
        editando={registro?.editando ?? null}
        editandoTraspaso={registro?.traspaso ?? null}
        prellenado={registro?.prellenado ?? null}
      />
    </>
  );
}
