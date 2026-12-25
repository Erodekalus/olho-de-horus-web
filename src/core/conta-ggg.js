// Olho de Horus — Conexão oficial com a conta GGG (Etapa 2: Login + Lista de Personagens)
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://www.pathofexile.com';

function criar({ pastaDados, safeStorage, fetchFn, BrowserWindow, session }) {
  const arqSessao = path.join(pastaDados, 'ggg-sessao.bin');
  let sessaoId = null;

  function getPartition() {
    return session ? session.fromPartition('persist:ggg') : null;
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

  async function apiGet(caminho) {
    const sid = carregarSessao();
    if (!sid) {
      const e = new Error('Conta GGG não conectada.');
      e.semSessao = true;
      throw e;
    }

    const part = getPartition();
    await garantirCookieNaParticao(part, sid);

    // Usar part.fetch mantém os cookies de sessão (POESESSID + cf_clearance) e o User-Agent real do navegador
    const usarPartFetch = part && typeof part.fetch === 'function';
    const r = usarPartFetch
      ? await part.fetch(`${BASE}${caminho}`, {
          credentials: 'include',
          headers: {
            Accept: 'application/json, text/plain, */*',
            'X-Requested-With': 'XMLHttpRequest',
          },
        })
      : await fetchFn(`${BASE}${caminho}`, {
          headers: {
            Accept: 'application/json',
            Cookie: `POESESSID=${sid}`,
          },
        });

    if (r.status === 401) {
      const e = new Error('Sessão da GGG expirada (HTTP 401). Reconecte sua conta.');
      e.expirada = true;
      throw e;
    }
    if (r.status === 403) {
      const cf = r.headers && typeof r.headers.get === 'function' ? r.headers.get('cf-mitigated') : null;
      const e = new Error(
        cf
          ? 'Bloqueio do Cloudflare (HTTP 403). Desconecte e faça login novamente na janela oficial.'
          : 'Acesso negado pela API GGG (HTTP 403). Desconecte e reconecte sua conta.'
      );
      e.expirada = true;
      throw e;
    }
    if (!r.ok) throw new Error(`Erro da API GGG (HTTP ${r.status})`);

    const ct = (r.headers && typeof r.headers.get === 'function' ? r.headers.get('content-type') : '') || '';
    if (!ct.includes('json')) {
      const txt = await r.text();
      try {
        return JSON.parse(txt);
      } catch {
        const e = new Error('Resposta inesperada do pathofexile.com (não-JSON). Tente reconectar.');
        e.expirada = true;
        throw e;
      }
    }
    return r.json();
  }

  async function listarPersonagens() {
    let lista;
    try {
      lista = await apiGet('/character-window/get-characters?realm=poe2');
    } catch (e) {
      if (e.semSessao || e.expirada) throw e;
      lista = await apiGet('/character-window/get-characters');
    }
    if (!Array.isArray(lista)) return [];
    return lista.sort((a, b) => (b.level || 0) - (a.level || 0));
  }

  return {
    estaConectado,
    abrirLogin,
    desconectar,
    listarPersonagens,
  };
}

module.exports = { criar };
