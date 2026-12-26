// API da loja. O navegador do cliente nunca recebe custos, estoque nem dados de outros pedidos.
const DEF = { kwh: 0.95, watts: 120, wear: 1.5, rate: 25, loss: 5, markup: 100 };
const DOC = /^((materiais|pedidos|pecas)\/[\w-]{1,64}|config\/(custos|loja))$/;
const r2 = n => Math.round(n * 100) / 100;
const json = (o, status = 200, h = {}) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store', ...h } });
class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }

let pronto;
const schema = db => pronto ??= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, data TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS fotos (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS uso (chave TEXT NOT NULL, em INTEGER NOT NULL)'),
  db.prepare('CREATE INDEX IF NOT EXISTS uso_i ON uso (chave, em)'),
]).catch(e => { pronto = null; throw e; });

async function todos(db) {
  const out = { materiais: {}, pedidos: {}, pecas: {}, config: {} };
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

async function limite(req, env, tipo, max, min) {
  const chave = await hmac(senha(env), tipo + (req.headers.get('CF-Connecting-IP') || 'local')), agora = Date.now();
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

// Mesma conta do painel, para uma unidade.
export function precoUnitario(p, materiais, cfg) {
  if (p.manual != null) return r2(p.manual);
  const c = { ...DEF, ...cfg }, h = p.h / p.y;
  const mat = p.lines.reduce((s, l) => s + l.g / p.y * (1 + c.loss / 100) / 1000 * (materiais[l.m]?.kg || 0), 0);
  return r2((mat + h * c.watts / 1000 * c.kwh + h * c.wear + p.min / 60 * c.rate + p.extra) * (1 + c.markup / 100));
}
function livre(d, id) {
  let g = d.materiais[id]?.inG || 0;
  for (const o of Object.values(d.pedidos)) if (['aprovado', 'imprimindo', 'pronto', 'entregue'].includes(o.status))
    for (const l of o.lines) if (l.m === id) g -= l.g * o.qty * (1 + o.p.loss / 100);
  return g;
}

async function loja(env) {
  const d = await todos(env.DB), c = { ...DEF, ...d.config.custos }, l = d.config.loja || {};
  return json({
    nome: l.nome || '', frase: l.frase || '', whats: l.whats || '',
    pecas: Object.entries(d.pecas).filter(([, p]) => p.pub).map(([id, p]) => ({
      id, nome: p.name, desc: p.desc || '', preco: precoUnitario(p, d.materiais, c), foto: p.foto || null,
      cores: p.lines.map(x => d.materiais[x.m]?.color).filter(Boolean),
      temMaterial: p.lines.every(x => livre(d, x.m) >= x.g / p.y * (1 + c.loss / 100)),
    })),
  });
}

async function novoPedido(req, env) {
  const b = await corpo(req, 20000);
  if (b.site) return json({ codigo: 'OK' }); // campo invisível: só robôs preenchem
  const txt = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  const client = txt(b.nome, 120), contact = txt(b.whats, 30).replace(/\D/g, ''), obs = txt(b.obs, 1000), medida = txt(b.medida, 2000);
  const itens = Array.isArray(b.itens) ? b.itens : [];
  if (!client) throw new Erro(400, 'Informe seu nome.');
  if (contact.length < 10 || contact.length > 13) throw new Erro(400, 'Informe o WhatsApp com DDD.');
  if (!itens.length && !medida) throw new Erro(400, 'Escolha uma peça ou descreva o que precisa.');
  if (itens.length > 30) throw new Erro(400, 'São no máximo 30 peças diferentes por pedido.');
  await limite(req, env, 'pedido', 10, 60);
  const d = await todos(env.DB), p = { ...DEF, ...d.config.custos }, code = hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
  const base = { client, contact, obs, code, site: true, due: '', markup: p.markup, p, status: 'novo', at: Date.now(), doneAt: null };
  const vistos = new Set(), docs = itens.map(i => {
    const x = typeof i?.id === 'string' && Object.hasOwn(d.pecas, i.id) ? d.pecas[i.id] : null, q = i?.qtd;
    if (!x?.pub || vistos.has(i.id)) throw new Erro(409, 'Uma das peças não está mais disponível. Atualize a página.');
    if (!Number.isInteger(q) || q < 1 || q > 500) throw new Erro(400, 'A quantidade deve ser de 1 a 500.');
    vistos.add(i.id);
    const unit = precoUnitario(x, d.materiais, p);
    if (i.preco !== unit) throw new Erro(409, 'O preço de uma peça mudou. Atualize a página e confira o carrinho.');
    return { ...base, piece: i.id, item: x.name, qty: q, h: x.h / x.y, min: x.min * q, extra: x.extra * q, unit, manual: r2(unit * q),
      lines: x.lines.map(l => ({ m: l.m, n: l.n, g: l.g / x.y, kg: d.materiais[l.m]?.kg || 0 })) };
  });
  if (medida) docs.push({ ...base, piece: '', item: 'Peça sob medida', obs: medida, qty: 1, h: 0, min: 0, extra: 0, manual: null, lines: [] });
  await env.DB.batch(docs.map(o => gravar(env.DB, 'pedidos/' + crypto.randomUUID(), o)));
  return json({ codigo: code, total: r2(docs.reduce((s, o) => s + (o.manual || 0), 0)) }, 201);
}

async function rota(req, env) {
  const u = new URL(req.url), k = req.method + ' ' + u.pathname;
  await schema(env.DB);
  if (k === 'GET /api/loja') return loja(env);
  if (k === 'POST /api/pedidos') return novoPedido(req, env);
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
  if (k === 'GET /api/admin/docs') return json(await todos(env.DB));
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
    await env.DB.batch([env.DB.prepare('DELETE FROM docs WHERE path = ?').bind(path), env.DB.prepare('DELETE FROM fotos WHERE id = ?').bind(path.startsWith('pecas/') ? path.slice(6) : '')]);
    return json({ ok: true });
  }
  throw new Erro(405, 'Método não permitido.');
}
export default {
  async fetch(req, env) {
    try { return await rota(req, env); }
    catch (e) {
      if (e instanceof Erro) return json({ erro: e.message }, e.status);
      console.error(e); return json({ erro: 'Algo deu errado. Tente de novo.' }, 500);
    }
  },
};
