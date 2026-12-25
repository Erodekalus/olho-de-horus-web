// Olho de Horus — Conexão oficial com a conta GGG (Etapa 2: Login + Lista de Personagens)
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://www.pathofexile.com';

function criar({ pastaDados, safeStorage, fetchFn, BrowserWindow, session }) {
  const arqSessao = path.join(pastaDados, 'ggg-sessao.bin');
  const arqMeta = path.join(pastaDados, 'ggg-meta.json');
  let sessaoId = null;
  let apiWin = null;

  function getPartition() {
    return session ? session.fromPartition('persist:ggg') : null;
  }

  function fecharApiWin() {
    if (apiWin && !apiWin.isDestroyed()) {
      try { apiWin.close(); } catch {}
    }
    apiWin = null;
  }

  function carregarSessao() {
    if (sessaoId) return sessaoId;
    try {
      if (!fs.existsSync(arqSessao)) return null;
      const raw = fs.readFileSync(arqSessao);
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        sessaoId = safeStorage.decryptString(raw);
      } else {
        sessaoId = raw.toString('utf8');
      }
      return sessaoId || null;
    } catch {
      return null;
    }
  }

  function salvarSessao(id) {
    sessaoId = id || null;
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      if (!id) {
        if (fs.existsSync(arqSessao)) fs.unlinkSync(arqSessao);
        if (fs.existsSync(arqMeta)) fs.unlinkSync(arqMeta);
        return;
      }
      const dados = safeStorage && safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(id)
        : Buffer.from(id, 'utf8');
      fs.writeFileSync(arqSessao, dados);
    } catch {}
  }

  function lerMeta() {
    try {
      return JSON.parse(fs.readFileSync(arqMeta, 'utf8'));
    } catch {
      return {};
    }
  }

  function salvarMeta(obj) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      fs.writeFileSync(arqMeta, JSON.stringify({ ...lerMeta(), ...obj }));
    } catch {}
  }

  function estaConectado() {
    return !!carregarSessao();
  }

  async function desconectar() {
    fecharApiWin();
    salvarSessao(null);
    const part = getPartition();
    if (part) {
      try {
        await part.clearStorageData({ storages: ['cookies'] });
      } catch {}
    }
    return { conectado: false };
  }

  function abrirLogin() {
    fecharApiWin();
    return new Promise((resolve) => {
      const part = getPartition();
      if (!BrowserWindow || !part) {
        resolve({ ok: false, erro: 'Janela de login indisponível.' });
        return;
      }
      const win = new BrowserWindow({
        width: 540,
        height: 700,
        title: 'Entrar no Path of Exile (Oficial)',
        autoHideMenuBar: true,
        webPreferences: {
          partition: 'persist:ggg',
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      let concluido = false;
      const finalizar = (res) => {
        if (concluido) return;
        concluido = true;
        if (!win.isDestroyed()) win.close();
        resolve(res);
      };

      const checarCookie = async () => {
        try {
          const urlAtual = win.webContents.getURL() || '';
          const titulo = win.webContents.getTitle() || '';
          if (!urlAtual.startsWith(BASE) || urlAtual.includes('/login') || /just a moment/i.test(titulo)) return;
          const cookies = await part.cookies.get({ url: BASE, name: 'POESESSID' });
          const c = cookies && cookies.find((x) => x.value);
          if (c && c.value) {
            salvarSessao(c.value);
            try {
              const acc = await win.webContents.executeJavaScript(`
                (() => {
                  const a = document.querySelector('a[href*="/account/view-profile/"]');
                  if (a) {
                    const m = a.getAttribute('href').match(/\\/account\\/view-profile\\/([^"/?#]+)/);
                    if (m) return decodeURIComponent(m[1]);
                  }
                  return null;
                })()
              `);
              if (acc) salvarMeta({ accountName: acc });
            } catch {}
            finalizar({ ok: true, conectado: true });
          }
        } catch {}
      };

      win.webContents.on('did-finish-load', checarCookie);
      win.on('closed', async () => {
        try {
          const cookies = await part.cookies.get({ url: BASE, name: 'POESESSID' });
          const c = cookies && cookies.find((x) => x.value);
          if (c && c.value) salvarSessao(c.value);
        } catch {}
        const ok = !!carregarSessao();
        finalizar({ ok, conectado: ok, cancelado: !ok });
      });
      win.loadURL(`${BASE}/login`);
    });
  }

  async function garantirCookieNaParticao(part, sid) {
    if (!part || !sid) return;
    try {
      const cookies = await part.cookies.get({ url: BASE, name: 'POESESSID' });
      if (!cookies || !cookies.some((x) => x.value === sid)) {
        await part.cookies.set({
          url: BASE,
          name: 'POESESSID',
          value: sid,
          domain: '.pathofexile.com',
          path: '/',
          secure: true,
          httpOnly: true,
        });
      }
    } catch {}
  }

  function garantirApiWin(urlDestino = `${BASE}/my-account`) {
    return new Promise((resolve, reject) => {
      if (!BrowserWindow) {
        reject(new Error('BrowserWindow indisponível.'));
        return;
      }
      if (apiWin && !apiWin.isDestroyed()) {
        const u = apiWin.webContents.getURL() || '';
        const t = apiWin.webContents.getTitle() || '';
        if (u.startsWith(BASE) && !u.includes('/login') && !/just a moment/i.test(t) && urlDestino === `${BASE}/my-account`) {
          resolve(apiWin);
          return;
        }
      } else {
        apiWin = new BrowserWindow({
          show: false,
          width: 900,
          height: 700,
          webPreferences: {
            partition: 'persist:ggg',
            contextIsolation: true,
            nodeIntegration: false,
          },
        });
        apiWin.on('closed', () => { apiWin = null; });
      }

      const w = apiWin;
      let resolvido = false;
      const concluir = () => {
        if (resolvido) return;
        resolvido = true;
        clearTimeout(timer);
        resolve(w);
      };

      const timer = setTimeout(concluir, 12000);
      const onLoad = () => {
        const u = w.webContents.getURL() || '';
        const t = w.webContents.getTitle() || '';
        // Se cair em challenge do Cloudflare, aguarda redirecionamento
        if (/just a moment/i.test(t)) return;
        w.webContents.removeListener('did-finish-load', onLoad);
        concluir();
      };
      w.webContents.on('did-finish-load', onLoad);
      w.loadURL(urlDestino);
    });
  }

  async function browserFetch(caminho, opts = {}) {
    const sid = carregarSessao();
    if (!sid) {
      const e = new Error('Conta GGG não conectada.');
      e.semSessao = true;
      throw e;
    }

    const part = getPartition();
    await garantirCookieNaParticao(part, sid);

    if (BrowserWindow) {
      const w = await garantirApiWin();
      const method = opts.method || 'GET';
      const body = opts.body ? JSON.stringify(opts.body) : 'undefined';
      const headers = opts.headers || {
        Accept: 'application/json, text/plain, */*',
        'X-Requested-With': 'XMLHttpRequest',
      };
      return w.webContents.executeJavaScript(`
        (async () => {
          const r = await fetch(${JSON.stringify(caminho)}, {
            method: ${JSON.stringify(method)},
            credentials: 'include',
            headers: ${JSON.stringify(headers)},
            body: ${body}
          });
          const text = await r.text();
          return { status: r.status, ok: r.ok, url: r.url, text };
        })()
      `);
    }

    const r = await fetchFn(`${BASE}${caminho}`, {
      method: opts.method || 'GET',
      headers: { Accept: 'application/json', Cookie: `POESESSID=${sid}`, ...(opts.headers || {}) },
      body: opts.body,
    });
    return { status: r.status, ok: r.ok, url: r.url, text: await r.text() };
  }

  function normalizarAccountHash(acc) {
    if (!acc) return null;
    // URLs de perfil usam Nome-1234; API character-window exige Nome#1234
    return String(acc).replace(/-(\d{3,6})$/, '#$1');
  }

  async function obterNomeConta() {
    const meta = lerMeta();
    if (meta.accountName) return meta.accountName;
    try {
      const r = await browserFetch('/my-account');
      if (r.ok && r.text) {
        const m1 = r.text.match(/\/account\/view-profile\/([^"/?#<]+)/);
        if (m1 && m1[1]) {
          const acc = decodeURIComponent(m1[1]);
          salvarMeta({ accountName: acc });
          return acc;
        }
      }
    } catch {}
    return null;
  }

  function extrairLista(res) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.characters)) return res.characters;
    return null;
  }

  // Fallback: lê personagens diretamente da página HTML /account/view-profile/<conta>/characters
  async function lerPersonagensDaPagina(accountName) {
    if (!BrowserWindow || !accountName) return { chars: [], info: 'sem accountName' };
    const url = `${BASE}/account/view-profile/${encodeURIComponent(accountName)}/characters`;
    const w = await garantirApiWin(url);
    // Aguarda JS da página hidratar a lista de personagens
    await new Promise((r) => setTimeout(r, 1500));
    const dados = await w.webContents.executeJavaScript(`
      (() => {
        const html = document.documentElement.innerHTML || '';
        // 1. Tenta extrair JSON embutido em scripts da página
        const regexes = [
          /"characters"\\s*:\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/,
          /characters\\s*[:=]\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/,
        ];
        for (const rx of regexes) {
          const m = html.match(rx);
          if (m) {
            try {
              const arr = JSON.parse(m[1]);
              if (Array.isArray(arr) && arr.length) return { via: 'json', chars: arr };
            } catch {}
          }
        }
        // 2. Tenta extrair elementos DOM da lista de personagens
        const els = Array.from(document.querySelectorAll('.character, .character-list li, [data-character], .characters li'));
        const chars = els.map((el) => ({
          name: el.getAttribute('data-character') || el.querySelector('.name, h3, .characterName')?.textContent?.trim() || '',
          class: el.querySelector('.class, .characterClass, .ascendancy')?.textContent?.trim() || '',
          level: parseInt((el.querySelector('.level, .characterLevel')?.textContent || el.textContent || '').match(/(?:Level|Nível)\\s*(\\d+)/i)?.[1] || '0', 10) || 0,
          league: el.querySelector('.league')?.textContent?.trim() || '',
        })).filter((x) => x.name);
        return { via: 'dom', title: document.title, url: location.href, chars };
      })()
    `);
    return dados || { chars: [] };
  }

  async function listarPersonagens() {
    const diag = [];
    const rawAcc = await obterNomeConta();
    const accountHash = normalizarAccountHash(rawAcc);
    const qAcc = accountHash ? encodeURIComponent(accountHash) : null;

    const tentativas = [
      { rota: '/character-window/get-characters?realm=poe2', opts: {} },
      ...(qAcc ? [
        { rota: `/character-window/get-characters?accountName=${qAcc}&realm=poe2`, opts: {} },
        {
          rota: '/character-window/get-characters',
          opts: {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
            body: `accountName=${qAcc}&realm=poe2`,
          },
        },
        { rota: `/character-window/get-characters?accountName=${qAcc}`, opts: {} },
      ] : []),
      { rota: '/character-window/get-characters', opts: {} },
    ];

    for (const t of tentativas) {
      try {
        const r = await browserFetch(t.rota, t.opts);
        if (r.status === 401) {
          const e = new Error('Sessão da GGG expirada (HTTP 401). Reconecte sua conta.');
          e.expirada = true;
          throw e;
        }
        if (r.ok) {
          const res = JSON.parse(r.text);
          const lista = extrairLista(res);
          if (lista && lista.length) {
            return { chars: lista.sort((a, b) => (b.level || 0) - (a.level || 0)), accountName: accountHash, diag };
          }
          diag.push(`${t.rota}: ${res && res.error ? res.error.message : '0 chars'}`);
        } else {
          const trecho = String(r.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
          diag.push(`${t.rota}: HTTP ${r.status}${trecho ? ` (${trecho})` : ''}`);
        }
      } catch (e) {
        if (e.semSessao || e.expirada) throw e;
        diag.push(`${t.rota}: ${e.message}`);
      }
    }

    if (rawAcc) {
      try {
        const pg = await lerPersonagensDaPagina(rawAcc);
        if (pg.chars && pg.chars.length) {
          return { chars: pg.chars.sort((a, b) => (b.level || 0) - (a.level || 0)), accountName: accountHash, diag };
        }
        diag.push(`perfil(${pg.via || 'html'}): 0 chars (titulo: ${pg.title || '?'})`);
      } catch (e) {
        diag.push(`perfil: ${e.message}`);
      }
    }

    return { chars: [], accountName: accountHash || rawAcc, diag };
  }

  return {
    estaConectado,
    abrirLogin,
    desconectar,
    listarPersonagens,
  };
}

module.exports = { criar };
