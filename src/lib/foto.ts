/**
 * Achica la foto del recibo en el teléfono antes de subirla: 1600 px de lado
 * mayor y JPEG al 72 %. Una foto de 4 MB queda en 200–400 KB, que sube rápido
 * con datos y entra holgada en la base.
 */
export async function comprimirFoto(archivo: File, ladoMax = 1600, calidad = 0.72): Promise<Blob> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No se pudo leer la foto'));
      i.src = url;
    });
    const escala = Math.min(1, ladoMax / Math.max(img.naturalWidth, img.naturalHeight));
    const ancho = Math.max(1, Math.round(img.naturalWidth * escala));
    const alto = Math.max(1, Math.round(img.naturalHeight * escala));
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    if (!ctx) return archivo;
    ctx.drawImage(img, 0, 0, ancho, alto);
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', calidad));
    return blob ?? archivo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
