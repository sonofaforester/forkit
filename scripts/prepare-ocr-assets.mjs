import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const worker = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(require.resolve('tesseract.js-core/package.json', { paths: [worker] }));
const english = dirname(require.resolve('@tesseract.js-data/eng/package.json'));
const output = new URL('../static/ocr/', import.meta.url);

const files = [
  [worker, 'dist/worker.min.js', 'worker.min.js'],
  [worker, 'dist/worker.min.js.LICENSE.txt', 'worker.min.js.LICENSE.txt'],
  [worker, 'LICENSE.md', 'TESSERACT-LICENSE.txt'],
  [core, 'LICENSE', 'CORE-LICENSE.txt'],
  [english, '4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz']
];
for (const mode of ['', '-simd', '-relaxedsimd']) {
  const file = `tesseract-core${mode}-lstm.wasm.js`;
  files.push([core, file, file]);
}

await mkdir(output, { recursive: true });
await Promise.all(files.map(([root, path, name]) => copyFile(join(root, path), new URL(name, output))));
