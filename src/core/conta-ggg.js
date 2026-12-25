// Olho de Horus — Conexão oficial com a conta GGG (Etapa 2: Login + Lista de Personagens + Log)
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://www.pathofexile.com';
const BASE_POE2 = 'https://pathofexile2.com';

function criar({ pastaDados, safeStorage, fetchFn, BrowserWindow, session, logger }) {
  const arqSessao = path.join(pastaDados, 'ggg-sessao.bin');
  const arqMeta = path.join(pastaDados, 'ggg-meta.json');
  const arqCache = path.join(pastaDados, 'ggg-chars-cache.json');
  let sessaoId = null;
  let apiWin = null;
  let bloqueadoAte = 0;

  const log = (nivel, msg, extra) => {
    if (logger && typeof logger[nivel] === 'function') logger[nivel]('GGG', msg, extra);
  };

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
        if (fs.existsSync(arqCache)) fs.unlinkSync(arqCache);
        log('info', 'Sessão removida localmente');
        return;
      }
      const dados = safeStorage && safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(id)
        : Buffer.from(id, 'utf8');
      fs.writeFileSync(arqSessao, dados);
      log('info', `Sessão POESESSID salva (${id.slice(0, 6)}…)`);
    } catch (e) {
      log('erro', 'Falha ao salvar sessão', e.message);
    }
  }

  function lerMeta() {
    try { return JSON.parse(fs.readFileSync(arqMeta, 'utf8')); } catch { return {}; }
  }

  function salvarMeta(obj) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      fs.writeFileSync(arqMeta, JSON.stringify({ ...lerMeta(), ...obj }));
    } catch {}
  }

  function lerCacheChars() {
    try {
      const c = JSON.parse(fs.readFileSync(arqCache, 'utf8'));
      if (c && Array.isArray(c.chars) && c.chars.length) return c;
    } catch {}
    return null;
  }

  function salvarCacheChars(chars, accountName) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      fs.writeFileSync(arqCache, JSON.stringify({ chars, accountName, atualizadoEm: Date.now() }));
    } catch {}
  }

  function estaConectado() {
    return !!carregarSessao();
  }

  async function desconectar() {
    fecharApiWin();
    bloqueadoAte = 0;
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
    log('info', 'Abrindo janela oficial de login GGG');
    return new Promise((resolve) => {
      const part = getPartition();
      if (!BrowserWindow || !part) {
        log('erro', 'BrowserWindow ou partition indisponível');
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
          log('info', 'Login navegado', { urlAtual, titulo });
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
              if (acc) {
                salvarMeta({ accountName: acc });
                log('info', 'Conta detectada no login', acc);
              }
            } catch {}
            finalizar({ ok: true, conectado: true });
          }
        } catch (e) {
          log('erro', 'Erro ao checar cookie no login', e.message);
        }
      };

      win.webContents.on('did-finish-load', checarCookie);
      win.on('closed', async () => {
        try {
          const cookies = await part.cookies.get({ url: BASE, name: 'POESESSID' });
          const c = cookies && cookies.find((x) => x.value);
          if (c && c.value) salvarSessao(c.value);
        } catch {}
        const ok = !!carregarSessao();
        log('info', 'Janela de login fechada', { ok });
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

  function garantirApiWin(urlDestino = `${BASE}/`) {
    return new Promise((resolve, reject) => {
      if (!BrowserWindow) {
        reject(new Error('BrowserWindow indisponível.'));
        return;
      }
      if (apiWin && !apiWin.isDestroyed()) {
        const u = apiWin.webContents.getURL() || '';
        const t = apiWin.webContents.getTitle() || '';
        if (u.startsWith(urlDestino) && !u.includes('/login') && !/just a moment/i.test(t) && urlDestino === `${BASE}/`) {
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
        log('info', 'Janela API pronta', { url: w.webContents.getURL(), titulo: w.webContents.getTitle() });
        resolve(w);
      };

      const timer = setTimeout(() => {
        log('warn', 'Timeout aguardando did-finish-load na janela API', urlDestino);
        concluir();
      }, 12000);

      const onLoad = () => {
        const t = w.webContents.getTitle() || '';
        if (/just a moment/i.test(t)) {
          log('warn', 'Cloudflare challenge detectado, aguardando…', t);
          return;
        }
        w.webContents.removeListener('did-finish-load', onLoad);
        concluir();
      };
      w.webContents.on('did-finish-load', onLoad);
      log('info', 'Carregando URL na janela oculta', urlDestino);
      w.loadURL(urlDestino);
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
      log('info', `GET ${caminho}`);
      const res = await w.webContents.executeJavaScript(`
        (async () => {
          const r = await fetch(${JSON.stringify(caminho)}, {
            method: 'GET',
            credentials: 'include',
            headers: { 'Accept': 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' }
          });
          const retryAfter = r.headers.get('retry-after');
          const rlState = r.headers.get('x-rate-limit-account-state') || r.headers.get('x-rate-limit-ip-state') || '';
          const text = await r.text();
          return { status: r.status, ok: r.ok, retryAfter, rlState, text };
        })()
      `);
      log(res.ok ? 'info' : 'warn', `Resposta ${caminho}`, {
        status: res.status,
        rlState: res.rlState || undefined,
        retryAfter: res.retryAfter || undefined,
        body: String(res.text || '').slice(0, 180),
      });
      return res;
    }

    const r = await fetchFn(`${BASE}${caminho}`, {
      headers: { Accept: 'application/json', Cookie: `POESESSID=${sid}` },
    });
    return {
      status: r.status,
      ok: r.ok,
      retryAfter: r.headers.get('retry-after'),
      rlState: r.headers.get('x-rate-limit-account-state') || '',
      text: await r.text(),
    };
  }

  function normalizarAccountHash(acc) {
    if (!acc) return null;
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
          log('info', 'accountName extraído de /my-account', acc);
          return acc;
        }
      }
    } catch (e) {
      log('warn', 'Falha ao obter accountName', e.message);
    }
    return null;
  }

  function extrairLista(res) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.characters)) return res.characters;
    return null;
  }

  // Verifica interface web oficial do PoE 2: https://pathofexile2.com/my-account/characters
  async function lerPoe2WebCharacters() {
    if (!BrowserWindow) return { chars: [], info: 'sem BrowserWindow' };
    try {
      const w = await garantirApiWin(`${BASE_POE2}/my-account/characters`);
      await new Promise((r) => setTimeout(r, 2000));
      const dados = await w.webContents.executeJavaScript(`
        (() => {
          const url = location.href;
          const title = document.title;
          const html = document.documentElement.innerHTML || '';
          const textSample = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 240);
          // Tenta capturar JSON de personagens no HTML/Next/Nuxt/React state
          const matches = [
            html.match(/"characters"\\s*:\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/),
            html.match(/characters\\s*[:=]\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/),
          ];
          for (const m of matches) {
            if (m) {
              try {
                const arr = JSON.parse(m[1]);
                if (Array.isArray(arr) && arr.length) return { via: 'poe2-json', url, title, chars: arr };
              } catch {}
            }
          }
          // Tenta DOM do pathofexile2.com
          const els = Array.from(document.querySelectorAll('[class*="character"], .character-row, .character-card, tr, li'));
          const chars = [];
          for (const el of els) {
            const t = (el.innerText || '').trim();
            const lv = t.match(/(?:Level|Nível|Lvl)\\s*(\\d+)/i);
            if (lv && t.length < 180) {
              const lines = t.split(/\\n+/).map((s) => s.trim()).filter(Boolean);
              if (lines.length >= 2) {
                chars.push({
                  name: lines[0],
                  level: parseInt(lv[1], 10) || 0,
                  class: lines.find((l) => !/level|nível|league|standard|hardcore/i.test(l) && l !== lines[0]) || '',
                  league: lines.find((l) => /standard|league|hardcore|dawn|abyss|conqueror/i.test(l)) || 'PoE 2',
                });
              }
            }
          }
          return { via: 'poe2-dom', url, title, textSample, chars };
        })()
      `);
      log('info', 'Leitura pathofexile2.com/my-account/characters', {
        via: dados?.via,
        url: dados?.url,
        title: dados?.title,
        qtd: dados?.chars?.length || 0,
        amostra: dados?.textSample,
      });
      return dados || { chars: [] };
    } catch (e) {
      log('erro', 'Erro ao ler pathofexile2.com', e.message);
      return { chars: [], info: e.message };
    }
  }

  async function listarPersonagens(forcar = false) {
    log('info', 'Iniciando listarPersonagens', { forcar });
    const cache = lerCacheChars();
    if (!forcar && cache && (Date.now() - (cache.atualizadoEm || 0)) < 10 * 60 * 1000) {
      log('info', 'Retornando personagens do cache local', { qtd: cache.chars.length });
      return { chars: cache.chars, accountName: cache.accountName, diag: ['Usando cache local (< 10 min) para evitar rate limit.'] };
    }

    const meta = lerMeta();
    const ate = Math.max(bloqueadoAte, meta.bloqueadoAte || 0);
    if (Date.now() < ate) {
      const seg = Math.ceil((ate - Date.now()) / 1000);
      log('warn', `Rate limit ativo (${seg}s restantes)`);
      if (cache) {
        return { chars: cache.chars, accountName: cache.accountName, diag: [`Rate limit GGG ativo (${seg}s). Exibindo lista em cache.`] };
      }
      throw new Error(`Limite de requisições da GGG ativo (HTTP 429). Aguarde ${seg}s sem clicar para liberar.`);
    }

    const diag = [];
    const rawAcc = await obterNomeConta();
    const accountHash = normalizarAccountHash(rawAcc);
    const qAcc = accountHash ? encodeURIComponent(accountHash) : null;
    log('info', 'Conta identificada', { rawAcc, accountHash });

    const rotas = [
      qAcc ? `/character-window/get-characters?accountName=${qAcc}&realm=poe2` : '/character-window/get-characters?realm=poe2',
      qAcc ? `/character-window/get-characters?accountName=${qAcc}` : '/character-window/get-characters',
    ];

    for (let i = 0; i < rotas.length; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 1500));
      const rota = rotas[i];
      const r = await browserFetch(rota);

      if (r.status === 401) {
        const e = new Error('Sessão da GGG expirada (HTTP 401). Reconecte sua conta.');
        e.expirada = true;
        throw e;
      }

      if (r.status === 429) {
        const waitSec = Math.max(30, parseInt(r.retryAfter || '60', 10) || 60);
        bloqueadoAte = Date.now() + waitSec * 1000;
        salvarMeta({ bloqueadoAte });
        if (cache) {
          return { chars: cache.chars, accountName: cache.accountName, diag: [`HTTP 429 — aguarde ${waitSec}s. Exibindo cache.`] };
        }
        throw new Error(`Limite de requisições da GGG atingido (HTTP 429). Aguarde ${waitSec}s sem tentar novamente.`);
      }

      if (r.ok) {
        const res = JSON.parse(r.text);
        const lista = extrairLista(res);
        if (lista && lista.length) {
          const ordenados = lista.sort((a, b) => (b.level || 0) - (a.level || 0));
          salvarCacheChars(ordenados, accountHash);
          log('info', `Personagens carregados via ${rota}`, { qtd: ordenados.length });
          return { chars: ordenados, accountName: accountHash, diag };
        }
        diag.push(`${rota}: ${res && res.error ? res.error.message : `0 chars (${String(r.text).slice(0, 100)})`}`);
      } else {
        diag.push(`${rota}: HTTP ${r.status}`);
      }
    }

    // Fallback: tenta interface web oficial do PoE 2 (pathofexile2.com/my-account/characters)
    const poe2Res = await lerPoe2WebCharacters();
    if (poe2Res.chars && poe2Res.chars.length) {
      const ordenados = poe2Res.chars.sort((a, b) => (b.level || 0) - (a.level || 0));
      salvarCacheChars(ordenados, accountHash);
      return { chars: ordenados, accountName: accountHash, diag };
    }
    diag.push(`pathofexile2.com (${poe2Res.via || 'erro'}): 0 chars (url: ${poe2Res.url || '?'}, titulo: ${poe2Res.title || '?'})`);

    return { chars: [], accountName: accountHash || rawAcc, diag };
  }

  return {
    estaConectado,
    abrirLogin,
    desconectar,
    listarPersonagens,
    lerCacheChars,
  };
}

module.exports = { criar };
