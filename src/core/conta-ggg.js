// Olho de Horus — Conexão oficial com a conta GGG (Etapa 2: Login + Lista de Personagens)
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://www.pathofexile.com';

function criar({ pastaDados, safeStorage, fetchFn, BrowserWindow, session }) {
  const arqSessao = path.join(pastaDados, 'ggg-sessao.bin');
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
        return;
      }
      const dados = safeStorage && safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(id)
        : Buffer.from(id, 'utf8');
      fs.writeFileSync(arqSessao, dados);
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
          if (!urlAtual.startsWith(BASE) || urlAtual.includes('/login')) return;
          const cookies = await part.cookies.get({ url: BASE, name: 'POESESSID' });
          const c = cookies && cookies.find((x) => x.value);
          if (c && c.value) {
            salvarSessao(c.value);
            finalizar({ ok: true, conectado: true });
          }
        } catch {}
      };

      win.webContents.on('did-navigate', checarCookie);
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

  // Janela oculta na mesma origem (https://www.pathofexile.com) para passar pelo Cloudflare/WAF naturalmente
  function garantirApiWin() {
    if (apiWin && !apiWin.isDestroyed()) {
      const u = apiWin.webContents.getURL() || '';
      if (u.startsWith(BASE) && !u.includes('/login')) return Promise.resolve(apiWin);
    }
    fecharApiWin();
    return new Promise((resolve, reject) => {
      if (!BrowserWindow) {
        reject(new Error('BrowserWindow indisponível.'));
        return;
      }
      const w = new BrowserWindow({
        show: false,
        width: 800,
        height: 600,
        webPreferences: {
          partition: 'persist:ggg',
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      apiWin = w;
      let resolvido = false;
      const timer = setTimeout(() => {
        if (!resolvido) {
          resolvido = true;
          resolve(w);
        }
      }, 10000);

      w.webContents.once('did-finish-load', () => {
        clearTimeout(timer);
        if (!resolvido) {
          resolvido = true;
          resolve(w);
        }
      });
      w.webContents.once('did-fail-load', (_e, _code, desc) => {
        clearTimeout(timer);
        if (!resolvido) {
          resolvido = true;
          reject(new Error(`Falha ao carregar pathofexile.com: ${desc}`));
        }
      });
      w.on('closed', () => {
        if (apiWin === w) apiWin = null;
      });
      w.loadURL(`${BASE}/my-account`);
    });
  }

  async function browserFetch(caminho) {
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
      const res = await w.webContents.executeJavaScript(`
        (async () => {
          const r = await fetch(${JSON.stringify(caminho)}, {
            credentials: 'include',
            headers: { 'Accept': 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' }
          });
          const text = await r.text();
          return { status: r.status, ok: r.ok, url: r.url, text };
        })()
      `);
      return res;
    }

    const r = await fetchFn(`${BASE}${caminho}`, {
      headers: { Accept: 'application/json', Cookie: `POESESSID=${sid}` },
    });
    return { status: r.status, ok: r.ok, url: r.url, text: await r.text() };
  }

  async function apiGet(caminho) {
    const r = await browserFetch(caminho);
    if (r.status === 401) {
      const e = new Error('Sessão da GGG expirada (HTTP 401). Reconecte sua conta.');
      e.expirada = true;
      throw e;
    }
    if (r.status === 403) {
      const e = new Error('Acesso negado pela API GGG (HTTP 403). Desconecte e reconecte sua conta.');
      e.expirada = true;
      throw e;
    }
    if (!r.ok) throw new Error(`Erro da API GGG (HTTP ${r.status})`);
    try {
      return JSON.parse(r.text);
    } catch {
      const e = new Error('Resposta inesperada do pathofexile.com (não-JSON). Tente reconectar.');
      e.expirada = true;
      throw e;
    }
  }

  async function obterNomeConta() {
    try {
      const r = await browserFetch('/my-account');
      if (r.ok && r.text) {
        const m1 = r.text.match(/\/account\/view-profile\/([^"/?#<]+)/);
        if (m1 && m1[1]) return decodeURIComponent(m1[1]);
        const m2 = r.text.match(/"name"\s*:\s*"([^"]+)"/);
        if (m2 && m2[1]) return m2[1];
      }
    } catch {}
    return null;
  }

  function extrairLista(res) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.characters)) return res.characters;
    return null;
  }

  async function listarPersonagens() {
    const diag = [];
    const rotas = [
      '/character-window/get-characters?realm=poe2',
      '/character-window/get-characters',
    ];

    for (const rota of rotas) {
      try {
        const res = await apiGet(rota);
        const lista = extrairLista(res);
        if (lista && lista.length) {
          return { chars: lista.sort((a, b) => (b.level || 0) - (a.level || 0)), accountName: null, diag };
        }
        if (res && res.error) {
          diag.push(`${rota}: ${res.error.message || JSON.stringify(res.error)}`);
        } else {
          diag.push(`${rota}: vazio (${Array.isArray(res) ? '0' : typeof res})`);
        }
      } catch (e) {
        if (e.semSessao || e.expirada) throw e;
        diag.push(`${rota}: ${e.message}`);
      }
    }

    const accountName = await obterNomeConta();
    if (accountName) {
      const q = encodeURIComponent(accountName);
      for (const rota of [
        `/character-window/get-characters?accountName=${q}&realm=poe2`,
        `/character-window/get-characters?accountName=${q}`,
      ]) {
        try {
          const res = await apiGet(rota);
          const lista = extrairLista(res);
          if (lista && lista.length) {
            return { chars: lista.sort((a, b) => (b.level || 0) - (a.level || 0)), accountName, diag };
          }
          diag.push(`${rota}: ${res && res.error ? res.error.message : '0 chars'}`);
        } catch (e) {
          if (e.semSessao || e.expirada) throw e;
          diag.push(`${rota}: ${e.message}`);
        }
      }
    }

    return { chars: [], accountName, diag };
  }

  return {
    estaConectado,
    abrirLogin,
    desconectar,
    listarPersonagens,
  };
}

module.exports = { criar };
