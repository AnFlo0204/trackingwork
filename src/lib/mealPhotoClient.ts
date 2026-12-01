export async function compressMealPhotoWebp(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  previewUrl: string;
}> {
  const bitmap = await createImageBitmap(file);
  // Keep up to 1600px so small printed kcal numbers / nutrition labels remain razor-sharp for OCR
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Không thể xử lý ảnh.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const encode = (mime: string, q: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), mime, q));

  const maxBytes = 650 * 1024;
  for (const q of [0.9, 0.82, 0.72, 0.62]) {
    const b = await encode('image/webp', q);
    if (b && b.type === 'image/webp' && b.size <= maxBytes) {
      return {
        blob: b,
        mimeType: 'image/webp',
        previewUrl: URL.createObjectURL(b),
      };
    }
  }

  const fallback = (await encode('image/jpeg', 0.82)) || (await encode('image/webp', 0.55));
  if (!fallback) {
    throw new Error('Không thể nén ảnh.');
  }
  return {
    blob: fallback,
    mimeType: fallback.type || 'image/jpeg',
    previewUrl: URL.createObjectURL(fallback),
  };
}
