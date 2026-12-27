// API da loja. O navegador do cliente nunca recebe custos, estoque nem dados de outros pedidos.
const DEF = { kwh: 0.95, watts: 120, wear: 1.5, rate: 25, loss: 5, markup: 100, bon: 1 };
const DOC = /^((materiais|pedidos|pecas|avaliacoes)\/[\w-]{1,64}|config\/(custos|loja))$/;
const r2 = n => Math.round(n * 100) / 100;
const json = (o, status = 200, h = {}) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store', ...h } });
class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// Guarda só o resultado, nunca a promessa: se o pedido que a criou for cancelado, os outros ficariam presos.
let pronto = false;
const SOBE = "UPDATE segredos SET valor = CAST(valor AS INTEGER) + 1 WHERE nome = 'versao'";
const schema = async db => { if (pronto) return; await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, data TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS fotos (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS uso (chave TEXT NOT NULL, em INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS avisos (endpoint TEXT PRIMARY KEY)'),
  db.prepare('CREATE TABLE IF NOT EXISTS comprovantes (codigo TEXT PRIMARY KEY, tipo TEXT NOT NULL, bytes BLOB NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS segredos (nome TEXT PRIMARY KEY, valor TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS usados (marca TEXT PRIMARY KEY, codigo TEXT NOT NULL, em INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS contas (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, sal TEXT NOT NULL, senha TEXT NOT NULL, dados TEXT NOT NULL, em INTEGER NOT NULL, troca TEXT, troca_ate INTEGER)'),
  db.prepare('CREATE TABLE IF NOT EXISTS sessoes (hash TEXT PRIMARY KEY, conta TEXT NOT NULL, ate INTEGER NOT NULL)'),
  db.prepare("CREATE INDEX IF NOT EXISTS docs_conta ON docs (json_extract(data, '$.conta'))"),
  db.prepare("CREATE INDEX IF NOT EXISTS docs_code ON docs (json_extract(data, '$.code'))"),
  db.prepare('CREATE INDEX IF NOT EXISTS uso_i ON uso (chave, em)'),
  db.prepare('CREATE INDEX IF NOT EXISTS uso_em ON uso (em)'),
  // Número que muda a cada gravação: evita reler o banco inteiro quando nada mudou.
  db.prepare("INSERT OR IGNORE INTO segredos VALUES ('versao', '1')"),
  ...['INSERT', 'UPDATE', 'DELETE'].map(a => db.prepare(`CREATE TRIGGER IF NOT EXISTS docs_${a} AFTER ${a} ON docs BEGIN ${SOBE}; END`)),
]); pronto = true; };
const versao = async db => String((await db.prepare("SELECT valor FROM segredos WHERE nome = 'versao'").first()).valor);

async function todos(db) {
  const out = { materiais: {}, pedidos: {}, pecas: {}, avaliacoes: {}, config: {} };
  for (const r of (await db.prepare('SELECT path, data FROM docs ORDER BY path').all()).results) {
    const [c, id] = r.path.split('/');
    out[c][id] = JSON.parse(r.data);
  }
  return out;
}
const gravar = (db, path, data) => db.prepare('INSERT INTO docs (path, data) VALUES (?1, ?2) ON CONFLICT(path) DO UPDATE SET data = ?2').bind(path, JSON.stringify(data));

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hmac(chave, texto) {
  const k = await crypto.subtle.importKey('raw', enc.encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(texto)));
}
const igual = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length); return d === 0; };
const senha = env => { if ((env.ADMIN_PASSWORD || '').length < 12) throw new Erro(503, 'Defina ADMIN_PASSWORD com pelo menos 12 caracteres na hospedagem.'); return env.ADMIN_PASSWORD; };

// Em IPv6 cada casa recebe uma faixa /64 inteira: conta a faixa, não o endereço.
export const faixa = ip => {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::'), e = a ? a.split(':') : [], d = b ? b.split(':') : [];
  return (b === undefined ? e : [...e, ...Array(Math.max(0, 8 - e.length - d.length)).fill('0'), ...d]).slice(0, 4).map(x => parseInt(x, 16) || 0).join(':');
};
const origem = req => faixa(req.headers.get('CF-Connecting-IP') || 'local');
async function limite(req, env, tipo, max, min, quem = origem(req)) {
  const chave = await hmac(senha(env), tipo + quem), agora = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM uso WHERE em < ?').bind(agora - 864e5),
    env.DB.prepare('INSERT INTO uso VALUES (?, ?)').bind(chave, agora),
  ]);
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM uso WHERE chave = ? AND em > ?').bind(chave, agora - min * 6e4).first();
  if (n > max) throw new Erro(429, 'Muitas tentativas. Espere um pouco e tente de novo.');
}
async function logado(req, env) {
  const m = /(?:^|;\s*)sessao=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('Cookie') || '');
  return !!m && +m[1] > Date.now() && igual(m[2], await hmac(senha(env), 'sessao' + m[1]));
}
async function corpo(req, max = 250000) {
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) throw new Erro(415, 'Envie JSON.');
  const t = await req.text();
  if (t.length > max) throw new Erro(413, 'Dados grandes demais.');
  let v; try { v = JSON.parse(t); } catch { throw new Erro(400, 'JSON inválido.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Erro(400, 'Dados inválidos.');
  return v;
}

// Sobe para o próximo preço terminado em ,00 ,50 ,90 ou ,99.
export const bonito = n => { const c = Math.round(n * 100), r = Math.floor(c / 100) * 100; return (r + [0, 50, 90, 99].find(e => r + e >= c)) / 100; };
// Mesma conta do painel, para uma unidade.
export function precoUnitario(p, materiais, cfg) {
  if (p.manual != null) return r2(p.manual);
  const c = { ...DEF, ...cfg }, h = p.h / p.y;
  const mat = p.lines.reduce((s, l) => s + l.g / p.y * (1 + c.loss / 100) / 1000 * (materiais[l.m]?.kg || 0), 0);
  return bonito((mat + h * c.watts / 1000 * c.kwh + h * c.wear + p.min / 60 * c.rate + p.extra) * (1 + c.markup / 100));
}
function livre(d, id) {
  let g = d.materiais[id]?.inG || 0;
  for (const o of Object.values(d.pedidos)) if (['aprovado', 'imprimindo', 'pronto', 'entregue'].includes(o.status))
    for (const l of o.lines) if (l.m === id) g -= l.g * o.qty * (1 + o.p.loss / 100);
  return g;
}

// A cor escolhida troca o primeiro material da peça.
const cores = (p, d) => (p.cores || []).filter(i => d.materiais[i]);
const comCor = (p, cor, d) => cor ? { ...p, lines: p.lines.map((l, i) => i ? l : { ...l, m: cor, n: d.materiais[cor].name }) } : p;

// Pix copia e cola (BR Code estático do Banco Central). Identificador neutro (***): alguns bancos recebedores podem recusar um que não conhecem.
export function pix({ chave, nome, cidade, valor }) {
  const f = (n, v) => n + String(v.length).padStart(2, '0') + v;
  const lim = (v, n) => (v || '').normalize('NFD').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().slice(0, n).trim();
  const t = '000201' + f('26', f('00', 'br.gov.bcb.pix') + f('01', chave)) + '52040000' + '5303986' + f('54', valor.toFixed(2)) + '5802BR'
    + f('59', lim(nome, 25)) + f('60', lim(cidade, 15)) + f('62', f('05', '***')) + '6304';
  let c = 0xffff;
  for (const x of enc.encode(t)) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; }
  return t + c.toString(16).toUpperCase().padStart(4, '0');
}

// Avisos no aparelho do dono (Web Push sem conteúdo: nenhum dado do cliente passa pelo serviço de avisos).
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
async function vapid(env) {
  const ler = () => env.DB.prepare("SELECT valor FROM segredos WHERE nome = 'vapid'").first();
  let r = await ler();
  if (!r) {
    const k = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    await env.DB.prepare("INSERT OR IGNORE INTO segredos VALUES ('vapid', ?)").bind(JSON.stringify({ jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)) })).run();
    r = await ler();
  }
  return JSON.parse(r.valor);
}
async function avisar(env, origem) {
  const l = (await env.DB.prepare('SELECT endpoint FROM avisos').all()).results;
  if (!l.length) return 0;
  const v = await vapid(env), chave = await crypto.subtle.importKey('jwk', v.jwk, ALG, false, ['sign']);
  const ok = await Promise.all(l.map(async ({ endpoint }) => {
    try {
      const t = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: origem }].map(x => b64(enc.encode(JSON.stringify(x)))).join('.');
      const s = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave, enc.encode(t)));
      const r = await fetch(endpoint, { method: 'POST', headers: { Authorization: `vapid t=${t}.${s}, k=${v.pub}`, TTL: '86400', Urgency: 'high' } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM avisos WHERE endpoint = ?').bind(endpoint).run();
      if (!r.ok) console.warn('Aviso recusado:', r.status);
      return r.ok;
    } catch (e) { console.warn('Aviso falhou:', e.message); return false; }
  }));
  return ok.filter(Boolean).length;
}

const temPix = l => !!(l.pixChave && l.pixNome && l.pixCidade);

let vitrine = null;
async function loja(env) {
  const v = await versao(env.DB); if (vitrine?.v === v) return json(vitrine.corpo);
  const d = await todos(env.DB), c = { ...DEF, ...d.config.custos }, l = d.config.loja || {};
  const tem = p => p.lines.every(x => livre(d, x.m) >= x.g / p.y * (1 + c.loss / 100));
  // Só o primeiro nome e a inicial de quem comprou vão para a loja; nunca o código do pedido.
  const notas = id => {
    const a = Object.values(d.avaliacoes).filter(x => x.piece === id && !x.oculta).sort((x, y) => y.at - x.at);
    return { nota: a.length ? Math.round(a.reduce((s, x) => s + x.nota, 0) / a.length * 10) / 10 : null, votos: a.length, avaliacoes: a.slice(0, 30).map(x => ({ nome: x.nome, nota: x.nota, texto: x.texto, em: x.at })) };
  };
  const corpo = {
    nome: l.nome || '', frase: l.frase || '', whats: l.whats || '', retirada: !!l.retirada, pix: temPix(l),
    pecas: Object.entries(d.pecas).filter(([, p]) => p.pub).map(([id, p]) => ({
      id, nome: p.name, desc: p.desc || '', preco: precoUnitario(p, d.materiais, c), foto: p.foto || null, ...notas(id),
      cores: p.lines.map(x => d.materiais[x.m]?.color).filter(Boolean),
      temMaterial: tem(p),
      opcoes: cores(p, d).map(i => { const q = comCor(p, i, d); return { id: i, nome: d.materiais[i].name, cor: d.materiais[i].color, preco: precoUnitario(q, d.materiais, c), temMaterial: tem(q) }; }),
    })),
  };
  vitrine = { v, corpo };
  return json(corpo);
}

const txt = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
function lerNome(v) {
  const nome = txt(v, 120).replace(/\s+/g, ' '), p = nome.split(' ');
  if (p.length < 2 || [p[0], p.at(-1)].some(x => x.length < 2) || !/^[\p{L}\p{M}'’. -]+$/u.test(nome)) throw new Erro(400, 'Informe seu nome completo, com sobrenome.');
  return nome;
}
function lerWhats(v) {
  const n = txt(v, 30).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (!/^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(n)) throw new Erro(400, 'Confira o WhatsApp, com DDD.');
  return n;
}
function lerEmail(v) {
  const e = txt(v, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Erro(400, 'Confira o e-mail.');
  return e;
}
// Devolve null quando falta algo.
function lerEndereco(v) {
  const e = v || {}, cep = txt(e.cep, 10).replace(/\D/g, ''), uf = txt(e.uf, 2);
  const [rua, num, comp, bairro, cid] = [[e.rua, 120], [e.num, 20], [e.comp, 80], [e.bairro, 80], [e.cid, 80]].map(([v, n]) => txt(v, n).replace(/\s+/g, ' '));
  return cep.length === 8 && rua && num && bairro && cid && / (AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO) /.test(` ${uf} `) ? { cep, rua, num, comp, bairro, cid, uf } : null;
}

// Contas dos clientes. O navegador estica a senha (PBKDF2) e envia só o resultado; aqui ele é guardado com sal, nunca como chegou.
const sha = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
const aleatorio = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const lerChave = v => { if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new Erro(400, 'Confira a senha.'); return v; };
const bilhete = (v, s, u) => ({ 'Set-Cookie': `cliente=${v}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${s}${u.protocol === 'https:' ? '; Secure' : ''}` });
const tokenDe = req => /(?:^|;\s*)cliente=([0-9a-f]{64})/.exec(req.headers.get('Cookie') || '')?.[1];
async function contaDe(req, env) {
  const t = tokenDe(req); if (!t) return null;
  const c = await env.DB.prepare('SELECT c.* FROM sessoes s JOIN contas c ON c.id = s.conta WHERE s.hash = ? AND s.ate > ?').bind(await sha(t), Date.now()).first();
  return c && { ...c, dados: JSON.parse(c.dados) };
}
async function abrirSessao(env, id, u) {
  const t = aleatorio(32), dias = 60;
  await env.DB.batch([env.DB.prepare('DELETE FROM sessoes WHERE ate < ?').bind(Date.now()), env.DB.prepare('INSERT INTO sessoes VALUES (?, ?, ?)').bind(await sha(t), id, Date.now() + dias * 864e5)]);
  return json({ ok: true }, 200, bilhete(t, dias * 86400, u));
}
async function trocarSenha(env, id, chave) {
  const sal = aleatorio(16);
  await env.DB.batch([env.DB.prepare('UPDATE contas SET sal = ?, senha = ?, troca = NULL, troca_ate = NULL WHERE id = ?').bind(sal, await hmac(sal, chave), id), env.DB.prepare('DELETE FROM sessoes WHERE conta = ?').bind(id)]);
}
async function apagarConta(env, id) {
  // Os pedidos continuam com a loja, só deixam de estar ligados à conta.
  await env.DB.batch([env.DB.prepare('DELETE FROM sessoes WHERE conta = ?').bind(id), env.DB.prepare('DELETE FROM contas WHERE id = ?').bind(id),
    env.DB.prepare("UPDATE docs SET data = json_remove(data, '$.conta') WHERE json_extract(data, '$.conta') = ?").bind(id)]);
}
async function minhaConta(env, c) {
  const l = (await env.DB.prepare("SELECT data FROM docs WHERE json_extract(data, '$.conta') = ?").bind(c.id).all()).results.map(x => JSON.parse(x.data));
  const cfg = JSON.parse((await env.DB.prepare("SELECT data FROM docs WHERE path = 'config/loja'").first())?.data || '{}'), por = {};
  const feitas = new Set(l.length ? (await env.DB.prepare(`SELECT path FROM docs WHERE path IN (${l.slice(0, 90).map(() => '?').join()})`).bind(...l.sort((a, b) => b.at - a.at).slice(0, 90).map(o => `avaliacoes/${o.code}-${o.piece || '-'}`)).all()).results.map(x => x.path) : []);
  for (const o of l) {
    const p = por[o.code] ??= { codigo: o.code, em: o.at, itens: [] };
    p.itens.push({ nome: o.item, qtd: o.qty, valor: o.manual ?? null, status: o.status, analise: o.status === 'aguardando' && !!o.comp, pago: !!o.pago, entrega: o.due || '', peca: o.piece || '', cor: o.lines[0]?.m || '', avaliada: feitas.has(`avaliacoes/${o.code}-${o.piece}`) });
    if (o.status === 'aguardando' && !o.comp && o.pagar && temPix(cfg)) p.pagar = { codigo: o.code, total: o.pagar, em: o.at };
  }
  for (const p of Object.values(por)) if (p.pagar) Object.assign(p.pagar, { chave: await hmac(senha(env), 'comprovante' + p.codigo), pix: pix({ chave: cfg.pixChave, nome: cfg.pixNome, cidade: cfg.pixCidade, valor: p.pagar.total }) });
  return json({ conta: { email: c.email, ...c.dados }, pedidos: Object.values(por).sort((a, b) => b.em - a.em) });
}
async function rotaConta(req, env, u) {
  const k = req.method + ' ' + u.pathname.slice('/api/conta'.length);
  if (k === 'GET ') { const c = await contaDe(req, env); return c ? minhaConta(env, c) : json({ conta: null }); }
  if (!['POST /criar', 'POST /entrar', 'POST /sair', 'POST /nova-senha', 'POST /dados', 'POST /senha', 'POST /vincular', 'POST /cancelar', 'POST /excluir'].includes(k)) throw new Erro(404, 'Não encontrado.');
  const b = await corpo(req, 5000);
  if (k === 'POST /criar') {
    await limite(req, env, 'criar', 60, 60);
    const email = lerEmail(b.email).toLowerCase(), chave = lerChave(b.chave), dados = { nome: lerNome(b.nome), whats: lerWhats(b.whats), endereco: null }, id = crypto.randomUUID(), sal = aleatorio(16);
    const r = await env.DB.prepare('INSERT OR IGNORE INTO contas (id, email, sal, senha, dados, em) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, sal, await hmac(sal, chave), JSON.stringify(dados), Date.now()).run();
    if (!r.meta.changes) throw new Erro(409, 'Já existe uma conta com este e-mail. Entre com sua senha.');
    return abrirSessao(env, id, u);
  }
  if (k === 'POST /entrar') {
    const email = lerEmail(b.email).toLowerCase(), chave = lerChave(b.chave);
    // Por internet (a escola toda divide uma), por pessoa em cada internet e por conta no total.
    await limite(req, env, 'entrar', 200, 15); await limite(req, env, 'entrarC', 10, 15, email + '|' + origem(req)); await limite(req, env, 'entrarT', 60, 15, email);
    const c = await env.DB.prepare('SELECT id, sal, senha FROM contas WHERE email = ?').bind(email).first();
    if (!igual(await hmac(c?.sal || 'x', chave), c?.senha || '0'.repeat(64))) throw new Erro(401, 'E-mail ou senha incorretos.');
    return abrirSessao(env, c.id, u);
  }
  if (k === 'POST /sair') { const t = tokenDe(req); if (t) await env.DB.prepare('DELETE FROM sessoes WHERE hash = ?').bind(await sha(t)).run(); return json({ ok: true }, 200, bilhete('', 0, u)); }
  if (k === 'POST /nova-senha') {
    await limite(req, env, 'nova', 60, 60);
    const chave = lerChave(b.chave), c = /^[0-9a-f]{64}$/.test(b.token || '') && await env.DB.prepare('SELECT id, email FROM contas WHERE troca = ? AND troca_ate > ?').bind(await sha(b.token), Date.now()).first();
    if (!c || c.email !== b.email) throw new Erro(400, 'Este link venceu ou já foi usado. Peça outro para a loja.');
    await trocarSenha(env, c.id, chave); return abrirSessao(env, c.id, u);
  }
  const c = await contaDe(req, env); if (!c) throw new Erro(401, 'Entre na sua conta.');
  if (k === 'POST /dados') {
    const endereco = b.endereco ? lerEndereco(b.endereco) : null;
    if (b.endereco && !endereco) throw new Erro(400, 'Preencha o endereço completo ou deixe todos os campos vazios.');
    await env.DB.prepare('UPDATE contas SET dados = ? WHERE id = ?').bind(JSON.stringify({ nome: lerNome(b.nome), whats: lerWhats(b.whats), endereco }), c.id).run();
    return json({ ok: true });
  }
  if (k === 'POST /vincular') {
    await limite(req, env, 'vincular', 60, 60);
    const code = txt(b.codigo, 20).toUpperCase(), l = /^[0-9A-F]{8}$/.test(code) ? (await env.DB.prepare("SELECT json_extract(data, '$.conta') c FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ?").bind(code).all()).results : [];
    if (!l.length) throw new Erro(404, 'Não encontrei um pedido com este código.');
    if (l.some(x => x.c)) throw new Erro(409, l.some(x => x.c === c.id) ? 'Este pedido já está na sua conta.' : 'Este pedido já está em outra conta.');
    await env.DB.prepare("UPDATE docs SET data = json_set(data, '$.conta', ?) WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ? AND json_extract(data, '$.conta') IS NULL").bind(c.id, code).run();
    return json({ ok: true });
  }
  if (k === 'POST /cancelar') {
    // Só o que ainda não tem comprovante: depois disso, quem decide é a loja.
    const code = txt(b.codigo, 20).toUpperCase();
    const r = await env.DB.prepare("DELETE FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ? AND json_extract(data, '$.conta') = ? AND json_extract(data, '$.status') = 'aguardando' AND json_extract(data, '$.comp') IS NULL AND json_extract(data, '$.pago') IS NULL").bind(code, c.id).run();
    if (!r.meta.changes) throw new Erro(409, 'Este pedido não pode mais ser excluído por aqui. Fale com a loja pelo WhatsApp.');
    return json({ ok: true });
  }
  // Trocar a senha e excluir pedem a senha atual de novo.
  await limite(req, env, 'confere', 10, 15, c.id);
  if (!igual(await hmac(c.sal, lerChave(b.atual)), c.senha)) throw new Erro(403, 'A senha atual não confere.');
  if (k === 'POST /senha') { await trocarSenha(env, c.id, lerChave(b.chave)); return abrirSessao(env, c.id, u); }
  await apagarConta(env, c.id); return json({ ok: true }, 200, bilhete('', 0, u));
}

async function novoPedido(req, env, ctx) {
  const b = await corpo(req, 20000);
  if (b.site) throw new Erro(400, 'Não foi possível enviar. Atualize a página e tente de novo.'); // campo invisível: só robôs preenchem
  const client = lerNome(b.nome), contact = lerWhats(b.whats), email = lerEmail(b.email), obs = txt(b.obs, 1000), medida = txt(b.medida, 2000), endereco = b.retirar === true ? null : lerEndereco(b.endereco);
  const itens = Array.isArray(b.itens) ? b.itens : [];
  if (b.confirmou !== true) throw new Erro(400, 'Marque que você conferiu o pedido.');
  if (!itens.length && !medida) throw new Erro(400, 'Escolha uma peça ou descreva o que precisa.');
  if (itens.length > 30) throw new Erro(400, 'São no máximo 30 peças diferentes por pedido.');
  if (b.retirar !== true && !endereco) throw new Erro(400, 'Preencha o endereço de entrega completo, com CEP.');
  await limite(req, env, 'pedido', 100, 60);
  const d = await todos(env.DB);
  const conta = await contaDe(req, env);
  if (b.retirar === true && !d.config.loja?.retirada) throw new Erro(400, 'A retirada não está disponível. Informe o endereço de entrega.');
  const end = b.retirar === true ? 'Retirada' : (({ cep, rua, num, comp, bairro, cid, uf }) => [rua, num, comp, bairro, `${cid} - ${uf}`, `CEP ${cep.slice(0, 5)}-${cep.slice(5)}`].filter(Boolean).join(', '))(endereco);
  const p = { ...DEF, ...d.config.custos }, code = hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
  const base = { client, contact, email, end, obs, code, site: true, due: '', markup: p.markup, p, status: 'novo', at: Date.now(), doneAt: null, ...(conta ? { conta: conta.id } : {}) };
  const vistos = new Set(), docs = itens.map(i => {
    const y = typeof i?.id === 'string' && Object.hasOwn(d.pecas, i.id) ? d.pecas[i.id] : null, q = i?.qtd, cor = i?.cor || '', ops = y ? cores(y, d) : [];
    if (!y?.pub || vistos.has(i.id + '|' + cor) || (ops.length ? !ops.includes(cor) : cor)) throw new Erro(409, 'Uma das peças não está mais disponível. Atualize a página.');
    if (!Number.isInteger(q) || q < 1 || q > 500) throw new Erro(400, 'A quantidade deve ser de 1 a 500.');
    vistos.add(i.id + '|' + cor);
    const x = comCor(y, cor, d);
    const unit = precoUnitario(x, d.materiais, p);
    if (i.preco !== unit) throw new Erro(409, 'O preço de uma peça mudou. Atualize a página e confira o carrinho.');
    return { ...base, piece: i.id, item: x.name + (cor ? ` (${d.materiais[cor].name})` : ''), qty: q, h: x.h / x.y, min: x.min * q, extra: x.extra * q, unit, manual: r2(unit * q),
      lines: x.lines.map(l => ({ m: l.m, n: l.n, g: l.g / x.y, kg: d.materiais[l.m]?.kg || 0 })) };
  });
  if (medida) docs.push({ ...base, piece: '', item: 'Peça sob medida', obs: medida + (obs && !itens.length ? '\n\nObservações: ' + obs : ''), qty: 1, h: 0, min: 0, extra: 0, manual: null, lines: [] });
  const total = r2(docs.reduce((s, o) => s + (o.manual || 0), 0)), l = d.config.loja || {}, pagar = total > 0 && temPix(l);
  // Com Pix, o pedido fica escondido até o cliente enviar o comprovante. Abandonados somem após 30 dias.
  if (pagar) docs.forEach(o => { o.status = 'aguardando'; o.pagar = total; });
  await env.DB.prepare("DELETE FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.status') = 'aguardando' AND json_extract(data, '$.comp') IS NULL AND json_extract(data, '$.at') < ?").bind(Date.now() - 30 * 864e5).run();
  await env.DB.batch(docs.map(o => gravar(env.DB, 'pedidos/' + crypto.randomUUID(), o)));
  if (conta && !conta.dados.endereco && endereco) await env.DB.prepare('UPDATE contas SET dados = ? WHERE id = ?').bind(JSON.stringify({ ...conta.dados, endereco }), conta.id).run();
  if (!pagar) ctx.waitUntil(avisar(env, new URL(req.url).origin));
  return json({ codigo: code, total, em: base.at, chave: pagar ? await hmac(senha(env), 'comprovante' + code) : null, pix: pagar ? pix({ chave: l.pixChave, nome: l.pixNome, cidade: l.pixCidade, valor: total }) : null }, 201);
}

// Comprovantes já usados: pelo arquivo e pelo ID do Pix. Ficam registrados mesmo que o pedido seja excluído.
const ID = /^E\d{20}[A-Z0-9]{11}$/;
async function usado(db, code, hash, id) {
  if (hash) {
    const r = await db.prepare('SELECT codigo FROM usados WHERE marca = ?').bind('h:' + hash).first();
    if (r && r.codigo !== code) return r.codigo;
  }
  if (id) {
    // Mesmo banco e mesmo minuto: até 3 letras diferentes no fim é erro de leitura, não outro Pix.
    const p = 'e:' + id.slice(0, 21), l = (await db.prepare('SELECT marca, codigo FROM usados WHERE marca >= ? AND marca < ?').bind(p, p + '~').all()).results;
    const r = l.find(x => x.codigo !== code && [...x.marca.slice(23)].filter((c, i) => c !== id[21 + i]).length <= 3);
    if (r) return r.codigo;
  }
  await db.batch([hash && 'h:' + hash, id && 'e:' + id].filter(Boolean).map(m => db.prepare('INSERT OR IGNORE INTO usados VALUES (?, ?, ?)').bind(m, code, Date.now())));
  // Dois envios ao mesmo tempo: vale quem gravou primeiro.
  for (const m of [hash && 'h:' + hash, id && 'e:' + id].filter(Boolean)) { const r = await db.prepare('SELECT codigo FROM usados WHERE marca = ?').bind(m).first(); if (r.codigo !== code) return r.codigo; }
  return null;
}

async function comprovante(req, env, ctx, u) {
  await limite(req, env, 'comprovante', 100, 60);
  const code = u.searchParams.get('codigo') || '';
  if (!/^[0-9A-F]{8}$/.test(code) || !igual(await hmac(senha(env), 'comprovante' + code), u.searchParams.get('chave') || '-')) throw new Erro(403, 'Não encontrei este pedido.');
  if (+req.headers.get('Content-Length') > 1500000) throw new Erro(413, 'O arquivo é grande demais. Envie um print da tela.');
  const b = new Uint8Array(await req.arrayBuffer());
  const tipo = b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : String.fromCharCode(...b.slice(0, 5)) === '%PDF-' ? 'application/pdf' : null;
  if (!tipo || b.length > 1500000) throw new Erro(400, 'Envie uma foto, um print ou um PDF de até 1,5 MB.');
  const alvo = "path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ? AND json_extract(data, '$.status') = 'aguardando'";
  const st = await env.DB.prepare("SELECT json_extract(data, '$.status') s FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ?").bind(code).all(), vivos = st.results.filter(x => x.s !== 'cancelado');
  if (!vivos.length) throw new Erro(410, 'Este pedido não existe mais. Se você já pagou, fale com a loja pelo WhatsApp e mande o comprovante.');
  if (!vivos.some(x => x.s === 'aguardando')) throw new Erro(409, 'O comprovante deste pedido já foi recebido.');
  // O banco grátis tem 500 MB: comprovantes nunca podem ocupar o espaço dos pedidos.
  if (st.meta?.size_after > 4e8) throw new Erro(507, 'Não consegui guardar o arquivo. Mande o comprovante para a loja pelo WhatsApp.');
  const hash = hex(await crypto.subtle.digest('SHA-256', b));
  const id = u.searchParams.get('id') || '';
  // Comprovantes guardados antes deste controle: compara o arquivo.
  const velho = await env.DB.prepare('SELECT codigo FROM comprovantes WHERE codigo != ? AND length(bytes) = ? AND bytes = ?').bind(code, b.length, b).first();
  if (velho || await usado(env.DB, code, hash, ID.test(id) ? id : '')) throw new Erro(422, 'Este comprovante já foi usado em outro pedido. Cada pedido precisa do seu próprio Pix. Se houver engano, fale com a loja pelo WhatsApp.');
  // Leitura automática falhou: guarda para o dono analisar, sem dar o pedido como recebido.
  const lido = u.searchParams.get('lido') === '1';
  await env.DB.batch([
    env.DB.prepare(`INSERT OR REPLACE INTO comprovantes SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM docs WHERE ${alvo.replace('?', '?1')})`).bind(code, tipo, b),
    env.DB.prepare(`UPDATE docs SET data = json_set(json_remove(data, '$.chk'), '$.status', '${lido ? 'novo' : 'aguardando'}', '$.comp', ?, '$.hash', ?) WHERE ${alvo}`).bind(Date.now(), hash, code),
  ]);
  if (lido) ctx.waitUntil(avisar(env, u.origin));
  return json({ ok: true });
}

// Só avalia quem comprou a peça e já recebeu. Uma avaliação por peça em cada pedido.
async function avaliar(req, env) {
  await limite(req, env, 'avaliar', 60, 60);
  const b = await corpo(req, 5000), code = String(b.codigo || '').trim().toUpperCase(), id = String(b.peca || '');
  const texto = typeof b.texto === 'string' ? b.texto.trim().slice(0, 500) : '';
  if (!Number.isInteger(b.nota) || b.nota < 1 || b.nota > 5) throw new Erro(400, 'Escolha de 1 a 5 estrelas.');
  const l = /^[0-9A-F]{8}$/.test(code) && /^[\w-]{1,55}$/.test(id) ? (await env.DB.prepare("SELECT data FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = ? AND json_extract(data, '$.piece') = ?").bind(code, id).all()).results.map(x => JSON.parse(x.data)) : [];
  if (!l.length || !await env.DB.prepare('SELECT 1 FROM docs WHERE path = ?').bind('pecas/' + id).first()) throw new Erro(404, 'Não encontrei esta peça nesse pedido. Confira o código.');
  const o = l.find(x => x.status === 'entregue');
  if (!o) throw new Erro(409, 'Você poderá avaliar depois que o pedido for entregue.');
  const n = o.client.split(' '), nome = n[0] + (n.length > 1 ? ` ${n.at(-1)[0].toUpperCase()}.` : '');
  const r = await env.DB.prepare('INSERT OR IGNORE INTO docs (path, data) VALUES (?, ?)').bind(`avaliacoes/${code}-${id}`, JSON.stringify({ piece: id, code, nome, nota: b.nota, texto, at: Date.now() })).run();
  if (!r.meta.changes) throw new Erro(409, 'Você já avaliou esta peça.');
  return json({ ok: true }, 201);
}

async function rota(req, env, ctx) {
  const u = new URL(req.url), k = req.method + ' ' + u.pathname;
  // Página que não existe: leva ao painel ou à loja em vez de mostrar erro.
  if (req.method === 'GET' && !/^\/(api|foto)\//.test(u.pathname)) return Response.redirect(u.origin + (/^\/+(adm|painel)/i.test(u.pathname) ? '/admin/' : '/'), 302);
  await schema(env.DB);
  if (k === 'GET /api/loja') return loja(env);
  if (k === 'POST /api/pedidos') return novoPedido(req, env, ctx);
  if (u.pathname === '/api/conta' || u.pathname.startsWith('/api/conta/')) return rotaConta(req, env, u);
  if (k === 'POST /api/avaliacoes') return avaliar(req, env);
  if (k === 'POST /api/comprovante') return comprovante(req, env, ctx, u);
  if (req.method === 'GET' && u.pathname.startsWith('/foto/')) {
    const f = await env.DB.prepare('SELECT bytes FROM fotos WHERE id = ?').bind(u.pathname.slice(6)).first();
    if (!f) throw new Erro(404, 'Foto não encontrada.');
    return new Response(new Uint8Array(f.bytes), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }
  const cookie = (v, s) => ({ 'Set-Cookie': `sessao=${v}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${s}${u.protocol === 'https:' ? '; Secure' : ''}` });
  if (k === 'POST /api/login') {
    await limite(req, env, 'login', 10, 15);
    const s = senha(env), v = (await corpo(req, 2000)).senha;
    if (!igual(await hmac(s, 'senha' + v), await hmac(s, 'senha' + s))) throw new Erro(401, 'Senha incorreta.');
    const ate = String(Date.now() + 30 * 864e5);
    return json({ ok: true }, 200, cookie(ate + '.' + await hmac(s, 'sessao' + ate), 30 * 86400));
  }
  if (!u.pathname.startsWith('/api/admin/')) throw new Erro(404, 'Não encontrado.');
  if (!await logado(req, env)) throw new Erro(401, 'Entre com sua senha.');
  if (k === 'POST /api/admin/sair') { await corpo(req); return json({ ok: true }, 200, cookie('', 0)); }
  if (k === 'GET /api/admin/docs') {
    const v = await versao(env.DB);
    return json(u.searchParams.get('v') === v ? { igual: true } : { ...await todos(env.DB), v });
  }
  if (k === 'POST /api/admin/usado') {
    const b = await corpo(req, 1000); if (!/^[0-9A-F]{8}$/.test(b.codigo) || !ID.test(b.id)) throw new Erro(400, 'Dados inválidos.');
    return json({ outro: await usado(env.DB, b.codigo, '', b.id) });
  }
  if (k.startsWith('GET /api/admin/comprovante/')) {
    const c = await env.DB.prepare('SELECT tipo, bytes FROM comprovantes WHERE codigo = ?').bind(u.pathname.split('/').pop()).first();
    if (!c) throw new Erro(404, 'Comprovante não encontrado.');
    return new Response(new Uint8Array(c.bytes), { headers: { 'Content-Type': c.tipo, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' } });
  }
  if (k === 'GET /api/admin/contas') return json({ contas: (await env.DB.prepare('SELECT id, email, dados, em FROM contas ORDER BY em DESC').all()).results.map(c => { const d = JSON.parse(c.dados); return { id: c.id, email: c.email, nome: d.nome, whats: d.whats, em: c.em }; }) });
  const mc = /^(POST|DELETE) \/api\/admin\/contas\/([\w-]{36})(\/senha)?$/.exec(k);
  if (mc?.[1] === 'POST' && mc[3]) {
    await corpo(req); const t = aleatorio(32);
    const r = await env.DB.prepare('UPDATE contas SET troca = ?, troca_ate = ? WHERE id = ?').bind(await sha(t), Date.now() + 864e5, mc[2]).run();
    if (!r.meta.changes) throw new Erro(404, 'Esta conta não existe mais.');
    return json({ token: t });
  }
  if (mc?.[1] === 'DELETE' && !mc[3]) { await apagarConta(env, mc[2]); return json({ ok: true }); }
  if (k === 'GET /api/admin/avisos') return json({ chave: (await vapid(env)).pub });
  if (k === 'POST /api/admin/avisos') {
    const e = (await corpo(req, 5000)).endpoint;
    if (typeof e !== 'string' || !/^https:\/\//.test(e) || e.length > 1500) throw new Erro(400, 'Este aparelho não aceitou os avisos.');
    await env.DB.prepare('INSERT OR IGNORE INTO avisos VALUES (?)').bind(e).run();
    return json({ ok: true });
  }
  if (k === 'POST /api/admin/avisos/teste') { await corpo(req); return json({ enviados: await avisar(env, u.origin) }); }
  if (k.startsWith('PUT /api/admin/foto/')) {
    const id = u.pathname.slice('/api/admin/foto/'.length), b = new Uint8Array(await req.arrayBuffer());
    if (!/^[\w-]{1,64}$/.test(id) || b.length > 900000 || b[0] !== 0xff || b[1] !== 0xd8) throw new Erro(400, 'Envie uma foto JPEG de até 900 KB.');
    await env.DB.prepare('INSERT INTO fotos VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET bytes = ?2').bind(id, b).run();
    return json({ ok: true });
  }
  const path = u.pathname.slice('/api/admin/doc/'.length);
  if (!u.pathname.startsWith('/api/admin/doc/') || !DOC.test(path)) throw new Erro(404, 'Não encontrado.');
  if (req.method === 'PUT') { await gravar(env.DB, path, await corpo(req)).run(); return json({ ok: true }); }
  if (req.method === 'PATCH') {
    const r = await env.DB.prepare('UPDATE docs SET data = json_patch(data, ?2) WHERE path = ?1').bind(path, JSON.stringify(await corpo(req))).run();
    if (!r.meta.changes) throw new Erro(404, 'Este item não existe mais.');
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE path = ?').bind(path), env.DB.prepare('DELETE FROM fotos WHERE id = ?').bind(path.startsWith('pecas/') ? path.slice(6) : ''),
      env.DB.prepare("DELETE FROM docs WHERE path LIKE 'avaliacoes/%' AND json_extract(data, '$.piece') = ?").bind(path.startsWith('pecas/') ? path.slice(6) : ''),
      env.DB.prepare("DELETE FROM comprovantes WHERE NOT EXISTS (SELECT 1 FROM docs WHERE path LIKE 'pedidos/%' AND json_extract(data, '$.code') = codigo)")]);
    return json({ ok: true });
  }
  throw new Erro(405, 'Método não permitido.');
}
export default {
  async fetch(req, env, ctx) {
    try { return await rota(req, env, ctx); }
    catch (e) {
      if (e instanceof Erro) return json({ erro: e.message }, e.status);
      console.error(e); return json({ erro: 'Algo deu errado. Tente de novo.' }, 500);
    }
  },
};
