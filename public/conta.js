// Conta do cliente: entrar, criar, pedidos e dados. Comprar sem conta continua possível.
let eu = null, meus = [];
const marca = v => { try { v ? localStorage.setItem('logado', '1') : localStorage.removeItem('logado'); } catch {} };
const ESTADO = { novo: 'Recebido, em conferência', aguardando: 'Aguardando pagamento', orcamento: 'Orçamento em andamento', aprovado: 'Aprovado, na fila de impressão', imprimindo: 'Imprimindo', pronto: 'Pronto', entregue: 'Entregue', cancelado: 'Cancelado' };
// A senha nunca sai do aparelho: o servidor recebe só o resultado deste cálculo, que é lento de propósito.
const chaveDe = async (email, senha) => {
  const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(senha), 'PBKDF2', false, ['deriveBits']);
  return [...new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('voxel-3d|' + email.trim().toLowerCase()), iterations: 600000 }, k, 256))].map(x => x.toString(16).padStart(2, '0')).join('');
};
const falar = async (rota, dados) => {
  const r = await fetch('/api/conta' + rota, dados ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) } : {}), j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Algo deu errado. Tente de novo.'), { status: r.status });
  return j;
};
async function atualizar() {
  const j = await falar(''); eu = j.conta; meus = j.pedidos || []; marca(eu);
  $('abrirC').textContent = eu ? 'Minha conta' : 'Entrar'; $('dica').hidden = !!eu;
}
function preencher() {
  if (!eu) return;
  const e = eu.endereco || {}, v = { nm: eu.nome, em: eu.email, wa: mostrarFone(eu.whats) }; for (const k of ['cep', 'rua', 'num', 'comp', 'bairro', 'cid', 'uf']) v['e-' + k] = k === 'cep' && e.cep ? e.cep.slice(0, 5) + '-' + e.cep.slice(5) : e[k];
  const novo = !$('e-cep').value && !$('e-rua').value;
  for (const [k, x] of Object.entries(v)) if (x && !$(k).value && (novo || !k.startsWith('e-'))) $(k).value = x;
  if (novo && e.cep) { cepLido = e.cep; $('cepT').textContent = 'Endereço da sua conta. Confira se é este.'; }
}
const mostrarFone = d => `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
const topo = t => `<div class="row sp" style="flex-wrap:nowrap"><h2 id="ctT">${t}</h2><button type="button" id="ctF">Fechar</button></div>`;
const campoSenha = (id, t, novo) => `<label>${t}<input id="${id}" type="password" autocomplete="${novo ? 'new' : 'current'}-password" ${novo ? 'minlength="8"' : ''} maxlength="200" required></label>`;
const erroC = '<p id="ctE" class="bad" role="alert"></p>';
function tela(html, acoes) {
  $('cta').innerHTML = html; $('ctF').onclick = () => $('cta').close();
  for (const [id, f] of Object.entries(acoes)) { const e = $(id); if (!e) continue; if (e.tagName !== 'FORM') { e.onclick = f; continue; }
    e.onsubmit = async ev => { ev.preventDefault(); const b = e.querySelector('button.p'), er = e.querySelector('[role=alert]'); b.disabled = true; er.textContent = '';
      try { await f(); } catch (x) { if (x.status === 401 && eu) { eu = null; marca(null); entrarT(); } else er.textContent = x.status ? x.message : 'Sem conexão. Tente de novo.'; } finally { b.disabled = false; } }; }
  if (!$('cta').open) $('cta').showModal(); $('cta').scrollTop = 0;
}
const depois = async () => { await atualizar(); if ($('car').open) { $('cta').close(); preencher(); } else contaT(); };
function entrarT() {
  tela(topo('Entrar') + `<form id="ctG" style="margin-top:16px"><label>E-mail<input id="ct-e" type="email" autocomplete="username" maxlength="120" required></label>${campoSenha('ct-s', 'Senha')}${erroC}<button class="p">Entrar</button></form><p style="margin-top:16px">Ainda não tem conta? <button class="lk" id="ctN">Criar conta</button></p><p class="s">Esqueceu a senha? Fale com a loja pelo WhatsApp e peça um link para criar outra.</p>`,
    { ctG: async () => { const e = $('ct-e').value; await falar('/entrar', { email: e, chave: await chaveDe(e, $('ct-s').value) }); await depois(); }, ctN: criarT });
}
function criarT() {
  tela(topo('Criar conta') + `<form id="ctG" style="margin-top:16px"><label>Nome completo<input id="ct-n" autocomplete="name" maxlength="120" required></label><label>WhatsApp com DDD<input id="ct-w" type="tel" autocomplete="tel-national" maxlength="20" required></label><label>E-mail<input id="ct-e" type="email" autocomplete="username" maxlength="120" required></label>${campoSenha('ct-s', 'Senha (pelo menos 8 caracteres)', true)}<p class="s">Guardamos seu nome, WhatsApp, e-mail, endereço e pedidos para facilitar suas compras. Você pode excluir a conta quando quiser. Não use uma senha que você já usa em outro lugar.</p>${erroC}<button class="p">Criar conta</button></form><p style="margin-top:16px">Já tem conta? <button class="lk" id="ctN">Entrar</button></p>`,
    { ctG: async () => { const e = $('ct-e').value; await falar('/criar', { nome: $('ct-n').value, whats: $('ct-w').value, email: e, chave: await chaveDe(e, $('ct-s').value) }); await depois(); }, ctN: entrarT });
}
function contaT(aba = 'pedidos', aviso = '') {
  const e = eu.endereco || {}, P = aba === 'pedidos', ab = `<div class="ab"><button id="abP" aria-pressed="${P}">Meus pedidos</button><button id="abD" aria-pressed="${!P}">Meus dados</button></div>${aviso ? `<p role="status" id="ctO" style="margin-bottom:14px"><b>${aviso}</b></p>` : ''}`;
  const item = i => `<div class="ln"><b>${i.qtd > 1 ? i.qtd + ' × ' : ''}${esc(i.nome)}</b><p>${i.analise ? 'Comprovante em análise' : ESTADO[i.status] || ''}${i.pago ? ', pago' : ''}</p><p class="s">${i.valor == null ? 'Valor a combinar' : brl(i.valor)}${i.entrega ? `, entrega ${esc(i.entrega.split('-').reverse().join('/'))}` : ''}</p>${i.peca && pecas.some(p => p.id === i.peca) ? `<button class="lk" data-de="${esc(i.peca)}" data-dc="${esc(i.cor)}">Comprar de novo</button>${i.status === 'entregue' && !i.avaliada ? `<button class="lk" data-va="${esc(i.peca)}">Avaliar</button>` : ''}` : ''}</div>`;
  const uf = `<option value="">UF</option>` + UF.map(u => `<option ${u === e.uf ? 'selected' : ''}>${u}</option>`).join(''), T = (k, t, c, n) => `<label class="${c}">${t}<input id="d-${k}" maxlength="${n}" value="${esc(e[k] || '')}"></label>`;
  tela(topo(`Olá, ${esc(eu.nome.split(' ')[0])}`) + ab + (P
    ? (meus.map(p => `<div class="pd" data-cod="${esc(p.codigo)}"><div class="row sp"><b>Pedido ${esc(p.codigo)}</b><span class="s">${new Date(p.em).toLocaleDateString('pt-BR')}</span></div>${p.itens.map(item).join('')}${p.pagar ? `<button class="p" data-pagar="${esc(p.codigo)}" style="margin-top:10px">Pagar ${brl(p.pagar.total)} e enviar comprovante</button>` : ''}${p.itens.every(i => i.status === 'aguardando' && !i.analise && !i.pago) ? `<button class="lk" data-exc="${esc(p.codigo)}" style="color:var(--bad);margin-top:8px">Excluir pedido</button>` : ''}</div>`).join('') || '<p style="margin-bottom:18px">Seus pedidos vão aparecer aqui.</p>')
      + `<form id="ctV"><label>Comprou sem entrar na conta? Digite o código do pedido<input id="ct-c" maxlength="8" autocomplete="off" autocapitalize="characters" required></label><p class="bad" role="alert"></p><button class="p">Adicionar pedido</button></form>`
    : `<form id="ctD"><label>Nome completo<input id="d-nome" autocomplete="name" maxlength="120" required value="${esc(eu.nome)}"></label><label>WhatsApp com DDD<input id="d-whats" type="tel" maxlength="20" required value="${esc(mostrarFone(eu.whats))}"></label><p class="s">E-mail da conta: ${esc(eu.email)}</p><h3>Endereço de entrega</h3><div class="ed">${T('cep', 'CEP', 'c2', 9)}${T('rua', 'Rua', 'c4', 120)}${T('num', 'Número', 'c2', 20)}${T('comp', 'Complemento', 'c3', 80)}${T('bairro', 'Bairro', 'c3', 80)}${T('cid', 'Cidade', 'c4', 80)}<label class="c2">Estado<select id="d-uf">${uf}</select></label></div><p class="bad" role="alert"></p><button class="p">Salvar dados</button></form>
      <h3 style="margin:30px 0 12px">Trocar senha</h3><form id="ctS">${campoSenha('s-a', 'Senha atual')}${campoSenha('s-n', 'Senha nova (pelo menos 8 caracteres)', true)}<p class="bad" role="alert"></p><button class="p">Trocar senha</button></form>
      <h3 style="margin:30px 0 12px">Excluir conta</h3><form id="ctX"><p class="s">Apaga seu cadastro e seu histórico aqui. A loja mantém os pedidos já feitos para poder entregar.</p>${campoSenha('s-x', 'Senha atual')}<p class="bad" role="alert"></p><button class="p">Excluir minha conta</button></form>
      <p style="margin-top:26px"><button id="ctQ">Sair da conta</button></p>`), {
    abP: () => contaT('pedidos'), abD: () => contaT('dados'),
    ctV: async () => { await falar('/vincular', { codigo: $('ct-c').value }); await atualizar(); contaT('pedidos', 'Pedido adicionado.'); },
    ctD: async () => { const d = Object.fromEntries(['cep', 'rua', 'num', 'comp', 'bairro', 'cid', 'uf'].map(k => [k, $('d-' + k).value.trim()])); await falar('/dados', { nome: $('d-nome').value, whats: $('d-whats').value, endereco: Object.values(d).some(Boolean) ? d : null }); await atualizar(); contaT('dados', 'Dados salvos.'); },
    ctS: async () => { await falar('/senha', { atual: await chaveDe(eu.email, $('s-a').value), chave: await chaveDe(eu.email, $('s-n').value) }); contaT('dados', 'Senha trocada. Os outros aparelhos saíram da conta.'); },
    ctX: async () => { await falar('/excluir', { atual: await chaveDe(eu.email, $('s-x').value) }); await sairAqui(); },
    ctQ: async () => { try { await falar('/sair', {}); await sairAqui(); } catch { contaT('dados', 'Sem conexão. Tente sair de novo.'); } },
  });
}
// Num aparelho dividido, os dados de uma pessoa não podem sobrar para a próxima.
async function sairAqui() { eu = null; meus = []; marca(null); try { localStorage.removeItem('codigo'); } catch {} pendente(null); $('fp').reset(); $('ft').onchange(); cepLido = ''; $('abrirC').textContent = 'Entrar'; $('dica').hidden = false; $('cta').close(); }
function novaSenhaT(token, email) {
  tela(topo('Criar senha nova') + `<form id="ctG" style="margin-top:16px"><p>Conta: ${esc(email)}</p>${campoSenha('ct-s', 'Senha nova (pelo menos 8 caracteres)', true)}${erroC}<button class="p">Salvar senha</button></form>`,
    { ctG: async () => { await falar('/nova-senha', { token, email, chave: await chaveDe(email, $('ct-s').value) }); await atualizar(); contaT('pedidos', 'Senha trocada.'); } });
}
$('cta').addEventListener('click', async e => {
  if (e.target === $('cta')) return $('cta').close();
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.pagar) { const p = meus.find(x => x.codigo === b.dataset.pagar);
    if (pg && pg.codigo !== p.codigo && !meus.some(x => x.codigo === pg.codigo)) return contaT('pedidos', 'Antes, termine o outro pedido que está aguardando pagamento neste aparelho.');
    pendente(p.pagar); $('cta').close(); if (!$('car').open) $('car').showModal(); pagamento(); }
  if (b.dataset.exc) {
    if (!b.dataset.ok) { b.dataset.ok = '1'; b.textContent = 'Já pagou? Então não exclua, envie o comprovante. Clique de novo para excluir.'; return; }
    const c = b.dataset.exc; b.disabled = true; let m = 'Pedido excluído.';
    try { await falar('/cancelar', { codigo: c }); if (pg?.codigo === c) pendente(null); } catch (x) { if (x.status === 401) { eu = null; marca(null); return entrarT(); } m = x.status ? x.message : 'Sem conexão. Tente de novo.'; }
    await atualizar().catch(() => {}); return eu ? contaT('pedidos', m) : entrarT();
  }
  if (b.dataset.de) { const l = linhas(), k = [b.dataset.de + '|' + b.dataset.dc, b.dataset.de].find(k => l.some(x => x.k === k)); $('cta').close(); if (!k) return detalhe(b.dataset.de); car.itens[k] = Math.min(500, (car.itens[k] || 0) + 1); guardar(); if ($('car').open) $('car').close(); abrir(); }
  if (b.dataset.va) { lembrar(b.closest('.pd').dataset.cod); $('cta').close(); detalhe(b.dataset.va, true); }
});
$('abrirC').onclick = async () => { if (eu) { try { await atualizar(); } catch {} } eu ? contaT() : entrarT(); };
$('dicaB').onclick = () => entrarT();
{
  const h = new URLSearchParams(location.hash.slice(1)), t = h.get('senha');
  if (t) { history.replaceState(null, '', location.pathname); novaSenhaT(t, h.get('email') || ''); }
  let l = null; try { l = localStorage.getItem('logado'); } catch {} if (l) atualizar().catch(() => {});
}
