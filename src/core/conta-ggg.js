// Olho de Horus — Conexão oficial com a conta GGG / Path of Exile 2 (Etapa 2: Login + Personagens + Log)
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://www.pathofexile.com';
const BASE_POE2 = 'https://pathofexile2.com';
const URL_POE2_CHARS = `${BASE_POE2}/my-account/characters`;

// Títulos de desafio Cloudflare em inglês e português
const RE_CLOUDFLARE = /just a moment|um momento|attention required|checking your browser|aguarde um momento|verificando/i;
const RE_POE2_CHARS_URL = /^https:\/\/(www\.)?pathofexile2\.com\/my-account\/characters(\/|\?|#|$)/i;

function ehCloudflare(titulo) {
  return RE_CLOUDFLARE.test(String(titulo || ''));
}

function ehUrlAuth(url) {
  const u = String(url || '').toLowerCase();
  return (
    u.includes('/login') ||
    u.includes('/oauth/') ||
    u.includes('/authorize') ||
    u.includes('challenges.cloudflare.com')
  );
}

function paginaPoe2Pronta(url, titulo) {
  const u = String(url || '');
  return RE_POE2_CHARS_URL.test(u) && !ehUrlAuth(u) && !ehCloudflare(titulo);
}

function normalizarAccountHash(acc) {
  if (!acc) return null;
  return String(acc).replace(/-(\d{3,6})$/, '#$1');
}

function normalizarPersonagem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = raw.name || raw.characterName || raw.character_name;
  if (typeof name !== 'string' || !name.trim()) return null;

  const classe =
    raw.class ||
    raw.className ||
    raw.class_name ||
    raw.ascendancyClassName ||
    (typeof raw.ascendancy === 'string' ? raw.ascendancy : '') ||
    '';

  const level = Number(raw.level ?? raw.lvl ?? 0) || 0;
  const league =
    (typeof raw.league === 'string' ? raw.league : raw.league?.name || raw.league?.id) ||
    raw.realm ||
    'PoE 2';

  return {
    name: name.trim(),
    class: String(classe || ''),
    level,
    league: String(league || 'PoE 2'),
    experience: Number(raw.experience || 0) || 0,
    realm: raw.realm || 'poe2',
    id: raw.id || undefined,
  };
}

function pareceItemPersonagem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const temNome = typeof (item.name || item.characterName) === 'string' && String(item.name || item.characterName).trim().length > 0;
  if (!temNome) return false;
  const temCampoChar =
    item.level !== undefined ||
    item.class !== undefined ||
    item.className !== undefined ||
    item.ascendancyClass !== undefined ||
    item.experience !== undefined;
  return temCampoChar;
}

// Procura recursivamente por um array de personagens dentro de qualquer payload JSON
function encontrarPersonagensNoJson(obj, prof = 0) {
  if (!obj || prof > 6) return null;
  if (Array.isArray(obj)) {
    if (obj.length > 0 && obj.every((x) => pareceItemPersonagem(x))) {
      return obj.map(normalizarPersonagem).filter(Boolean);
    }
    for (const item of obj) {
      const achou = encontrarPersonagensNoJson(item, prof + 1);
      if (achou && achou.length) return achou;
    }
    return null;
  }
  if (typeof obj === 'object') {
    if (Array.isArray(obj.characters) && obj.characters.length && obj.characters.some(pareceItemPersonagem)) {
      return obj.characters.map(normalizarPersonagem).filter(Boolean);
    }
    for (const k of Object.keys(obj)) {
      const achou = encontrarPersonagensNoJson(obj[k], prof + 1);
      if (achou && achou.length) return achou;
    }
  }
  return null;
}

function encontrarAccountNoJson(obj, prof = 0) {
  if (!obj || typeof obj !== 'object' || prof > 5) return null;
  if (typeof obj.accountName === 'string' && obj.accountName.trim()) return obj.accountName.trim();
  if (obj.account && typeof obj.account.name === 'string' && obj.account.name.trim()) return obj.account.name.trim();
  if (typeof obj.name === 'string' && obj.discriminator && /^\d+$/.test(String(obj.discriminator))) {
    return `${obj.name}#${obj.discriminator}`;
  }
  for (const k of Object.keys(obj)) {
    if (k === 'characters') continue;
    const v = obj[k];
    if (v && typeof v === 'object') {
      const achou = encontrarAccountNoJson(v, prof + 1);
      if (achou) return achou;
    }
  }
  return null;
}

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
      log('info', `Sessão salva (${id === 'POE2_SESSION' ? 'POE2_SESSION' : `${id.slice(0, 6)}…`})`);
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
        await part.clearStorageData({ storages: ['cookies', 'localstorage'] });
      } catch {}
    }
    return { conectado: false };
  }

  async function capturarCookiesSessao(part) {
    if (!part) return null;
    try {
      const [c1, c2] = await Promise.all([
        part.cookies.get({ url: BASE, name: 'POESESSID' }).catch(() => []),
        part.cookies.get({ url: BASE_POE2, name: 'POESESSID' }).catch(() => []),
      ]);
      const achado = [...(c1 || []), ...(c2 || [])].find((x) => x && x.value);
      if (achado && achado.value) return achado.value;
    } catch {}
    return null;
  }

  // Anexa interceptador CDP (Network) na janela para capturar respostas JSON/XHR de personagens
  function anexarInterceptadorRede(win) {
    const wc = win.webContents;
    const pendentes = new Map();
    const capturados = {
      chars: [],
      accountName: null,
      endpoints: [],
    };
    let anexado = false;

    const onMessage = async (_event, method, params) => {
      if (method === 'Network.responseReceived') {
        const res = params.response || {};
        const url = res.url || '';
        const mime = String(res.mimeType || '').toLowerCase();
        const relevante =
          (mime.includes('json') ||
            /character|account|profile|api|graphql/i.test(url)) &&
          /pathofexile2?\.com/i.test(url) &&
          !/\.(js|css|png|jpg|jpeg|webp|svg|woff2?|ico)(\?|$)/i.test(url);
        if (relevante) {
          pendentes.set(params.requestId, { url, status: res.status, mime });
        }
      } else if (method === 'Network.loadingFinished') {
        const info = pendentes.get(params.requestId);
        if (!info) return;
        pendentes.delete(params.requestId);
        try {
          if (win.isDestroyed() || !wc.debugger.isAttached()) return;
          const bodyRes = await wc.debugger.sendCommand('Network.getResponseBody', {
            requestId: params.requestId,
          });
          const texto = bodyRes.base64Encoded
            ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
            : String(bodyRes.body || '');

          const trimmed = texto.trim();
          if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return;
          let json;
          try { json = JSON.parse(trimmed); } catch { return; }

          capturados.endpoints.push({ url: info.url, status: info.status, len: trimmed.length });
          log('info', `XHR PoE2 capturado (${info.status})`, {
            url: info.url,
            len: trimmed.length,
            amostra: trimmed.slice(0, 180),
          });

          const acc = encontrarAccountNoJson(json);
          if (acc && !capturados.accountName) {
            capturados.accountName = normalizarAccountHash(acc);
          }
          const chars = encontrarPersonagensNoJson(json);
          if (chars && chars.length) {
            capturados.chars = chars;
            log('info', `Personagens extraídos via XHR (${chars.length})`, { url: info.url });
          }
        } catch (e) {
          // Alguns bodies de redirect/preflight não têm conteúdo; ignorar silenciosamente
          if (!/No resource with given identifier/i.test(String(e.message || ''))) {
            log('warn', 'Erro ao ler body XHR', { url: info.url, erro: e.message });
          }
        }
      }
    };

    try {
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
      }
      anexado = true;
      wc.debugger.on('message', onMessage);
      wc.debugger.sendCommand('Network.enable').catch((e) => {
        log('warn', 'Falha em Network.enable', e.message);
      });
    } catch (e) {
      log('warn', 'Não foi possível anexar debugger de rede', e.message);
    }

    const desconectarDebugger = () => {
      if (!anexado) return;
      anexado = false;
      try {
        if (!win.isDestroyed() && wc.debugger.isAttached()) {
          wc.debugger.removeListener('message', onMessage);
          wc.debugger.detach();
        }
      } catch {}
    };

    return { capturados, desconectarDebugger };
  }

  // Extrai personagens e nome da conta do estado JS / scripts JSON / DOM renderizado em pathofexile2.com
  async function extrairDoDomPoe2(win) {
    if (!win || win.isDestroyed()) return { chars: [], via: 'destruida' };
    return win.webContents.executeJavaScript(`
      (() => {
        const url = location.href;
        const title = document.title;
        const textSample = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 320);

        let accountName = null;
        const accLink = document.querySelector('a[href*="/account/view-profile/"], a[href*="/my-account"]');
        if (accLink) {
          const m = (accLink.getAttribute('href') || '').match(/\\/account\\/view-profile\\/([^"/?#]+)/);
          if (m) accountName = decodeURIComponent(m[1]);
        }
        if (!accountName) {
          const bodyTxt = document.body?.innerText || '';
          const mHash = bodyTxt.match(/([A-Za-z0-9_]{2,24}#\\d{3,6})/);
          if (mHash) accountName = mHash[1];
        }

        const pareceChar = (x) => x && typeof x === 'object' && !Array.isArray(x) &&
          typeof (x.name || x.characterName) === 'string' &&
          (x.level !== undefined || x.class !== undefined || x.className !== undefined || x.ascendancyClass !== undefined);

        const buscarEmObj = (obj, prof = 0) => {
          if (!obj || prof > 6) return null;
          if (Array.isArray(obj)) {
            if (obj.length && obj.every(pareceChar)) return obj;
            for (const it of obj) { const r = buscarEmObj(it, prof + 1); if (r) return r; }
            return null;
          }
          if (typeof obj === 'object') {
            if (Array.isArray(obj.characters) && obj.characters.length && obj.characters.some(pareceChar)) {
              return obj.characters;
            }
            for (const k of Object.keys(obj)) {
              const r = buscarEmObj(obj[k], prof + 1);
              if (r) return r;
            }
          }
          return null;
        };

        // 1. Estado global (Next.js / Nuxt / Hydration)
        const globais = [window.__NEXT_DATA__, window.__NUXT__, window.__INITIAL_STATE__, window.__APOLLO_STATE__];
        for (const g of globais) {
          const achou = buscarEmObj(g);
          if (achou && achou.length) return { via: 'poe2-global-state', url, title, accountName, textSample, chars: achou };
        }

        // 2. Scripts JSON embutidos
        const scripts = Array.from(document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__'));
        for (const s of scripts) {
          try {
            const parsed = JSON.parse(s.textContent || '');
            const achou = buscarEmObj(parsed);
            if (achou && achou.length) return { via: 'poe2-script-json', url, title, accountName, textSample, chars: achou };
          } catch {}
        }

        // 3. Regex no HTML para JSON inline
        const html = document.documentElement.innerHTML || '';
        const matches = [
          html.match(/"characters"\\s*:\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/),
          html.match(/characters\\s*[:=]\\s*(\\[\\s*\\{[\\s\\S]*?\\}\\s*\\])/),
        ];
        for (const m of matches) {
          if (m) {
            try {
              const arr = JSON.parse(m[1]);
              if (Array.isArray(arr) && arr.length) return { via: 'poe2-html-json', url, title, accountName, textSample, chars: arr };
            } catch {}
          }
        }

        // 4. DOM renderizado (cards, tabelas, listas de personagens)
        const seletores = [
          '[class*="character"]',
          '[data-testid*="character"]',
          '.character-row',
          '.character-card',
          'table tbody tr',
          'main li',
        ];
        const vistos = new Set();
        const chars = [];
        for (const el of document.querySelectorAll(seletores.join(','))) {
          const t = (el.innerText || '').trim();
          if (!t || t.length > 220) continue;
          const lv = t.match(/(?:Level|Nível|Lvl|Lv\\.?)\\s*(\\d{1,3})/i);
          if (!lv) continue;
          const lines = t.split(/\\n+/).map((s) => s.trim()).filter(Boolean);
          if (lines.length < 2) continue;
          const name = lines[0];
          if (vistos.has(name)) continue;
          vistos.add(name);
          chars.push({
            name,
            level: parseInt(lv[1], 10) || 0,
            class: lines.find((l) => l !== name && !/level|nível|lvl|league|liga|standard|hardcore|ssf|dawn|abyss/i.test(l)) || '',
            league: lines.find((l) => /standard|league|liga|hardcore|ssf|dawn|abyss|early access/i.test(l)) || 'PoE 2',
          });
        }
        return { via: 'poe2-dom', url, title, accountName, textSample, chars };
      })()
    `);
  }

  // Abre https://pathofexile2.com/my-account/characters (visível ou oculto com promoção automática para visível)
  // conclui Cloudflare + OAuth interno e captura personagens via XHR e/ou DOM.
  function carregarPoe2Characters({ visivelInicial = false, permitirMostrar = true, timeoutOcultoMs = 12000, timeoutVisivelMs = 180000 } = {}) {
    return new Promise((resolve) => {
      const part = getPartition();
      if (!BrowserWindow || !part) {
        resolve({ ok: false, chars: [], erro: 'BrowserWindow indisponível.' });
        return;
      }

      const win = new BrowserWindow({
        show: visivelInicial,
        width: 960,
        height: 740,
        title: 'Path of Exile 2 — Conectar e Carregar Personagens',
        autoHideMenuBar: true,
        alwaysOnTop: visivelInicial,
        webPreferences: {
          partition: 'persist:ggg',
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      if (visivelInicial) {
        try { win.setAlwaysOnTop(true, 'floating'); } catch {}
      }

      const { capturados, desconectarDebugger } = anexarInterceptadorRede(win);
      let concluido = false;
      let visivel = visivelInicial;
      let coletando = false;
      let timerOculto = null;
      let timerTotal = null;
      let intervaloCheck = null;

      const mostrarParaUsuario = (motivo) => {
        if (visivel || !permitirMostrar || win.isDestroyed() || concluido) return;
        visivel = true;
        clearTimeout(timerOculto);
        log('info', `Exibindo janela PoE 2 para o usuário (${motivo})`);
        try {
          win.setAlwaysOnTop(true, 'floating');
          win.show();
          win.focus();
        } catch {}
      };

      const finalizar = (resultado) => {
        if (concluido) return;
        concluido = true;
        clearTimeout(timerOculto);
        clearTimeout(timerTotal);
        clearInterval(intervaloCheck);
        desconectarDebugger();
        if (!win.isDestroyed()) {
          try { win.close(); } catch {}
        }
        resolve(resultado);
      };

      const coletarDadosQuandoPronto = async () => {
        if (coletando || concluido || win.isDestroyed()) return;
        const urlAtual = win.webContents.getURL() || '';
        const titulo = win.webContents.getTitle() || '';

        if (!paginaPoe2Pronta(urlAtual, titulo)) {
          if ((ehCloudflare(titulo) || ehUrlAuth(urlAtual)) && !visivel && permitirMostrar) {
            mostrarParaUsuario(ehCloudflare(titulo) ? `Cloudflare: ${titulo}` : `Auth/OAuth: ${urlAtual.slice(0, 70)}`);
          }
          return;
        }

        coletando = true;
        log('info', 'Página PoE 2 pronta! Aguardando XHR/hidratação…', { urlAtual, titulo });

        // Salva cookie de sessão assim que chegou em pathofexile2.com/my-account/characters
        const sid = await capturarCookiesSessao(part);
        if (sid) {
          salvarSessao(sid);
        } else if (!carregarSessao()) {
          salvarSessao('POE2_SESSION');
        }
        salvarMeta({ poe2Ok: true });

        // Polling curto (até 6s) esperando XHR ou DOM popular os personagens
        let domRes = { chars: [], via: 'poe2-dom', url: urlAtual, title: titulo };
        for (let tentativa = 0; tentativa < 12; tentativa++) {
          if (concluido || win.isDestroyed()) return;
          if (capturados.chars.length > 0) break;
          await new Promise((r) => setTimeout(r, 500));
          try {
            domRes = await extrairDoDomPoe2(win);
            if (domRes && domRes.chars && domRes.chars.length > 0) break;
          } catch (e) {
            log('warn', 'Erro temporário ao ler DOM PoE 2', e.message);
          }
        }

        const accountName = normalizarAccountHash(
          capturados.accountName || domRes?.accountName || lerMeta().accountName || null
        );
        if (accountName) salvarMeta({ accountName });

        const charsBrutos = capturados.chars.length > 0 ? capturados.chars : (domRes?.chars || []);
        const chars = charsBrutos.map(normalizarPersonagem).filter(Boolean);
        const via = capturados.chars.length > 0 ? 'poe2-xhr' : (domRes?.via || 'poe2-dom');

        log('info', 'Leitura pathofexile2.com concluída', {
          via,
          qtd: chars.length,
          accountName,
          endpointsXhr: capturados.endpoints.length,
          url: domRes?.url || urlAtual,
          title: domRes?.title || titulo,
          amostra: domRes?.textSample,
        });

        if (chars.length > 0) {
          const ordenados = chars.sort((a, b) => (b.level || 0) - (a.level || 0));
          salvarCacheChars(ordenados, accountName);
          finalizar({ ok: true, conectado: true, chars: ordenados, accountName, via, url: urlAtual, title: titulo });
        } else {
          finalizar({
            ok: true,
            conectado: true,
            chars: [],
            accountName,
            via,
            url: domRes?.url || urlAtual,
            title: domRes?.title || titulo,
            amostra: domRes?.textSample || '',
            endpointsXhr: capturados.endpoints,
          });
        }
      };

      const onNavegacao = () => {
        if (concluido || win.isDestroyed()) return;
        const urlAtual = win.webContents.getURL() || '';
        const titulo = win.webContents.getTitle() || '';
        log('info', 'Navegação PoE 2', { urlAtual, titulo, visivel });
        if (paginaPoe2Pronta(urlAtual, titulo)) {
          coletarDadosQuandoPronto();
        } else if (!visivel && permitirMostrar && (ehCloudflare(titulo) || ehUrlAuth(urlAtual))) {
          mostrarParaUsuario(ehCloudflare(titulo) ? `Cloudflare (${titulo})` : 'Redirecionamento Login/OAuth');
        }
      };

      win.webContents.on('did-finish-load', onNavegacao);
      win.webContents.on('did-navigate', onNavegacao);
      win.webContents.on('did-navigate-in-page', onNavegacao);
      win.webContents.on('page-title-updated', (_e, titulo) => {
        if (concluido || win.isDestroyed()) return;
        const urlAtual = win.webContents.getURL() || '';
        if (paginaPoe2Pronta(urlAtual, titulo)) {
          coletarDadosQuandoPronto();
        } else if (!visivel && permitirMostrar && ehCloudflare(titulo)) {
          mostrarParaUsuario(`Cloudflare (${titulo})`);
        }
      });

      // Verificação periódica para casos em que o título/URL muda após redirect OAuth sem disparar did-finish-load
      intervaloCheck = setInterval(() => {
        if (concluido || win.isDestroyed()) return;
        const urlAtual = win.webContents.getURL() || '';
        const titulo = win.webContents.getTitle() || '';
        if (paginaPoe2Pronta(urlAtual, titulo)) {
          coletarDadosQuandoPronto();
        }
      }, 1200);

      if (!visivelInicial) {
        timerOculto = setTimeout(() => {
          if (concluido || win.isDestroyed() || coletando) return;
          if (permitirMostrar) {
            mostrarParaUsuario('Timeout em modo oculto');
          } else {
            finalizar({
              ok: false,
              chars: [],
              url: win.webContents.getURL(),
              title: win.webContents.getTitle(),
              erro: 'Verificação do Cloudflare ou login PoE 2 necessária.',
            });
          }
        }, timeoutOcultoMs);
      }

      timerTotal = setTimeout(() => {
        if (concluido) return;
        log('warn', 'Timeout total aguardando pathofexile2.com/my-account/characters');
        finalizar({
          ok: false,
          chars: [],
          url: win.isDestroyed() ? '' : win.webContents.getURL(),
          title: win.isDestroyed() ? '' : win.webContents.getTitle(),
          erro: 'Tempo esgotado aguardando autenticação no pathofexile2.com.',
        });
      }, timeoutVisivelMs);

      win.on('closed', async () => {
        if (concluido) return;
        const sid = await capturarCookiesSessao(part);
        if (sid) salvarSessao(sid);
        const ok = !!carregarSessao();
        log('info', 'Janela PoE 2 fechada pelo usuário', { ok });
        finalizar({ ok, conectado: ok, cancelado: !ok, chars: [] });
      });

      log('info', 'Abrindo pathofexile2.com/my-account/characters', { visivelInicial });
      win.loadURL(URL_POE2_CHARS);
    });
  }

  // Fluxo principal de login: abre diretamente https://pathofexile2.com/my-account/characters
  // para concluir Cloudflare + OAuth interno do PoE 2 na partição persist:ggg.
  async function abrirLogin() {
    fecharApiWin();
    log('info', 'Iniciando login oficial direto em pathofexile2.com/my-account/characters');
    const res = await carregarPoe2Characters({
      visivelInicial: true,
      permitirMostrar: true,
      timeoutVisivelMs: 240000,
    });
    return {
      ok: !!res.conectado,
      conectado: !!res.conectado,
      cancelado: !!res.cancelado,
      erro: res.erro || null,
      chars: res.chars || [],
      accountName: res.accountName || null,
    };
  }

  async function garantirCookieNaParticao(part, sid) {
    if (!part || !sid || sid === 'POE2_SESSION') return;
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
        if (u.startsWith(urlDestino) && !ehUrlAuth(u) && !ehCloudflare(t) && urlDestino === `${BASE}/`) {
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
        const u = w.webContents.getURL() || '';
        const t = w.webContents.getTitle() || '';
        if (ehCloudflare(t) || ehUrlAuth(u)) {
          log('warn', 'Cloudflare ou auth detectado na janela API, aguardando…', { u, t });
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

  function extrairLista(res) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.characters)) return res.characters;
    return null;
  }

  async function listarPersonagens(forcar = false) {
    log('info', 'Iniciando listarPersonagens', { forcar });
    const cache = lerCacheChars();
    if (!forcar && cache && (Date.now() - (cache.atualizadoEm || 0)) < 10 * 60 * 1000) {
      log('info', 'Retornando personagens do cache local', { qtd: cache.chars.length });
      return { chars: cache.chars, accountName: cache.accountName, diag: ['Usando cache local (< 10 min).'] };
    }

    const meta = lerMeta();
    const ate = Math.max(bloqueadoAte, meta.bloqueadoAte || 0);
    if (Date.now() < ate) {
      const seg = Math.ceil((ate - Date.now()) / 1000);
      log('warn', `Rate limit ativo (${seg}s restantes)`);
      if (cache) {
        return { chars: cache.chars, accountName: cache.accountName, diag: [`Rate limit GGG ativo (${seg}s). Exibindo cache.`] };
      }
      throw new Error(`Limite de requisições da GGG ativo (HTTP 429). Aguarde ${seg}s.`);
    }

    const diag = [];

    // 1. Fonte principal PoE 2: https://pathofexile2.com/my-account/characters (XHR + DOM)
    // Se a sessão do PoE 2 ainda não foi concluída ou bater em Cloudflare/OAuth, promove a janela para visível.
    const poe2Res = await carregarPoe2Characters({
      visivelInicial: false,
      permitirMostrar: true,
      timeoutOcultoMs: 9000,
      timeoutVisivelMs: 180000,
    });

    const accountHash = normalizarAccountHash(poe2Res.accountName || lerMeta().accountName || null);

    if (poe2Res.chars && poe2Res.chars.length) {
      return {
        chars: poe2Res.chars,
        accountName: accountHash,
        diag: [`Carregado via ${poe2Res.via || 'pathofexile2.com'} (${poe2Res.chars.length} personagens)`],
      };
    }

    diag.push(
      `pathofexile2.com (${poe2Res.via || 'erro'}): 0 chars (url: ${poe2Res.url || '?'}, titulo: ${poe2Res.title || '?'}${poe2Res.erro ? `, erro: ${poe2Res.erro}` : ''})`
    );

    // 2. Fallback único na API legada (caso exista POESESSID válido)
    const sid = carregarSessao();
    if (sid && sid !== 'POE2_SESSION') {
      const qAcc = accountHash ? encodeURIComponent(accountHash) : null;
      const rota = qAcc
        ? `/character-window/get-characters?accountName=${qAcc}&realm=poe2`
        : '/character-window/get-characters?realm=poe2';
      try {
        const r = await browserFetch(rota);
        if (r.status === 429) {
          const waitSec = Math.max(30, parseInt(r.retryAfter || '60', 10) || 60);
          bloqueadoAte = Date.now() + waitSec * 1000;
          salvarMeta({ bloqueadoAte });
          diag.push(`${rota}: HTTP 429 (aguarde ${waitSec}s)`);
        } else if (r.ok) {
          const res = JSON.parse(r.text);
          const lista = extrairLista(res);
          if (lista && lista.length) {
            const ordenados = lista.map(normalizarPersonagem).filter(Boolean).sort((a, b) => (b.level || 0) - (a.level || 0));
            salvarCacheChars(ordenados, accountHash);
            log('info', `Personagens carregados via fallback ${rota}`, { qtd: ordenados.length });
            return { chars: ordenados, accountName: accountHash, diag };
          }
          diag.push(`${rota}: 0 chars`);
        } else {
          diag.push(`${rota}: HTTP ${r.status}`);
        }
      } catch (e) {
        diag.push(`${rota}: ${e.message}`);
      }
    }

    return { chars: [], accountName: accountHash, diag };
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
