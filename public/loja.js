const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cor = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#2433d1';
let pecas = [], car = { itens: {}, medida: '' };
try { car = { ...car, ...JSON.parse(localStorage.getItem('carrinho')) }; } catch {}
const guardar = () => { try { localStorage.setItem('carrinho', JSON.stringify(car)); } catch {} contar(); };
// Cada linha do carrinho é uma peça, com a cor quando houver: "peça|cor".
const linhas = () => pecas.flatMap(p => p.opcoes.length ? p.opcoes.map(o => ({ k: p.id + '|' + o.id, id: p.id, cor: o.id, nome: `${p.nome} (${o.nome})`, preco: o.preco })) : [{ k: p.id, id: p.id, cor: '', nome: p.nome, preco: p.preco }]);
const itens = () => linhas().filter(p => car.itens[p.k] > 0);
const prazo = t => t ? 'Material disponível' : 'Material sob encomenda, prazo a confirmar';
const contar = () => $('n').textContent = itens().reduce((s, p) => s + car.itens[p.k], 0) + (car.medida ? 1 : 0);

function catalogo() {
  $('pecas').innerHTML = pecas.map(p => `<article class="pc">${p.foto ? `<img loading="lazy" src="/foto/${esc(p.id)}?v=${esc(p.foto)}" alt="${esc(p.nome)}">`
    : `<svg class="sem" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 6 90 28V72L50 94 10 72V28Z" fill="${cor(p.cores[0])}"/><path d="M50 50 90 28V72L50 94Z" fill="#000" opacity=".28"/><path d="M50 6 90 28 50 50 10 28Z" fill="#fff" opacity=".3"/></svg>`}
    <h3>${esc(p.nome)}</h3>${p.desc ? `<p>${esc(p.desc)}</p>` : ''}${p.opcoes.length ? `<label>Cor<select data-cor="${esc(p.id)}">${p.opcoes.map(o => `<option value="${esc(o.id)}">${esc(o.nome)}</option>`).join('')}</select></label>` : ''}<p class="s">${prazo((p.opcoes[0] || p).temMaterial)}</p><strong>${brl((p.opcoes[0] || p).preco)}</strong><button class="p" data-add="${esc(p.id)}">Adicionar</button></article>`).join('')
    || '<p>O catálogo está sendo montado. Você já pode pedir uma peça sob medida logo abaixo.</p>';
}
function carrinho() {
  const l = itens();
  $('corpo').innerHTML = l.map(p => `<div class="it"><div><b>${esc(p.nome)}</b><div class="s">${brl(p.preco)} cada</div></div><input type="number" min="1" max="500" step="1" inputmode="numeric" value="${car.itens[p.k]}" data-q="${esc(p.k)}" aria-label="Quantidade de ${esc(p.nome)}"><button class="lk" data-rm="${esc(p.k)}">Remover</button></div>`).join('')
    + (car.medida ? `<div class="it"><div><b>Peça sob medida</b><div class="s" style="overflow-wrap:anywhere">${esc(car.medida.slice(0, 160))}</div></div><span class="s">A orçar</span><button class="lk" data-rm="">Remover</button></div>` : '')
    + (l.length ? `<div class="tot"><span>Total</span><span id="tt"></span></div>` : car.medida ? '' : '<p>Seu carrinho está vazio.</p>');
  total(); $('fp').hidden = !l.length && !car.medida; $('er').textContent = '';
}
const total = () => { if ($('tt')) $('tt').textContent = brl(itens().reduce((s, p) => s + Math.round(p.preco * car.itens[p.k] * 100) / 100, 0)); };
const abrir = () => { carrinho(); $('car').showModal(); };
$('abrir').onclick = abrir; $('fechar').onclick = () => $('car').close();
$('pecas').onclick = e => { let id = e.target.dataset.add; if (id) { const c = e.target.closest('.pc').querySelector('select'); if (c) id += '|' + c.value; car.itens[id] = Math.min(500, (car.itens[id] || 0) + 1); guardar(); abrir(); } };
$('pecas').onchange = e => { const o = pecas.find(p => p.id === e.target.dataset.cor)?.opcoes.find(o => o.id === e.target.value), a = e.target.closest('.pc'); if (o) { a.querySelector('.s').textContent = prazo(o.temMaterial); a.querySelector('strong').textContent = brl(o.preco); } };
$('corpo').onclick = e => { const id = e.target.dataset.rm; if (id === undefined) return; if (id) delete car.itens[id]; else car.medida = ''; guardar(); carrinho(); };
$('corpo').onchange = $('corpo').oninput = e => { const id = e.target.dataset.q; if (!id) return; const n = parseInt(e.target.value, 10); if (e.type === 'change') e.target.value = Math.max(1, Math.min(500, n || 1)); if (n || e.type === 'change') { car.itens[id] = Math.max(1, Math.min(500, n || 1)); guardar(); total(); } };
$('fm').onsubmit = e => { e.preventDefault(); const v = $('md').value.trim(); if (!v) return; car.medida = v; guardar(); $('md').value = ''; abrir(); };
$('fp').onsubmit = async e => {
  e.preventDefault(); $('env').disabled = true; $('er').textContent = '';
  try {
    const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: $('nm').value, whats: $('wa').value, obs: $('ob').value, site: $('hp').value, medida: car.medida, itens: itens().map(p => ({ id: p.id, cor: p.cor, qtd: car.itens[p.k], preco: p.preco })) }) });
    const j = await r.json();
    if (!r.ok) { if (r.status === 409) { await carregar(); carrinho(); } $('er').textContent = r.status === 409 ? 'O catálogo mudou. Confira os itens e os preços acima e envie de novo.' : j.erro; return; }
    car = { itens: {}, medida: '' }; guardar(); $('fp').reset(); $('fp').hidden = true;
    $('corpo').innerHTML = `<h3 id="ok">Pedido recebido</h3><p style="margin-top:10px">Seu código é <b>${esc(j.codigo)}</b>. Vamos chamar você no WhatsApp para confirmar prazo e entrega${j.pix ? '' : ' e combinar o pagamento'}.</p>`;
    if (j.pix) {
      const q = qrcode(0, 'M'); q.addData(j.pix); q.make();
      $('corpo').insertAdjacentHTML('beforeend', `<h3 style="margin-top:22px">Pague ${brl(j.total)} por Pix</h3><p>Leia o QR Code ou copie o código no app do seu banco. Confira o nome e o valor antes de pagar.</p><img class="qr" alt="QR Code do Pix" src="${q.createDataURL(5, 20)}"><label>Pix copia e cola<textarea id="px" rows="3" readonly></textarea></label><button class="p" id="cp" style="margin-top:12px">Copiar código Pix</button>`);
      $('px').value = j.pix;
      $('cp').onclick = async () => { try { await navigator.clipboard.writeText(j.pix); $('cp').textContent = 'Código copiado'; } catch { $('px').select(); } };
    }
  } catch { $('er').textContent = 'Sem conexão. Seu carrinho está guardado, tente de novo.'; }
  finally { $('env').disabled = false; }
};
async function carregar() {
  const r = await fetch('/api/loja'); if (!r.ok) throw 0;
  const d = await r.json(); pecas = d.pecas;
  if (d.nome) { $('nome').textContent = $('nome2').textContent = d.nome; document.title = d.nome; }
  if (d.frase) $('frase').textContent = d.frase;
  const z = d.whats.replace(/\D/g, ''); if (z) { $('zap').hidden = false; $('zap').href = 'https://wa.me/' + (z.length <= 11 ? '55' + z : z); }
  catalogo(); contar();
}
carregar().catch(() => { $('pecas').innerHTML = '<p>Não foi possível carregar as peças. Atualize a página para tentar de novo.</p>'; });
