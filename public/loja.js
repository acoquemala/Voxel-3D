const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cor = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#0062c4';
let comPix = false, pecas = [], car = { itens: {}, medida: '' };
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
  $('bp').hidden = !pecas.length; filtrar();
}
// Só esconde os cartões, para não perder a cor que o cliente já escolheu.
const limpo = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function filtrar() {
  const q = limpo($('bp').value).split(/\s+/).filter(Boolean); let n = 0;
  document.querySelectorAll('.pc').forEach((e, i) => { const p = pecas[i], t = limpo([p.nome, p.desc, ...p.opcoes.map(o => o.nome)].join(' ')); e.hidden = !q.every(x => t.includes(x)); n += !e.hidden; });
  $('bn').hidden = !q.length || n > 0; $('bn').innerHTML = $('bn').hidden ? '' : 'Nenhuma peça encontrada. Tente outra palavra ou <a href="#medida">peça sob medida</a>.';
}
$('bp').oninput = filtrar;
function carrinho() {
  const l = itens();
  $('corpo').innerHTML = l.map(p => `<div class="it"><div><b>${esc(p.nome)}</b><div class="s">${brl(p.preco)} cada</div></div><input type="number" min="1" max="500" step="1" inputmode="numeric" value="${car.itens[p.k]}" data-q="${esc(p.k)}" aria-label="Quantidade de ${esc(p.nome)}"><button class="lk" data-rm="${esc(p.k)}">Remover</button></div>`).join('')
    + (car.medida ? `<div class="it"><div><b>Peça sob medida</b><div class="s" style="overflow-wrap:anywhere">${esc(car.medida.slice(0, 160))}</div></div><span class="s">A orçar</span><button class="lk" data-rm="">Remover</button></div>` : '')
    + (l.length ? `<div class="tot"><span>Total das peças</span><span id="tt"></span></div>` : car.medida ? '' : '<p>Seu carrinho está vazio.</p>');
  total(); $('fp').hidden = !l.length && !car.medida; $('er').textContent = ''; $('env').textContent = comPix && l.length ? 'Ir para o pagamento' : 'Enviar pedido'; $('tx').hidden = comPix && !l.length;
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
// Pedido que espera o comprovante: fica guardado neste aparelho para o cliente poder voltar.
let pg = null; try { pg = JSON.parse(localStorage.getItem('pendente')); } catch {}
const pendente = v => { pg = v; try { v ? localStorage.setItem('pendente', JSON.stringify(v)) : localStorage.removeItem('pendente'); } catch {} $('pend').hidden = !v; };
$('pend').hidden = !pg;
const analise = codigo => { $('fp').hidden = true; $('corpo').innerHTML = `<h3 id="ok">Comprovante enviado para análise</h3><p style="margin-top:10px">Código <b>${esc(codigo)}</b>. Vamos conferir o pagamento. Se ele não for encontrado, o pedido não será produzido.</p>`; };
const recebido = (codigo, pago) => { $('fp').hidden = true; $('corpo').innerHTML = `<h3 id="ok">Pedido recebido</h3><p style="margin-top:10px">Seu código é <b>${esc(codigo)}</b>. ${pago ? 'Vamos conferir o pagamento e chamar' : 'Vamos chamar'} você no WhatsApp para confirmar prazo e entrega${pago ? '' : ' e combinar o pagamento'}.</p>`; };
const jpeg = async f => {
  const i = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas');
  c.width = i.width * k; c.height = i.height * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
  return new Promise((r, n) => c.toBlob(b => b ? r(b) : n(), 'image/jpeg', .75));
};
function pagamento() {
  $('fp').hidden = true;
  const q = qrcode(0, 'M'); q.addData(pg.pix); q.make();
  $('corpo').innerHTML = `<h3>Falta pagar ${brl(pg.total)} por Pix</h3><p style="margin-top:8px"><b>Seu pedido só chega para nós depois que você enviar o comprovante.</b> Código: ${esc(pg.codigo)}</p><p style="margin-top:12px">Leia o QR Code ou copie o código no app do seu banco. Confira o nome e o valor antes de pagar. O frete é combinado à parte.</p><img class="qr" alt="QR Code do Pix" src="${q.createDataURL(5, 20)}"><label>Pix copia e cola<textarea id="px" rows="3" readonly></textarea></label><button id="cp" style="margin:12px 0 24px">Copiar código Pix</button><form id="fc"><label>Comprovante do Pix (foto, print ou PDF)<input type="file" id="cpv" accept="image/*,application/pdf" required></label><p id="ec" class="bad" role="alert"></p><button class="p" id="cb">Enviar comprovante e concluir</button><button id="ca" value="analise" hidden>Já paguei, enviar para análise</button></form><button class="lk" id="ds" style="margin-top:14px">Desistir deste pedido</button>`;
  $('px').value = pg.pix;
  $('cp').onclick = async () => { try { await navigator.clipboard.writeText(pg.pix); $('cp').textContent = 'Código copiado'; } catch { $('px').select(); } };
  prepararLeitura(); $('cpv').onchange = () => { $('ec').textContent = ''; $('ca').hidden = true; };
  let certeza = false; $('ds').onclick = () => { if (!certeza) { certeza = true; $('ds').textContent = 'Se você já pagou, não desista: envie o comprovante. Clique de novo para desistir.'; return; } pendente(null); carrinho(); };
  const atual = pg; $('fc').onsubmit = async e => {
    e.preventDefault(); const ec = $('ec'), cb = $('cb'), ca = $('ca'), pg = atual, forcar = e.submitter?.id === 'ca'; cb.disabled = ca.disabled = true; ec.textContent = '';
    try {
      const f = $('cpv').files[0]; let b = f;
      if (f.type !== 'application/pdf') try { b = await jpeg(f); } catch { ec.textContent = 'Não consegui abrir esta imagem. Envie um print da tela.'; return; }
      if (b.size > 1500000) { ec.textContent = 'O arquivo é grande demais. Envie um print da tela.'; return; }
      let lido = false;
      if (!forcar) {
        cb.textContent = 'Lendo o comprovante…';
        let v; try { v = await lerComprovante(b, pg.total); } catch { v = { ok: false, motivos: ['Não consegui ler este arquivo.'] }; }
        lido = v.ok;
        if (!lido) { ec.textContent = v.motivos.join(' ') + ' Envie o comprovante do Pix já pago, inteiro e nítido.'; ca.hidden = false; return; }
      }
      const r = await fetch(`/api/comprovante?lido=${lido ? 1 : 0}&codigo=${encodeURIComponent(pg.codigo)}&chave=${encodeURIComponent(pg.chave)}`, { method: 'POST', body: b });
      if (!r.ok && r.status !== 409) { ec.textContent = (await r.json()).erro; return; }
      const c = pg.codigo; pendente(null); lido ? recebido(c, true) : analise(c);
    } catch { ec.textContent = 'Sem conexão. Tente enviar de novo.'; }
    finally { cb.disabled = ca.disabled = false; cb.textContent = 'Enviar comprovante e concluir'; }
  };
}
$('pendB').onclick = () => { $('car').showModal(); pagamento(); };
$('fp').onsubmit = async e => {
  e.preventDefault(); validar.forEach(f => f()); if (!$('fp').reportValidity()) return;
  if (pg && comPix && itens().length) { $('er').textContent = 'Você já tem um pedido aguardando pagamento. Feche esta janela e envie o comprovante dele, ou desista dele, antes de fazer outro. Seu carrinho fica guardado.'; return; }
  $('env').disabled = true; $('er').textContent = '';
  try {
    const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: $('nm').value, email: $('em').value, confirmou: $('cf').checked, whats: $('wa').value, obs: $('ob').value, retirar: !entrega(), endereco: endereco(), site: $('hp').value, medida: car.medida, itens: itens().map(p => ({ id: p.id, cor: p.cor, qtd: car.itens[p.k], preco: p.preco })) }) });
    const j = await r.json();
    if (!r.ok) { if (r.status === 409) { await carregar(); carrinho(); } $('er').textContent = r.status === 409 ? 'O catálogo mudou. Confira os itens e os preços acima e envie de novo.' : j.erro; return; }
    car = { itens: {}, medida: '' }; guardar(); $('fp').reset(); $('ft').onchange(); cepLido = ''; $('fp').hidden = true;
    if (j.pix) { pendente({ codigo: j.codigo, total: j.total, pix: j.pix, chave: j.chave }); pagamento(); } else recebido(j.codigo, false);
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
  if (d.pix) $('tx').textContent = 'Na próxima etapa você paga as peças por Pix e envia o comprovante. O pedido só chega para nós depois disso.';
  comPix = d.pix;
  catalogo(); contar();
}
carregar().catch(() => { $('pecas').innerHTML = '<p>Não foi possível carregar as peças. Atualize a página para tentar de novo.</p>'; });
