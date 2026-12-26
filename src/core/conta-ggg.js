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

const RARIDADE_MAP = {
  0: 'normal',
  1: 'magic',
  2: 'rare',
  3: 'unique',
  4: 'gem',
  5: 'currency',
  6: 'divination',
  7: 'quest',
  8: 'prophecy',
  9: 'relic',
};

function normalizarSlotInventario(invId) {
  const s = String(invId || '').trim();
  const low = s.toLowerCase();
  if (low === 'weapon' || low === 'mainhand') return 'Weapon';
  if (low === 'offhand' || low === 'weapon2') return 'Offhand';
  if (low === 'helm' || low === 'helmet') return 'Helm';
  if (low === 'bodyarmour' || low === 'body' || low === 'chest') return 'BodyArmour';
  if (low === 'gloves') return 'Gloves';
  if (low === 'boots') return 'Boots';
  if (low === 'amulet') return 'Amulet';
  if (low === 'ring' || low === 'ring1' || low === 'leftring') return 'Ring';
  if (low === 'ring2' || low === 'rightring') return 'Ring2';
  if (low === 'belt') return 'Belt';
  if (low.includes('flask')) return 'Flask';
  if (low.includes('charm')) return 'Charm';
  if (low === 'weapon2') return 'Weapon2';
  if (low === 'offhand2') return 'Offhand2';
  return s || 'Outro';
}

function normalizarItemPoe(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').replace(/<<[^>]+>>/g, '').trim();
  const typeLine = String(raw.typeLine || raw.baseType || raw.base_type || '').replace(/<<[^>]+>>/g, '').trim();
  if (!name && !typeLine) return null;

  const frameType = Number(raw.frameType ?? raw.rarity ?? 0);
  const raridade = typeof raw.rarity === 'string'
    ? raw.rarity.toLowerCase()
    : (RARIDADE_MAP[frameType] || 'normal');

  const slot = normalizarSlotInventario(raw.inventoryId || raw.slot || '');
  const toTextList = (arr) => (Array.isArray(arr) ? arr.map((x) => (typeof x === 'string' ? x : (x?.text || x?.displayString || ''))).filter(Boolean) : []);

  const socketedItems = Array.isArray(raw.socketedItems)
    ? raw.socketedItems.map(normalizarGemaPoe).filter(Boolean)
    : [];

  return {
    id: raw.id || undefined,
    slot,
    inventoryId: raw.inventoryId || raw.slot || slot,
    name: name || typeLine,
    typeLine: name ? typeLine : '',
    raridade,
    frameType,
    ilvl: Number(raw.ilvl || raw.itemLevel || 0) || 0,
    icon: raw.icon || '',
    implicitMods: toTextList(raw.implicitMods),
    explicitMods: toTextList(raw.explicitMods),
    enchantMods: toTextList(raw.enchantMods),
    fracturedMods: toTextList(raw.fracturedMods),
    craftedMods: toTextList(raw.craftedMods),
    runeMods: toTextList(raw.runeMods),
    corrupted: Boolean(raw.corrupted),
    socketedItems,
    propriedades: Array.isArray(raw.properties)
      ? raw.properties.map((p) => ({
          name: p?.name || '',
          val: Array.isArray(p?.values) ? p.values.map((v) => v?.[0]).filter(Boolean).join(', ') : '',
        })).filter((p) => p.name)
      : [],
  };
}

function normalizarGemaPoe(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || raw.typeLine || raw.baseType || '').replace(/<<[^>]+>>/g, '').trim();
  if (!name) return null;
  let level = Number(raw.level || 0) || 0;
  let quality = Number(raw.quality || 0) || 0;
  if (Array.isArray(raw.properties)) {
    for (const p of raw.properties) {
      const pn = String(p?.name || '').toLowerCase();
      const val = Array.isArray(p?.values) && p.values[0] ? String(p.values[0][0] || '') : '';
      const num = parseInt(val.replace(/[^\d]/g, ''), 10);
      if (!level && pn.includes('level') && num) level = num;
      if (!quality && pn.includes('quality') && num) quality = num;
    }
  }
  const support = Boolean(raw.support || raw.isSupport || /support/i.test(raw.typeLine || raw.baseType || ''));
  return {
    name,
    typeLine: String(raw.typeLine || '').trim(),
    level,
    quality,
    support,
    icon: raw.icon || '',
    socket: raw.socket ?? null,
  };
}

function extrairSkillsDeItens(items) {
  const grupos = [];
  for (const it of (items || [])) {
    if (!it.socketedItems || !it.socketedItems.length) continue;
    grupos.push({
      origem: it.name || it.slot,
      slot: it.slot,
      gemas: it.socketedItems,
    });
  }
  return grupos;
}

function extrairSkillsDeJson(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const rawSkills = obj.skills || obj.skillGems || obj.gems || (obj.character && obj.character.skills);
  if (!Array.isArray(rawSkills) || !rawSkills.length) return [];
  const grupos = [];
  for (const sk of rawSkills) {
    if (!sk || typeof sk !== 'object') continue;
    const gemas = [];
    if (sk.activeGem || sk.active) {
      const g = normalizarGemaPoe(sk.activeGem || sk.active);
      if (g) gemas.push(g);
    }
    const suportes = sk.supportGems || sk.supports || sk.socketedItems || [];
    if (Array.isArray(suportes)) {
      for (const sp of suportes) {
        const g = normalizarGemaPoe({ ...sp, support: sp?.support ?? true });
        if (g) gemas.push(g);
      }
    }
    if (!gemas.length) {
      const g = normalizarGemaPoe(sk);
      if (g) gemas.push(g);
    }
    if (gemas.length) {
      grupos.push({
        origem: sk.name || sk.label || gemas[0].name,
        slot: sk.slot || 'Skill',
        gemas,
      });
    }
  }
  return grupos;
}

function extrairPassivasDeJson(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const alvo = obj.passiveSkills || obj.passives || (obj.character && obj.character.passives) || obj;
  const hashes = Array.isArray(alvo.hashes)
    ? alvo.hashes
    : (Array.isArray(alvo.hashes_ex) ? alvo.hashes_ex : null);
  const items = Array.isArray(alvo.items) ? alvo.items.length : 0;
  const hasNodes = alvo.nodes && typeof alvo.nodes === 'object';

  if (!hashes && !hasNodes) return null;

  const nomesChave = [];
  if (hasNodes) {
    for (const k of Object.keys(alvo.nodes)) {
      const n = alvo.nodes[k];
      if (n && (n.isKeystone || n.isNotable) && n.name) {
        nomesChave.push({ name: n.name, tipo: n.isKeystone ? 'Keystone' : 'Notable' });
      }
    }
  }

  return {
    total: hashes ? hashes.length : Object.keys(alvo.nodes || {}).length,
    hashes: hashes ? hashes.slice(0, 400) : [],
    hashesEx: Array.isArray(alvo.hashes_ex) ? alvo.hashes_ex.slice(0, 100) : [],
    ascendancy: alvo.ascendancy || alvo.ascendancyClass || null,
    jewels: items,
    destaques: nomesChave.slice(0, 40),
  };
}

function encontrarItemsNoJson(obj, prof = 0) {
  if (!obj || prof > 6) return null;
  if (Array.isArray(obj)) {
    const pareceItem = (x) => x && typeof x === 'object' && !Array.isArray(x) &&
      (x.typeLine || x.baseType) &&
      (x.inventoryId || x.slot || x.frameType !== undefined || Array.isArray(x.explicitMods));
    if (obj.length > 0 && obj.filter(pareceItem).length >= Math.min(2, obj.length)) {
      return obj.filter(pareceItem).map(normalizarItemPoe).filter(Boolean);
    }
    for (const it of obj) {
      const r = encontrarItemsNoJson(it, prof + 1);
      if (r && r.length) return r;
    }
    return null;
  }
  if (typeof obj === 'object') {
    if (Array.isArray(obj.items) && obj.items.length) {
      const norm = obj.items.map(normalizarItemPoe).filter(Boolean);
      if (norm.length) return norm;
    }
    if (Array.isArray(obj.equipment) && obj.equipment.length) {
      const norm = obj.equipment.map(normalizarItemPoe).filter(Boolean);
      if (norm.length) return norm;
    }
    for (const k of Object.keys(obj)) {
      if (k === 'socketedItems') continue;
      const r = encontrarItemsNoJson(obj[k], prof + 1);
      if (r && r.length) return r;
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
      items: [],
      skills: [],
      passivas: null,
      rawJsons: [],
    };
    let anexado = false;

    const onMessage = async (_event, method, params) => {
      if (method === 'Network.responseReceived') {
        const res = params.response || {};
        const url = res.url || '';
        const mime = String(res.mimeType || '').toLowerCase();
        const relevante =
          (mime.includes('json') ||
            /character|account|profile|item|passive|skill|gem|equipment|api|graphql/i.test(url)) &&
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

          const chaves = json && !Array.isArray(json) && typeof json === 'object'
            ? Object.keys(json).slice(0, 12)
            : (Array.isArray(json) ? [`array(${json.length})`] : []);

          capturados.endpoints.push({ url: info.url, status: info.status, len: trimmed.length, chaves });
          log('info', `XHR PoE2 capturado (${info.status})`, {
            url: info.url,
            len: trimmed.length,
            chaves,
            amostra: trimmed.slice(0, 160),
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

          const itens = encontrarItemsNoJson(json);
          if (itens && itens.length && itens.length >= capturados.items.length) {
            capturados.items = itens;
            log('info', `Itens extraídos via XHR (${itens.length})`, { url: info.url });
          }

          const sks = extrairSkillsDeJson(json);
          if (sks && sks.length && sks.length >= capturados.skills.length) {
            capturados.skills = sks;
            log('info', `Habilidades extraídas via XHR (${sks.length})`, { url: info.url });
          }

          const pass = extrairPassivasDeJson(json);
          if (pass && (!capturados.passivas || pass.total > capturados.passivas.total)) {
            capturados.passivas = pass;
            log('info', `Passivas extraídas via XHR (${pass.total})`, { url: info.url });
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

  function arqCacheDetalhes(nomeChar) {
    const slug = String(nomeChar || '').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    return path.join(pastaDados, `ggg-det-${slug}.json`);
  }

  function lerCacheDetalhes(nomeChar) {
    try {
      const c = JSON.parse(fs.readFileSync(arqCacheDetalhes(nomeChar), 'utf8'));
      if (c && c.charName) return c;
    } catch {}
    return null;
  }

  function salvarCacheDetalhes(nomeChar, dados) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      fs.writeFileSync(arqCacheDetalhes(nomeChar), JSON.stringify({ ...dados, atualizadoEm: Date.now() }));
    } catch {}
  }

  // Etapa 3: Carrega equipamentos, habilidades (gemas) e árvore passiva do personagem selecionado
  // 1) Tenta navegar/clicar no personagem dentro de https://pathofexile2.com/my-account/characters (interceptando XHR via CDP)
  // 2) Fallback: endpoints legados get-items / get-passive-skills na mesma sessão
  async function obterDetalhesPersonagem(nomeChar, forcar = false) {
    const charName = String(nomeChar || '').trim();
    if (!charName) throw new Error('Nenhum personagem selecionado.');

    const cache = lerCacheDetalhes(charName);
    if (!forcar && cache && (Date.now() - (cache.atualizadoEm || 0)) < 10 * 60 * 1000) {
      log('info', `Retornando detalhes em cache para ${charName}`);
      return cache;
    }

    const diag = [];
    let items = [];
    let skills = [];
    let passivas = null;
    let urlFinal = `${URL_POE2_CHARS}/${encodeURIComponent(charName)}`;
    let endpoints = [];

    if (BrowserWindow) {
      log('info', `Iniciando captura Etapa 3 para "${charName}"`);
      const resPoe2 = await new Promise((resolve) => {
        const win = new BrowserWindow({
          show: false,
          width: 1024,
          height: 760,
          title: `Path of Exile 2 — ${charName}`,
          autoHideMenuBar: true,
          webPreferences: {
            partition: 'persist:ggg',
            contextIsolation: true,
            nodeIntegration: false,
          },
        });

        const { capturados, desconectarDebugger } = anexarInterceptadorRede(win);
        let concluido = false;
        let visivel = false;
        let clicou = false;
        let coletando = false;
        let timerOculto = null;
        let timerTotal = null;

        const mostrar = (motivo) => {
          if (visivel || concluido || win.isDestroyed()) return;
          visivel = true;
          clearTimeout(timerOculto);
          log('info', `Exibindo janela PoE 2 (detalhes: ${motivo})`);
          try {
            win.setAlwaysOnTop(true, 'floating');
            win.show();
            win.focus();
          } catch {}
        };

        const finalizar = (out) => {
          if (concluido) return;
          concluido = true;
          clearTimeout(timerOculto);
          clearTimeout(timerTotal);
          desconectarDebugger();
          if (!win.isDestroyed()) {
            try { win.close(); } catch {}
          }
          resolve(out);
        };

        const tentarAbrirPersonagem = async () => {
          if (coletando || concluido || win.isDestroyed()) return;
          const urlAtual = win.webContents.getURL() || '';
          const titulo = win.webContents.getTitle() || '';
          if (ehCloudflare(titulo) || ehUrlAuth(urlAtual)) {
            mostrar(ehCloudflare(titulo) ? `Cloudflare: ${titulo}` : 'Auth/OAuth');
            return;
          }
          if (!/^https:\/\/(www\.)?pathofexile2\.com\/my-account\/characters/i.test(urlAtual)) return;

          coletando = true;
          log('info', `Página de personagens pronta para detalhes de "${charName}"`, { urlAtual });

          // Aguarda um pouco pelos XHR iniciais
          await new Promise((r) => setTimeout(r, 1500));

          // Tenta clicar no link/card do personagem se ainda não houver itens capturados
          if (!clicou && capturados.items.length === 0) {
            clicou = true;
            try {
              const clicouInfo = await win.webContents.executeJavaScript(`
                (() => {
                  const alvo = ${JSON.stringify(charName)}.toLowerCase();
                  // 1. Link direto para o personagem
                  const links = Array.from(document.querySelectorAll('a[href*="character"], a[href*="/my-account/"]'));
                  for (const a of links) {
                    const txt = (a.innerText || '').trim().toLowerCase();
                    const href = (a.getAttribute('href') || '').toLowerCase();
                    if (txt.includes(alvo) || href.includes(encodeURIComponent(alvo)) || href.includes(alvo)) {
                      a.click();
                      return { clicou: true, tipo: 'link', href: a.getAttribute('href') };
                    }
                  }
                  // 2. Card/botão contendo o nome exato do personagem
                  const els = Array.from(document.querySelectorAll('button, [role="button"], [class*="character"], li, tr'));
                  for (const el of els) {
                    const txt = (el.innerText || '').trim().toLowerCase();
                    if (txt && txt.length < 180 && txt.includes(alvo)) {
                      el.click();
                      return { clicou: true, tipo: 'elemento', tag: el.tagName };
                    }
                  }
                  return { clicou: false };
                })()
              `);
              log('info', 'Tentativa de abrir personagem no PoE 2', clicouInfo);
            } catch (e) {
              log('warn', 'Erro ao tentar clicar no personagem', e.message);
            }

            // Aguarda XHR após clique (até 4.5s)
            for (let i = 0; i < 9; i++) {
              if (concluido || win.isDestroyed()) return;
              if (capturados.items.length > 0 && capturados.passivas) break;
              await new Promise((r) => setTimeout(r, 500));
            }
          }

          // Extrai o que estiver em __NEXT_DATA__ / scripts JSON caso XHR não tenha trazido tudo
          let inlineRes = { items: [], skills: [], passivas: null, url: win.webContents.getURL() };
          try {
            inlineRes = await win.webContents.executeJavaScript(`
              (() => {
                const url = location.href;
                const scripts = Array.from(document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__'));
                const textos = scripts.map((s) => s.textContent || '').filter(Boolean);
                return { url, title: document.title, scriptsCount: textos.length, textSample: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 260) };
              })()
            `);
          } catch {}

          finalizar({
            items: capturados.items,
            skills: capturados.skills,
            passivas: capturados.passivas,
            endpoints: capturados.endpoints,
            url: inlineRes?.url || urlAtual,
            title: inlineRes?.title || titulo,
            amostra: inlineRes?.textSample || '',
          });
        };

        win.webContents.on('did-finish-load', tentarAbrirPersonagem);
        win.webContents.on('did-navigate-in-page', tentarAbrirPersonagem);
        win.webContents.on('page-title-updated', (_e, titulo) => {
          const urlAtual = win.webContents.getURL() || '';
          if (ehCloudflare(titulo)) mostrar(`Cloudflare: ${titulo}`);
          else if (!ehUrlAuth(urlAtual) && /^https:\/\/(www\.)?pathofexile2\.com\/my-account\/characters/i.test(urlAtual)) {
            tentarAbrirPersonagem();
          }
        });

        timerOculto = setTimeout(() => {
          if (!coletando && !concluido && !win.isDestroyed()) {
            mostrar('Timeout modo oculto');
          }
        }, 9000);

        timerTotal = setTimeout(() => {
          log('warn', `Timeout total ao buscar detalhes de "${charName}"`);
          finalizar({
            items: capturados.items,
            skills: capturados.skills,
            passivas: capturados.passivas,
            endpoints: capturados.endpoints,
            url: win.isDestroyed() ? '' : win.webContents.getURL(),
            erro: 'Tempo esgotado buscando detalhes no pathofexile2.com.',
          });
        }, 60000);

        win.on('closed', () => {
          if (!concluido) {
            finalizar({
              items: capturados.items,
              skills: capturados.skills,
              passivas: capturados.passivas,
              endpoints: capturados.endpoints,
              url: urlFinal,
            });
          }
        });

        win.loadURL(URL_POE2_CHARS);
      });

      items = resPoe2.items || [];
      skills = resPoe2.skills || [];
      passivas = resPoe2.passivas || null;
      urlFinal = resPoe2.url || urlFinal;
      endpoints = resPoe2.endpoints || [];
      if (resPoe2.erro) diag.push(resPoe2.erro);
      diag.push(`pathofexile2.com: ${items.length} item(ns), ${skills.length} skill(s), ${passivas ? `${passivas.total} passivas` : '0 passivas'}`);
    }

    // Fallback legado único para get-items / get-passive-skills (respeitando rate limit)
    const accountHash = normalizarAccountHash(lerMeta().accountName || null);
    const sid = carregarSessao();
    if (items.length === 0 && accountHash && sid && sid !== 'POE2_SESSION' && Date.now() >= bloqueadoAte) {
      const qAcc = encodeURIComponent(accountHash);
      const qChar = encodeURIComponent(charName);
      try {
        const rItems = await browserFetch(`/character-window/get-items?accountName=${qAcc}&character=${qChar}&realm=poe2`);
        if (rItems.ok) {
          const json = JSON.parse(rItems.text);
          const norm = encontrarItemsNoJson(json) || [];
          if (norm.length) {
            items = norm;
            diag.push(`get-items (realm=poe2): ${items.length} item(ns)`);
          } else {
            diag.push('get-items (realm=poe2): 0 itens');
          }
        } else if (rItems.status === 429) {
          const waitSec = Math.max(30, parseInt(rItems.retryAfter || '60', 10) || 60);
          bloqueadoAte = Date.now() + waitSec * 1000;
          salvarMeta({ bloqueadoAte });
          diag.push(`get-items: HTTP 429 (aguarde ${waitSec}s)`);
        } else {
          diag.push(`get-items: HTTP ${rItems.status}`);
        }
      } catch (e) {
        diag.push(`get-items: ${e.message}`);
      }

      if (!passivas && Date.now() >= bloqueadoAte) {
        await new Promise((r) => setTimeout(r, 900));
        try {
          const rPass = await browserFetch(`/character-window/get-passive-skills?accountName=${qAcc}&character=${qChar}&realm=poe2`);
          if (rPass.ok) {
            const json = JSON.parse(rPass.text);
            passivas = extrairPassivasDeJson(json);
            if (passivas) diag.push(`get-passive-skills (realm=poe2): ${passivas.total} passivas`);
            else diag.push('get-passive-skills (realm=poe2): 0 passivas');
          } else {
            diag.push(`get-passive-skills: HTTP ${rPass.status}`);
          }
        } catch (e) {
          diag.push(`get-passive-skills: ${e.message}`);
        }
      }
    }

    // Se skills vier vazio mas os itens têm gemas engastadas, monta os grupos de habilidades
    if (!skills.length && items.length) {
      skills = extrairSkillsDeItens(items);
    }

    const resultado = {
      charName,
      items,
      skills,
      passivas,
      url: urlFinal,
      endpoints: endpoints.slice(0, 12),
      diag,
      atualizadoEm: Date.now(),
    };

    salvarCacheDetalhes(charName, resultado);
    log('info', `Detalhes Etapa 3 concluídos para "${charName}"`, {
      items: items.length,
      skills: skills.length,
      passivas: passivas ? passivas.total : 0,
      endpoints: endpoints.length,
    });
    return resultado;
  }

  return {
    estaConectado,
    abrirLogin,
    desconectar,
    listarPersonagens,
    lerCacheChars,
    obterDetalhesPersonagem,
    lerCacheDetalhes,
  };
}

module.exports = { criar };
