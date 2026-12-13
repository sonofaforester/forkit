export function validateRecipePhotos(files: File[]) {
  if (!files.length || files.length > 3 || files.some((file) => !file.type.startsWith('image/') || file.size > 12_000_000)) {
    throw new Error('Choose up to three photos, each smaller than 12 MB.');
  }
}

export async function prepareRecipeScanImage(file: File): Promise<HTMLCanvasElement> {
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => undefined) : undefined;
  let fileUrl: string | undefined;
  try {
    let image: ImageBitmap | HTMLImageElement;
    if (bitmap) image = bitmap;
    else {
      image = new Image();
      fileUrl = URL.createObjectURL(file);
      image.src = fileUrl;
      await image.decode().catch(() => { throw new Error('This browser could not open the photo. Try taking it again or choosing a JPEG.'); });
    }
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    const scale = Math.min(1, 2400 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the photo.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap?.close();
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }
}

export async function encodeRecipeScanPhotos(files: File[], signal: AbortSignal) {
  validateRecipePhotos(files);
  const photos: string[] = [];
  const jpegPrefix = 'data:image/jpeg;base64,';
  for (const file of files) {
    signal.throwIfAborted();
    const canvas = await prepareRecipeScanImage(file);
    try {
      let encoded = '';
      for (const quality of [.83, .7, .55, .4]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.startsWith(jpegPrefix) && dataUrl.length - jpegPrefix.length <= 1_200_000) {
          encoded = dataUrl.slice(jpegPrefix.length);
          break;
        }
      }
      if (!encoded) throw new Error('Choose a smaller photo or crop it to the recipe.');
      photos.push(encoded);
    } finally { canvas.width = canvas.height = 0; }
  }
  return photos;
}
