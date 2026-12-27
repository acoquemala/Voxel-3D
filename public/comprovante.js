// Lê o texto de um comprovante (no próprio aparelho) e diz se parece um Pix já pago no valor certo.
// É uma triagem: comprovante editado passa. Só o extrato do banco confirma.
// ID da transação (E + banco + data e hora UTC + 11 caracteres). Letras que a leitura confunde com números viram uma só.
globalThis.idPix = texto => {
  const t = (texto || '').toUpperCase().replace(/[^A-Z0-9|]+/g, '').replace(/[OQ]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
  return /E\d{8}20[2-9]\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[01]\d|2[0-3])[0-5]\d[A-Z0-9]{11}/.exec(t)?.[0] || '';
};
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
// Pix feito antes do pedido: comprovante velho. 4 h de folga, porque há banco que põe a hora local no ID.
const anterior = (t, id, desde) => {
  if (!desde) return false;
  if (id) return Date.UTC(+id.slice(9, 13), id.slice(13, 15) - 1, +id.slice(15, 17), +id.slice(17, 19), +id.slice(19, 21)) < desde - 4 * 36e5;
  const d2 = n => String(n).padStart(2, '0'), dias = [...[...t.matchAll(/\b(\d{2})[\/.-](\d{2})[\/.-](20\d{2})\b/g)].map(m => `${m[3]}-${m[2]}-${m[1]}`), ...[...t.matchAll(/\b(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?,?\s*(?:de\s+)?(20\d{2})\b/g)].map(m => `${m[3]}-${d2(MES.indexOf(m[2]) + 1)}-${d2(m[1])}`)];
  return dias.length > 0 && dias.sort().at(-1) < new Date(desde).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
};
globalThis.avaliarComprovante = (texto, total, desde) => {
  const t = (texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), motivos = [];
  const cent = Math.round(total * 100), nums = [...t.matchAll(/(\d{1,3}(?:[. ]\d{3})+|\d+)\s?[,.]\s?(\d{2})(?!\d)/g)].map(m => +(m[1].replace(/\D/g, '') + m[2]));
  const reais = [...t.matchAll(/r\s?[$s5]\s?(\d{1,3}(?:[. ]\d{3})+|\d+)\s?[,.]\s?(\d{2})(?!\d)/g)].map(m => +(m[1].replace(/\D/g, '') + m[2]) / 100);
  if (/copia e cola|falta pagar|leia o qr|confirmar pagamento|digite sua senha/.test(t)) motivos.push('É a tela de antes do pagamento, não o comprovante.');
  else if (!/\bpix\b|comprovante|transferencia/.test(t)) motivos.push('Não parece um comprovante de Pix.');
  if (/agendad[oa]|agendamento|programad[oa]|sera (efetivad|debitad|realizad|enviad)/.test(t)) motivos.push('Parece um Pix agendado, que ainda não foi pago.');
  if (/em processamento|em analise|nao (foi )?(concluid|realizad|efetuad|efetivad)|cancelad[oa]|devolvid[oa]/.test(t)) motivos.push('O pagamento não aparece como concluído.');
  if (!nums.includes(cent)) motivos.push(reais.length ? `O valor lido foi R$ ${reais[0].toFixed(2).replace('.', ',')}, e o pedido é de R$ ${total.toFixed(2).replace('.', ',')}.` : `Não encontrei o valor de R$ ${total.toFixed(2).replace('.', ',')}.`);
  const id = idPix(texto);
  if (anterior(t, id, desde)) motivos.push('Este Pix foi feito antes deste pedido.');
  return { ok: !motivos.length, motivos, id };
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
  globalThis.lerComprovante = (blob, total, desde) => fila = fila.catch(() => {}).then(() => limite((async () => {
    let c, texto = '';
    if (blob.type === 'application/pdf') { ({ c, texto } = await pdf(blob)); if (texto.trim().length > 40) return { ...avaliarComprovante(texto, total, desde), imagem: c }; }
    else { const i = await createImageBitmap(blob), k = Math.min(3, 1400 / Math.min(i.width, 1400), 1400 / i.width), x = tela(i.width * k, i.height * k); c = x[0]; x[1].drawImage(i, 0, 0, c.width, c.height); }
    texto = (await (await ocr()).recognize(c)).data.text;
    return { ...avaliarComprovante(texto, total, desde), imagem: c };
  })(), 60000));
}
