// Pix e avisos, sem servidor: node test/unit.mjs
import assert from 'assert';
import { DatabaseSync } from 'node:sqlite';
import worker, { pix, bonito, faixa } from '../src/worker.js';
for (const [a, b] of [[5.36, 5.5], [5.77, 5.9], [6, 6], [28.89, 28.9], [19.7, 19.9], [21.45, 21.5], [9.91, 9.99], [9.996, 10], [0, 0]]) assert.equal(bonito(a), b);
await import('../public/comprovante.js');
const av = (t, v) => avaliarComprovante(t, v).ok;
assert(av('Comprovante de Pix R$ 1.310,00', 1310) && av('PIX ENVIADO RS 5,50', 5.5) && av('Transferência realizada Valor: 131.00', 131));
assert(!av('Pix agendado R$ 5,50', 5.5) && !av('Pix R$ 15,50', 5.5) && !av('Comprovante de agendamento Pix R$ 5,50', 5.5) && !av('foto do gato 5,50', 5.5) && !av('', 5.5) && !av('Pix copia e cola R$ 5,50', 5.5) && !av('Pix em processamento R$ 5,50', 5.5));
const crc = t => { let c = 0xffff; for (const x of Buffer.from(t)) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); };
assert.equal(crc('123456789'), '29B1');
const k = pix({ chave: 'a@b.co', nome: 'Ana', cidade: 'Rio', valor: 5 }); assert(k.includes('62070503***6304'));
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

// Varredura de falhas
assert.equal(faixa('2001:db8:1:2::9'), faixa('2001:db8:1:2:a:b:c:d')); assert.notEqual(faixa('2001:db8:1:3::9'), faixa('2001:db8:1:2::9')); assert.equal(faixa('1.2.3.4'), '1.2.3.4');
const J = async (...x) => { const r = await api(...x); return [r.status, await r.json()]; }, base = { nome: 'Ana Teste', email: 'a@b.co', confirmou: true, whats: '11955550100', endereco: { cep: '01001000', rua: 'R', num: '1', bairro: 'B', cid: 'C', uf: 'SP' } };
await api('PUT', '/api/admin/doc/materiais/m', { name: 'PLA', color: '#000000', kg: 100, min: 0, inG: 1000 }); await api('PUT', '/api/admin/doc/config/loja', { pixChave: 'a@b.co', pixNome: 'Ana', pixCidade: 'Rio' });
await api('PUT', '/api/admin/doc/pecas/p', { name: 'Vaso', pub: true, y: 1, h: 1, min: 0, extra: 0, manual: 10, cores: [], lines: [{ m: 'm', g: 10, n: 'PLA' }] });
assert.equal((await J('GET', '/api/loja'))[1].pecas[0].preco, 10); await api('PATCH', '/api/admin/doc/pecas/p', { manual: 12 }); assert.equal((await J('GET', '/api/loja'))[1].pecas[0].preco, 12, 'a vitrine mudou junto');
const d1 = (await J('GET', '/api/admin/docs'))[1]; assert.deepEqual((await J('GET', '/api/admin/docs?v=' + d1.v))[1], { igual: true });
assert.equal((await J('POST', '/api/pedidos', { ...base, medida: 'x', site: 'robo' }))[0], 400);
await J('POST', '/api/pedidos', { ...base, medida: 'Engrenagem', obs: 'Tenho pressa' });
const d2 = (await J('GET', '/api/admin/docs?v=' + d1.v))[1]; assert(Object.values(d2.pedidos).some(o => /Engrenagem/.test(o.obs) && /Tenho pressa/.test(o.obs)), 'observação preservada');
const pedir = async () => (await J('POST', '/api/pedidos', { ...base, itens: [{ id: 'p', qtd: 1, preco: 12 }] }))[1], subir = async (j, t = '%PDF-1') => (await worker.fetch(new Request(`https://loja.test/api/comprovante?lido=0&codigo=${j.codigo}&chave=${j.chave}`, { method: 'POST', body: t }), env, { waitUntil: x => espera.push(x) })).status;
const achar = async c => Object.entries((await J('GET', '/api/admin/docs'))[1].pedidos).find(([, o]) => o.code === c), p1 = await pedir(), p2 = await pedir(), p3 = await pedir();
assert.equal(await subir(p1), 200); assert.equal(await subir(p2), 200); assert.equal((await achar(p1.codigo))[1].hash, (await achar(p2.codigo))[1].hash); assert((await achar(p1.codigo))[1].comp > 1);
await api('DELETE', '/api/admin/doc/pedidos/' + (await achar(p3.codigo))[0]); assert.equal(await subir(p3), 410);
await api('PATCH', '/api/admin/doc/pedidos/' + (await achar(p2.codigo))[0], { status: 'aprovado' }); assert.equal(await subir(p2, '%PDF-outro'), 409); assert.equal(await subir({ ...p1, codigo: p2.codigo }), 403);
console.log('Pix e avisos certos');
