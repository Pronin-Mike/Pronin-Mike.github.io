export interface RecognitionProgress {
  stage: string;
  progress: number;
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Распознавание отменено', 'AbortError'));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

const MAX_IMAGE_EDGE = 2600;

/** Local background correction and edge-preserving noise reduction. Mutates RGBA pixels. */
export function enhanceReceiptPixels(data: Uint8ClampedArray, width: number, height: number): void {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = Math.round(data[i*4]*0.299 + data[i*4+1]*0.587 + data[i*4+2]*0.114);
  const tile = 64;
  for (let y0 = 0; y0 < height; y0 += tile) for (let x0 = 0; x0 < width; x0 += tile) {
    const histogram = new Uint32Array(256); let count = 0;
    const bottom = Math.min(height,y0+tile), right = Math.min(width,x0+tile);
    for (let y=y0;y<bottom;y+=2) for (let x=x0;x<right;x+=2) { histogram[gray[y*width+x]]++; count++; }
    let background=255, seen=0;
    for (let level=0;level<256;level++) { seen+=histogram[level]; if (seen >= count*0.9) { background=level; break; } }
    const gain=245/Math.max(80,background);
    for (let y=y0;y<bottom;y++) for (let x=x0;x<right;x++) {
      const i=y*width+x, original=gray[i]; let sum=original*4, weight=4;
      for (const j of [x>0?i-1:i,x+1<width?i+1:i,y>0?i-width:i,y+1<height?i+width:i]) {
        if (Math.abs(gray[j]-original)<15) { sum+=gray[j]; weight++; }
      }
      const value=Math.max(0,Math.min(255,(sum/weight*gain-128)*1.15+128));
      data[i*4]=value; data[i*4+1]=value; data[i*4+2]=value;
    }
  }
}

async function prepareImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, MAX_IMAGE_EDGE / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Браузер не поддерживает подготовку изображения');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    enhanceReceiptPixels(pixels.data, canvas.width, canvas.height);
    context.putImageData(pixels, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Не удалось подготовить изображение')), 'image/png')
    );
  } finally {
    bitmap.close();
  }
}

export async function recognizeImage(file: File, onProgress: (value: RecognitionProgress) => void, signal?: AbortSignal): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('rus+eng', 1, {
    logger: (message) => onProgress({ stage: message.status, progress: message.progress })
  });
  try {
    const image = await prepareImage(file);
    const result = await abortable(worker.recognize(image, { rotateAuto: true }), signal);
    if (result.data.confidence < 55) {
      onProgress({ stage: 'Повторное распознавание оригинала', progress: 0 });
      const retry = await abortable(worker.recognize(file, { rotateAuto: true }), signal);
      if (retry.data.confidence > result.data.confidence) return retry.data.text.trim();
    }
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}

export async function extractPdfText(
  file: File,
  onProgress: (value: RecognitionProgress) => void,
  signal?: AbortSignal
): Promise<{ text: string; hasTextLayer: boolean; pages: number }> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const loadingTask = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const pdfDocument = await loadingTask.promise;
  const parts: string[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
      if (signal?.aborted) throw new DOMException('Распознавание отменено', 'AbortError');
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      parts.push(content.items.map((item) => 'str' in item ? item.str + ('hasEOL' in item && item.hasEOL ? '\n' : ' ') : '').join(''));
      onProgress({ stage: 'Читаем PDF', progress: pageNumber / pdfDocument.numPages });
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }
  const text = parts.join('\n').trim();
  return { text, hasTextLayer: text.replace(/\s/g, '').length > 20, pages: parts.length };
}

export async function recognizePdfPages(
  file: File,
  onProgress: (value: RecognitionProgress) => void,
  signal?: AbortSignal
): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  const { createWorker } = await import('tesseract.js');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const loadingTask = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const pdfDocument = await loadingTask.promise;
  const worker = await createWorker('rus+eng');
  const parts: string[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
      if (signal?.aborted) throw new DOMException('Распознавание отменено', 'AbortError');
      const page = await pdfDocument.getPage(pageNumber);
      const initial = page.getViewport({ scale: 1 });
      const scale = Math.min(2, MAX_IMAGE_EDGE / Math.max(initial.width, initial.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Браузер не поддерживает распознавание PDF');
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      const result = await abortable(worker.recognize(canvas), signal);
      parts.push(result.data.text);
      onProgress({ stage: `Распознаём страницу ${pageNumber} из ${pdfDocument.numPages}`, progress: pageNumber / pdfDocument.numPages });
      page.cleanup();
      canvas.width = 1;
      canvas.height = 1;
    }
    return parts.join('\n').trim();
  } finally {
    await worker.terminate();
    await loadingTask.destroy();
  }
}
