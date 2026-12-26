const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cor = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#0062c4';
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
    + (l.length ? `<div class="tot"><span>Total das peças</span><span id="tt"></span></div>` : car.medida ? '' : '<p>Seu carrinho está vazio.</p>');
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
const UF = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
$('e-uf').innerHTML = '<option value="">UF</option>' + UF.map(u => `<option>${u}</option>`).join('');
const entrega = () => document.querySelector('[name=rec]:checked').value === 'entrega';
$('ft').onchange = () => { $('ed').hidden = !entrega(); $('ed').querySelectorAll('input,select').forEach(e => e.disabled = !entrega()); };
let cepLido = '';
$('e-cep').oninput = async () => {
  const c = $('e-cep').value.replace(/\D/g, '').slice(0, 8);
  $('e-cep').value = c.length > 5 ? c.slice(0, 5) + '-' + c.slice(5) : c;
  if (c.length < 8) { cepLido = ''; return; } if (c === cepLido) return;
  cepLido = c; $('cepT').textContent = 'Buscando endereço…';
  let d = null; try { const r = await fetch(`https://viacep.com.br/ws/${c}/json/`, { signal: AbortSignal.timeout(6000) }); if (r.ok) d = await r.json(); } catch {}
  if (cepLido !== c) return;
  if (!d || d.erro) { $('cepT').textContent = d ? 'CEP não encontrado. Confira ou preencha à mão.' : 'Não consegui buscar o CEP. Preencha à mão.'; return; }
  for (const [k, v] of [['e-rua', d.logradouro], ['e-bairro', d.bairro], ['e-cid', d.localidade], ['e-uf', d.uf]]) if (v) $(k).value = v;
  $('cepT').textContent = 'Endereço encontrado. Confira e coloque o número.'; ($('e-rua').value ? $('e-num') : $('e-rua')).focus();
};
const endereco = () => entrega() ? Object.fromEntries(['cep', 'rua', 'num', 'comp', 'bairro', 'cid', 'uf'].map(k => [k, $('e-' + k).value])) : null;
const nomeOk = v => { const p = v.trim().split(/\s+/); return p.length > 1 && [p[0], p.at(-1)].every(x => x.length > 1) && /^[\p{L}\p{M}'’. -]+$/u.test(v.trim()); };
const fone = v => { const d = v.replace(/\D/g, ''); return d.length > 11 && d.startsWith('55') ? d.slice(2) : d; };
const foneOk = d => /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(d);
const regra = (id, f, msg) => { const v = () => $(id).setCustomValidity(!$(id).value || f($(id).value) ? '' : msg); $(id).addEventListener('input', v); return v; };
const validar = [regra('nm', nomeOk, 'Escreva seu nome e sobrenome, sem números.'), regra('wa', v => foneOk(fone(v)), 'Confira o número: DDD e WhatsApp, como (11) 91234-5678.'), regra('e-cep', v => v.replace(/\D/g, '').length === 8, 'O CEP tem 8 números.')];
$('wa').addEventListener('blur', () => { const d = fone($('wa').value); if (foneOk(d)) $('wa').value = `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`; });
$('fp').onsubmit = async e => {
  e.preventDefault(); validar.forEach(f => f()); if (!$('fp').reportValidity()) return; $('env').disabled = true; $('er').textContent = '';
  try {
    const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: $('nm').value, email: $('em').value, confirmou: $('cf').checked, whats: $('wa').value, obs: $('ob').value, retirar: !entrega(), endereco: endereco(), site: $('hp').value, medida: car.medida, itens: itens().map(p => ({ id: p.id, cor: p.cor, qtd: car.itens[p.k], preco: p.preco })) }) });
    const j = await r.json();
    if (!r.ok) { if (r.status === 409) { await carregar(); carrinho(); } $('er').textContent = r.status === 409 ? 'O catálogo mudou. Confira os itens e os preços acima e envie de novo.' : j.erro; return; }
    car = { itens: {}, medida: '' }; guardar(); $('fp').reset(); $('ft').onchange(); cepLido = ''; $('fp').hidden = true;
    $('corpo').innerHTML = `<h3 id="ok">Pedido recebido</h3><p style="margin-top:10px">Seu código é <b>${esc(j.codigo)}</b>. Vamos chamar você no WhatsApp para confirmar prazo e entrega${j.pix ? '' : ' e combinar o pagamento'}.</p>`;
    if (j.pix) {
      const q = qrcode(0, 'M'); q.addData(j.pix); q.make();
      $('corpo').insertAdjacentHTML('beforeend', `<h3 style="margin-top:22px">Pague ${brl(j.total)} por Pix</h3><p>Leia o QR Code ou copie o código no app do seu banco. Confira o nome e o valor antes de pagar. O frete é combinado à parte.</p><img class="qr" alt="QR Code do Pix" src="${q.createDataURL(5, 20)}"><label>Pix copia e cola<textarea id="px" rows="3" readonly></textarea></label><button class="p" id="cp" style="margin-top:12px">Copiar código Pix</button>`);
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
  $('ft').hidden = !d.retirada; if (!d.retirada) { document.querySelector('[name=rec][value=entrega]').checked = true; $('ft').onchange(); }
  catalogo(); contar();
}
carregar().catch(() => { $('pecas').innerHTML = '<p>Não foi possível carregar as peças. Atualize a página para tentar de novo.</p>'; });
