// What to send for a job description file. PDF text is read here with pdf.js, keeping lines and table columns apart;
// other files are read by the server.
import { readAsDataUrl } from './upload.js';

export async function jdPayload(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('The file must be smaller than 5 MB');
  if (!/\.pdf$/i.test(file.name)) return { name: file.name, data: await readAsDataUrl(file) };
  let text = '';
  try {
    const url = '/vendor/pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
      let y = null;
      let end = 0;
      for (const x of (await (await doc.getPage(i)).getTextContent()).items) {
        if (!x.str.trim()) {
          text += x.width > 8 ? '\t' : x.str;
          continue;
        }
        if (y !== null && Math.abs(x.transform[5] - y) > 2) text += '\n';
        else if (y !== null && x.transform[4] - end > 8) text += '\t';
        text += x.str;
        y = x.transform[5];
        end = x.transform[4] + x.width;
      }
      text += '\n';
    }
  } catch {
    throw new Error('Could not read this PDF');
  }
  return { text };
}
