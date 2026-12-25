// Olho de Horus — Conexão oficial com a conta GGG (Etapa 2: Login + Lista de Personagens)
'use strict';

const fs = require('fs');
const path = require('path');

const UA = `OlhoDeHorus/${require('../../package.json').version}`;
const BASE = 'https://www.pathofexile.com';

function criar({ pastaDados, safeStorage, fetchFn, BrowserWindow, session }) {
  const arqSessao = path.join(pastaDados, 'ggg-sessao.bin');
  let sessaoId = null;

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
    if (session) {
      try {
        const s = session.fromPartition('persist:ggg');
        await s.clearStorageData({ storages: ['cookies'] });
      } catch {}
    }
    return { conectado: false };
  }

  function abrirLogin() {
    return new Promise((resolve) => {
      if (!BrowserWindow || !session) {
        resolve({ ok: false, erro: 'Janela de login indisponível.' });
        return;
      }
      const part = session.fromPartition('persist:ggg');
      const win = new BrowserWindow({
        width: 520,
        height: 680,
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
          const cookies = await part.cookies.get({ domain: 'pathofexile.com', name: 'POESESSID' });
          const c = cookies && cookies.find((x) => x.value);
          if (c && c.value) {
            salvarSessao(c.value);
            finalizar({ ok: true, conectado: true });
          }
        } catch {}
      };

      win.webContents.on('did-navigate', checarCookie);
      win.webContents.on('did-finish-load', checarCookie);
      win.on('closed', () => finalizar({ ok: !!carregarSessao(), conectado: !!carregarSessao(), cancelado: !carregarSessao() }));
      win.loadURL(`${BASE}/login`);
    });
  }

  async function apiGet(caminho) {
    const sid = carregarSessao();
    if (!sid) {
      const e = new Error('Conta GGG não conectada.');
      e.semSessao = true;
      throw e;
    }
    const r = await fetchFn(`${BASE}${caminho}`, {
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        Cookie: `POESESSID=${sid}`,
      },
    });
    if (r.status === 401 || r.status === 403) {
      const e = new Error('Sessão da GGG expirada. Reconecte sua conta.');
      e.expirada = true;
      throw e;
    }
    if (!r.ok) throw new Error(`Erro da API GGG (HTTP ${r.status})`);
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
