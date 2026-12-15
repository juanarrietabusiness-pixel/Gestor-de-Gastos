import { describe, expect, it } from 'vitest';
import {
  diasDelMes, fechaDelDia, hoyPanama, moverMes, pagosDelPeriodo, porcentaje, quincenaDe, rangoMes,
  type ReglaPago,
} from './quincena.ts';

const base: ReglaPago = {
  frecuencia: 'mensual', monto: 2800, dia: 5, mes: null, desde: '2026-12', hasta: null, activo: true,
};

describe('meses', () => {
  it('mueve meses cruzando el año', () => {
    expect(moverMes('2026-12', 1)).toBe('2027-01');
    expect(moverMes('2027-01', -1)).toBe('2026-12');
    expect(moverMes('2026-08', -20)).toBe('2024-12');
  });

  it('sabe cuántos días tiene cada mes', () => {
    expect(diasDelMes('2027-02')).toBe(28);
    expect(diasDelMes('2028-02')).toBe(29);
    expect(diasDelMes('2026-12')).toBe(31);
  });

  it('el día 30 en febrero cae el último día', () => {
    expect(fechaDelDia('2027-02', 30)).toBe('2027-02-28');
    expect(fechaDelDia('2026-12', 30)).toBe('2026-12-30');
  });

  it('rango del mes', () => {
    expect(rangoMes('2026-12')).toEqual({ desde: '2026-12-01', hasta: '2027-01-01' });
  });

  it('quincena de una fecha', () => {
    expect(quincenaDe('2026-12-15')).toBe(1);
    expect(quincenaDe('2026-12-16')).toBe(2);
  });

  it('hoy en Panamá va 5 horas detrás de UTC', () => {
    // 16 dic 03:00 UTC = 15 dic 22:00 en Panamá
    expect(hoyPanama(Date.UTC(2026, 11, 16, 3, 0))).toBe('2026-12-15');
  });
});

describe('pagos de un mes', () => {
  it('mensual: uno el día elegido', () => {
    expect(pagosDelPeriodo(base, '2026-12')).toEqual([{ quincena: 0, fecha: '2026-12-05', monto: 2800 }]);
  });

  it('por quincena: el 15 y el 30, partido en dos', () => {
    const r = { ...base, frecuencia: 'quincenal' as const, monto: 120000 };
    expect(pagosDelPeriodo(r, '2026-12')).toEqual([
      { quincena: 1, fecha: '2026-12-15', monto: 60000 },
      { quincena: 2, fecha: '2026-12-30', monto: 60000 },
    ]);
  });

  it('por quincena con centavo impar: el centavo va en la primera', () => {
    const r = { ...base, frecuencia: 'quincenal' as const, monto: 101 };
    expect(pagosDelPeriodo(r, '2026-12').map((p) => p.monto)).toEqual([51, 50]);
  });

  it('anual: solo en su mes', () => {
    const r = { ...base, frecuencia: 'anual' as const, monto: 1200, mes: 3, dia: 10 };
    expect(pagosDelPeriodo(r, '2027-02')).toEqual([]);
    expect(pagosDelPeriodo(r, '2027-03')).toEqual([{ quincena: 0, fecha: '2027-03-10', monto: 1200 }]);
  });

  it('respeta desde, hasta, pausa y monto cero', () => {
    expect(pagosDelPeriodo(base, '2026-11')).toEqual([]);
    expect(pagosDelPeriodo({ ...base, hasta: '2026-12' }, '2027-01')).toEqual([]);
    expect(pagosDelPeriodo({ ...base, activo: false }, '2026-12')).toEqual([]);
    expect(pagosDelPeriodo({ ...base, monto: 0 }, '2026-12')).toEqual([]);
  });
});

describe('porcentajes', () => {
  it('diezmo 12 % de 700 = 84; generosidad 1 % = 7', () => {
    expect(porcentaje(70000, 1200)).toBe(8400);
    expect(porcentaje(70000, 100)).toBe(700);
  });
  it('diezmo del capital de Baby Caleb: 12 % de 1,230 = 147.60', () => {
    expect(porcentaje(123000, 1200)).toBe(14760);
  });
});
