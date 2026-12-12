async function prepareImage(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the photo.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { bitmap.close(); }
}

export async function recognizePhotos(files: File[], update: (status: string) => void): Promise<string> {
  if (!files.length || files.length > 3 || files.some((file) => !file.type.startsWith('image/') || file.size > 12_000_000)) {
    throw new Error('Choose up to three photos, each smaller than 12 MB.');
  }
  const { createWorker } = await import('tesseract.js');
  update('Loading the text scanner…');
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false,
    errorHandler: () => { /* The failed operation rejects its own promise. */ }
  });
  try {
    const pages: string[] = [];
    for (const [index, file] of files.entries()) {
      update('Reading photo ' + (index + 1) + ' of ' + files.length + '…');
      const image = await prepareImage(file);
      const { data } = await worker.recognize(image);
      pages.push(data.text);
    }
    const text = pages.join('\n').trim();
    if (!text) throw new Error('No text was found. Try a brighter, closer photo or paste the recipe text.');
    return text;
  } finally { await worker.terminate(); }
}
