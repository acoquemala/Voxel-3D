// Liga o painel à API da loja, com a mesma interface de dados que ele já usava.
{
  let versao = '', dados = null, texto = '', ouvintes = [], espera = null;
  const chamar = async (metodo, url, corpo, tipo = 'application/json') => {
    const r = await fetch(url, { method: metodo, headers: corpo === undefined ? {} : { 'Content-Type': tipo }, body: corpo === undefined ? undefined : tipo === 'application/json' ? JSON.stringify(corpo) : corpo });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.erro || 'Sem conexão com o servidor.'), { status: r.status });
    return j;
  };
  const entrar = () => espera ??= new Promise(ok => {
    const d = document.createElement('dialog');
    d.setAttribute('aria-labelledby', 'lt');
    d.innerHTML = '<form><h2 id="lt">Entrar no painel</h2><label>Senha<input id="l-s" type="password" autocomplete="current-password" required></label><p class="bad" id="l-e" role="alert" style="margin-top:10px"></p><p style="margin-top:14px"><button class="p">Entrar</button></p></form>';
    document.body.append(d); d.oncancel = e => e.preventDefault(); d.showModal();
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      try { await chamar('POST', '/api/login', { senha: d.querySelector('#l-s').value }); d.close(); d.remove(); espera = null; ok(); }
      catch (x) { d.querySelector('#l-e').textContent = x.message; }
    };
  });
  const com = async f => { for (;;) try { return await f(); } catch (e) { if (e.status !== 401) throw e; await entrar(); } };
  const ler = async () => {
    const j = await com(() => chamar('GET', '/api/admin/docs?v=' + versao)); if (j.igual) return;
    versao = j.v; delete j.v; const t = JSON.stringify(j);
    if (t !== texto) { texto = t; dados = j; ouvintes.forEach(f => f()); }
  };
  const foto = p => { const [c, id] = p.split('/'), v = dados[c][id]; return { id, exists: !!v, data: () => v && { ...v }, metadata: { fromCache: false } }; };
  const mudar = async (m, p, v) => { await com(() => chamar(m, '/api/admin/doc/' + p, v)); await ler().catch(() => {}); };
  const ouvir = f => { ouvintes.push(f); f(); };
  const doc = p => ({ id: p.split('/')[1], set: v => mudar('PUT', p, v), update: v => mudar('PATCH', p, v), delete: () => mudar('DELETE', p), onSnapshot: f => ouvir(() => f(foto(p))) });
  const db = {
    doc,
    collection: c => ({ doc: () => doc(c + '/' + crypto.randomUUID()), onSnapshot: f => ouvir(() => f({ docs: Object.keys(dados[c]).map(i => foto(c + '/' + i)), metadata: { fromCache: false } })) }),
    foto: (id, blob) => com(() => chamar('PUT', '/api/admin/foto/' + id, blob, 'image/jpeg')),
    usado: (codigo, id) => com(() => chamar('POST', '/api/admin/usado', { codigo, id })),
    contas: (m, u = '', v) => com(() => chamar(m, '/api/admin/contas' + u, v)),
    avisos: (m, u, v) => com(() => chamar(m, '/api/admin/avisos' + u, v)),
    sair: async () => { await chamar('POST', '/api/admin/sair', {}); location.reload(); },
  };
  window.claude = { use: async () => {
    for (;;) try { await ler(); break; } catch { await new Promise(r => setTimeout(r, 4000)); }
    setInterval(() => { if (!document.hidden && !espera) ler().catch(() => {}); }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !espera) ler().catch(() => {}); });
    return db;
  } };
}
