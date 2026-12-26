// Pix e avisos, sem servidor: node test/unit.mjs
import assert from 'assert';
import { DatabaseSync } from 'node:sqlite';
import worker, { pix, bonito } from '../src/worker.js';
for (const [a, b] of [[5.36, 5.5], [5.77, 5.9], [6, 6], [28.89, 28.9], [19.7, 19.9], [21.45, 21.5], [9.91, 9.99], [9.996, 10], [0, 0]]) assert.equal(bonito(a), b);
const crc = t => { let c = 0xffff; for (const x of Buffer.from(t)) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); };
assert.equal(crc('123456789'), '29B1');
const k = pix({ chave: 'a@b.co', nome: 'Ana', cidade: 'Rio', valor: 5, id: 'AB12' });
assert.equal(k.slice(-4), crc(k.slice(0, -4)));

const s = new DatabaseSync(':memory:');
const st = (q, a = []) => ({ bind: (...b) => st(q, b), run: async () => ({ meta: { changes: Number(s.prepare(q).run(...a).changes) } }), all: async () => ({ results: s.prepare(q).all(...a) }), first: async () => s.prepare(q).get(...a) || null });
const env = { ADMIN_PASSWORD: 'senha-de-teste-local', DB: { prepare: st, batch: async l => { for (const x of l) await x.run(); } } };
const envios = []; globalThis.fetch = async (u, o) => { envios.push([u, o]); return new Response(null, { status: u.includes('velho') ? 410 : 201 }); };
let cookie = '', espera = [];
const api = async (m, u, b) => { const r = await worker.fetch(new Request('https://loja.test' + u, { method: m, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: b && JSON.stringify(b) }), env, { waitUntil: p => espera.push(p) }); const c = r.headers.get('Set-Cookie'); if (c) cookie = c.split(';')[0]; return r; };
assert.equal((await api('POST', '/api/login', { senha: env.ADMIN_PASSWORD })).status, 200);
for (const n of ['novo', 'velho']) assert.equal((await api('POST', '/api/admin/avisos', { endpoint: 'https://push.test/' + n })).status, 200);
assert.equal((await api('POST', '/api/admin/avisos', { endpoint: 'http://x' })).status, 400);
assert.equal((await api('POST', '/api/pedidos', { nome: 'Ana Teste', email: 'a@b.co', confirmou: true, whats: '11955550100', medida: 'x', endereco: { cep: '01001000', rua: 'R', num: '1', bairro: 'B', cid: 'C', uf: 'SP' } })).status, 201);
await Promise.all(espera); assert.equal(envios.length, 2);
const [, t, pub] = /^vapid t=(.+), k=(.+)$/.exec(envios[0][1].headers.Authorization), [h, c, a] = t.split('.'), B = x => Buffer.from(x, 'base64url');
const key = await crypto.subtle.importKey('raw', B(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, B(a), Buffer.from(h + '.' + c)));
assert.equal(JSON.parse(B(c)).aud, 'https://push.test');
assert.deepEqual(await (await api('POST', '/api/admin/avisos/teste', {})).json(), { enviados: 1 }); assert.equal(envios.length, 3);
console.log('Pix e avisos certos');
