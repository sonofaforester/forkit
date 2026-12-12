export async function uploadRecipePhoto(file: File, workspace: string): Promise<string> {
  if (!file.type.startsWith('image/') || file.size > 12_000_000) throw new Error('Choose a photo smaller than 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not open this photo.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let jpeg: Blob | null = null;
    for (const quality of [.78, .62, .45, .32]) {
      const encoded = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (encoded?.type === 'image/jpeg' && encoded.size <= 262144) { jpeg = encoded; break; }
    }
    if (!jpeg) throw new Error('Choose a smaller or less detailed photo.');
    const response = await fetch(`/api/recipe-photo?${new URLSearchParams({ workspace })}`, { method: 'POST', body: jpeg });
    const result = await response.json();
    if (!response.ok || typeof result.url !== 'string') throw new Error(result.message ?? 'The photo could not be saved.');
    return result.url;
  } finally { bitmap.close(); }
}
