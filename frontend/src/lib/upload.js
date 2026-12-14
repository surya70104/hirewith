// What to send for a resume file: the file itself, and for PDFs the text read here with pdf.js.
export const readAsDataUrl = (file) => new Promise((ok, no) => {
  const reader = new FileReader();
  reader.onload = () => ok(reader.result);
  reader.onerror = () => no(new Error('Could not read the file'));
  reader.readAsDataURL(file);
});

export async function pdfText(file) {
  if (!file || !/\.pdf$/i.test(file.name)) return '';
  try {
    const url = '/vendor/pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 8); i++) {
      const page = await doc.getPage(i);
      text += (await page.getTextContent()).items.map((x) => x.str).join(' ') + '\n';
    }
    return text.slice(0, 60000);
  } catch {
    return ''; // the file is still sent; it just is not searchable
  }
}

export async function resumeFields(file, link) {
  if (file && file.size > 5 * 1024 * 1024) throw new Error('Resume must be smaller than 5 MB.');
  if (file && !/\.(pdf|docx?)$/i.test(file.name)) throw new Error('Resume must be a PDF, DOC or DOCX file.');
  return {
    resume: file ? { name: file.name, data: await readAsDataUrl(file) } : null,
    resumeText: await pdfText(file),
    resumeUrl: link,
  };
}

export const questionsIn = (text) => String(text || '').split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
