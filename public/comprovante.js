// Lê o texto de um comprovante (no próprio aparelho) e diz se parece um Pix já pago no valor certo.
// É uma triagem: comprovante editado passa. Só o extrato do banco confirma.
globalThis.avaliarComprovante = (texto, total) => {
  const t = (texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), motivos = [];
  const cent = Math.round(total * 100), nums = [...t.matchAll(/(\d{1,3}(?:[. ]\d{3})+|\d+)\s?[,.]\s?(\d{2})(?!\d)/g)].map(m => +(m[1].replace(/\D/g, '') + m[2]));
  const reais = [...t.matchAll(/r\s?[$s5]\s?(\d{1,3}(?:[. ]\d{3})+|\d+)\s?[,.]\s?(\d{2})(?!\d)/g)].map(m => +(m[1].replace(/\D/g, '') + m[2]) / 100);
  if (/copia e cola|falta pagar|leia o qr|confirmar pagamento|digite sua senha/.test(t)) motivos.push('É a tela de antes do pagamento, não o comprovante.');
  else if (!/\bpix\b|comprovante|transferencia/.test(t)) motivos.push('Não parece um comprovante de Pix.');
  if (/agendad[oa]|agendamento|programad[oa]|sera (efetivad|debitad|realizad|enviad)/.test(t)) motivos.push('Parece um Pix agendado, que ainda não foi pago.');
  if (/em processamento|em analise|nao (foi )?(concluid|realizad|efetuad|efetivad)|cancelad[oa]|devolvid[oa]/.test(t)) motivos.push('O pagamento não aparece como concluído.');
  if (!nums.includes(cent)) motivos.push(reais.length ? `O valor lido foi R$ ${reais[0].toFixed(2).replace('.', ',')}, e o pedido é de R$ ${total.toFixed(2).replace('.', ',')}.` : `Não encontrei o valor de R$ ${total.toFixed(2).replace('.', ',')}.`);
  return { ok: !motivos.length, motivos };
};
{
  const V = '/vendor/ocr/', limite = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error('Demorou demais')), ms))]);
  let motor, fila = Promise.resolve();
  const ocr = () => motor ??= (async () => {
    await new Promise((r, n) => { const s = document.createElement('script'); s.src = V + 'tesseract.min.js'; s.onload = r; s.onerror = n; document.head.append(s); });
    const abs = location.origin + V;
    return Tesseract.createWorker('por', 1, { workerPath: abs + 'worker.min.js', corePath: abs, langPath: abs, workerBlobURL: false });
  })().catch(e => { motor = null; throw e; });
  const tela = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); return [c, x]; };
  const pdf = async blob => {
    const p = await import(V + 'pdf.min.mjs'); p.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';
    const tarefa = p.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }), pg = await (await tarefa.promise).getPage(1);
    const v = pg.getViewport({ scale: 1200 / pg.getViewport({ scale: 1 }).width }), [c, x] = tela(v.width, Math.min(v.height, 3000));
    await pg.render({ canvasContext: x, viewport: v }).promise;
    const texto = (await pg.getTextContent()).items.map(i => i.str).join(' '); tarefa.destroy(); return { c, texto };
  };
  globalThis.prepararLeitura = () => { ocr().catch(() => {}); };
  // Devolve { ok, motivos, imagem }. imagem é um canvas, útil para mostrar um PDF.
  globalThis.lerComprovante = (blob, total) => fila = fila.catch(() => {}).then(() => limite((async () => {
    let c, texto = '';
    if (blob.type === 'application/pdf') { ({ c, texto } = await pdf(blob)); if (texto.trim().length > 40) return { ...avaliarComprovante(texto, total), imagem: c }; }
    else { const i = await createImageBitmap(blob), k = Math.min(3, 1400 / Math.min(i.width, 1400), 1400 / i.width), x = tela(i.width * k, i.height * k); c = x[0]; x[1].drawImage(i, 0, 0, c.width, c.height); }
    texto = (await (await ocr()).recognize(c)).data.text;
    return { ...avaliarComprovante(texto, total), imagem: c };
  })(), 60000));
}
