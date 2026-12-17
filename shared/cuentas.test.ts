import { describe, expect, it } from 'vitest';
import { CASA, claseTraspaso, duenoDe, type CuentaDueno } from './cuentas.ts';

const bc: CuentaDueno = { id: 'bc', tipo: 'negocio', deLibroId: null };
const ja: CuentaDueno = { id: 'ja', tipo: 'negocio', deLibroId: null };
const hogar: CuentaDueno = { id: 'h', tipo: 'hogar', deLibroId: null };
const ahorro: CuentaDueno = { id: 'a', tipo: 'ahorro', deLibroId: null };
const ahorroBc: CuentaDueno = { id: 'abc', tipo: 'ahorro', deLibroId: 'bc' };

describe('de quién es la plata', () => {
  it('un negocio es dueño de lo suyo; la casa y el ahorro personal son de los dueños', () => {
    expect(duenoDe(bc)).toBe('bc');
    expect(duenoDe(hogar)).toBe(CASA);
    expect(duenoDe(ahorro)).toBe(CASA);
    expect(duenoDe(ahorroBc)).toBe('bc');
  });

  it('solo un ahorro puede ser de un negocio', () => {
    expect(duenoDe({ id: 'h2', tipo: 'hogar', deLibroId: 'bc' })).toBe(CASA);
  });
});

describe('qué es mover plata', () => {
  it('dentro del mismo negocio es transferencia', () => {
    expect(claseTraspaso(bc, ahorroBc)).toBe('transferencia');
    expect(claseTraspaso(ahorroBc, bc)).toBe('transferencia');
  });

  it('entre cuentas de los dueños es transferencia', () => {
    expect(claseTraspaso(hogar, ahorro)).toBe('transferencia');
  });

  it('de un negocio (o su ahorro) a los dueños es retiro', () => {
    expect(claseTraspaso(bc, ahorro)).toBe('retiro');
    expect(claseTraspaso(bc, hogar)).toBe('retiro');
    expect(claseTraspaso(ahorroBc, ahorro)).toBe('retiro');
  });

  it('de los dueños a un negocio es aporte', () => {
    expect(claseTraspaso(ahorro, bc)).toBe('aporte');
    expect(claseTraspaso(hogar, ahorroBc)).toBe('aporte');
  });

  it('de un negocio a otro', () => {
    expect(claseTraspaso(ja, bc)).toBe('entre_negocios');
    expect(claseTraspaso(ja, ahorroBc)).toBe('entre_negocios');
  });
});
