import { describe, expect, it } from 'vitest';
import { crc32, crearXlsx, zip } from './xlsx';

const dec = new TextDecoder();

/** Lee un ZIP sin comprimir (el que arma zip()) y devuelve sus archivos. */
function leerZip(bytes: Uint8Array): Map<string, string> {
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let i = 0;
  while (vista.getUint32(i, true) === 0x04034b50) {
    const tam = vista.getUint32(i + 18, true);
    const largoNombre = vista.getUint16(i + 26, true);
    const nombre = dec.decode(bytes.subarray(i + 30, i + 30 + largoNombre));
    const datos = bytes.subarray(i + 30 + largoNombre, i + 30 + largoNombre + tam);
    expect(crc32(datos)).toBe(vista.getUint32(i + 14, true));
    out.set(nombre, dec.decode(datos));
    i += 30 + largoNombre + tam;
  }
  return out;
}

describe('xlsx', () => {
  it('crc32 da el valor de referencia', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('el zip termina con el directorio central', () => {
    const z = zip([{ nombre: 'a.txt', datos: new TextEncoder().encode('hola') }]);
    const vista = new DataView(z.buffer);
    expect(vista.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(vista.getUint16(z.length - 22 + 10, true)).toBe(1);
  });

  it('arma un libro con sus hojas, montos y textos escapados', () => {
    const archivo = crearXlsx([
      { nombre: 'Resumen', dinero: [1], filas: [['Concepto', 'Monto'], ['Pañales & wipes <x>', 12.5], ['Total', 12.5]] },
      { nombre: 'Por: categoría?', filas: [['A']] },
    ]);
    const partes = leerZip(archivo);
    expect([...partes.keys()]).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
      'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml',
    ]);
    const hoja = partes.get('xl/worksheets/sheet1.xml')!;
    expect(hoja).toContain('Pañales &amp; wipes &lt;x&gt;');
    expect(hoja).toContain('<c r="B2" s="2"><v>12.5</v></c>');
    expect(hoja).toContain('<c r="B3" s="3"><v>12.5</v></c>');
    expect(partes.get('xl/workbook.xml')).toContain('name="Por  categoría "');
  });
});
