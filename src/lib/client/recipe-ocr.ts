import { prepareRecipeScanImage, validateRecipePhotos } from './recipe-scan-image';

export async function recognizePhotos(files: File[], update: (status: string) => void, signal?: AbortSignal): Promise<string> {
  validateRecipePhotos(files);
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
      signal?.throwIfAborted();
      const image = await prepareRecipeScanImage(file);
      try {
        const { data } = await worker.recognize(image);
        pages.push(data.text);
      } finally { image.width = image.height = 0; }
    }
    const text = pages.join('\n').trim();
    if (!text) throw new Error('No text was found. Try a brighter, closer photo or paste the recipe text.');
    return text;
  } finally { await worker.terminate(); }
}
