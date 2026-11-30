export async function compressMealPhotoWebp(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  previewUrl: string;
}> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Không thể xử lý ảnh món ăn.');
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const encode = (mime: string, q: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), mime, q));

  const maxBytes = 180 * 1024;
  for (const q of [0.8, 0.68, 0.54, 0.4, 0.3]) {
    const b = await encode('image/webp', q);
    if (b && b.type === 'image/webp' && b.size <= maxBytes) {
      return {
        blob: b,
        mimeType: 'image/webp',
        previewUrl: URL.createObjectURL(b),
      };
    }
  }

  const fallback = (await encode('image/jpeg', 0.72)) || (await encode('image/webp', 0.35));
  if (!fallback) {
    throw new Error('Không thể nén ảnh món ăn.');
  }
  return {
    blob: fallback,
    mimeType: fallback.type || 'image/jpeg',
    previewUrl: URL.createObjectURL(fallback),
  };
}
