// Olho de Horus — Importador Path of Building 2 (pasta local, código PoB2 e link pobb.in)
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { parsearTextoItemPoe, normalizarSlotPob } = require('./item-clipboard.js');

function decodificarCodigoPob(entrada) {
  const txt = String(entrada || '').trim();
  if (!txt) throw new Error('Código ou XML do Path of Building 2 vazio.');
  if (txt.startsWith('<')) return txt;

  // Base64URL -> Base64 padrão -> zlib inflate
  const b64 = txt.replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(b64, 'base64');
  try {
    return zlib.inflateSync(buf).toString('utf8');
  } catch {
    try {
      return zlib.inflateRawSync(buf).toString('utf8');
    } catch (e) {
      throw new Error(`Código PoB2 inválido (falha ao descompactar): ${e.message}`);
    }
  }
}

function extrairAtributos(tagStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(tagStr)) !== null) {
    attrs[m[1]] = m[2]
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
  }
  return attrs;
}

function parsearXmlPob(xml, nomeFallback = 'Build PoB2') {
  const src = String(xml || '');
  if (!/<PathOfBuilding/i.test(src)) {
    throw new Error('Conteúdo não parece um XML válido do Path of Building 2.');
  }

  // 1. <Build ...> e <PlayerStat .../>
  const mBuild = src.match(/<Build\b([^>]*)>/i);
  const buildAttrs = mBuild ? extrairAtributos(mBuild[1]) : {};
  const statsRaw = {};
  const reStat = /<PlayerStat\b([^>]*)\/?>/gi;
  let ms;
  while ((ms = reStat.exec(src)) !== null) {
    const a = extrairAtributos(ms[1]);
    if (a.stat) statsRaw[a.stat] = Number(a.value);
  }

  const stats = {
    life: Math.round(statsRaw.Life || statsRaw.TotalLife || 0) || null,
    energyShield: Math.round(statsRaw.EnergyShield || 0) || null,
    mana: Math.round(statsRaw.Mana || 0) || null,
    spirit: Math.round(statsRaw.Spirit || 0) || null,
    dps: Math.round(statsRaw.CombinedDPS || statsRaw.FullDPS || statsRaw.TotalDPS || 0) || null,
    fireRes: statsRaw.FireResist != null ? Math.round(statsRaw.FireResist) : null,
    coldRes: statsRaw.ColdResist != null ? Math.round(statsRaw.ColdResist) : null,
    lightningRes: statsRaw.LightningResist != null ? Math.round(statsRaw.LightningResist) : null,
    chaosRes: statsRaw.ChaosResist != null ? Math.round(statsRaw.ChaosResist) : null,
  };

  // 2. <Items> -> <Item id="...">texto</Item> e <Slot name="..." itemId="..."/>
  const itemsPorId = new Map();
  const reItem = /<Item\b([^>]*)>([\s\S]*?)<\/Item>/gi;
  let mi;
  while ((mi = reItem.exec(src)) !== null) {
    const a = extrairAtributos(mi[1]);
    if (!a.id) continue;
    const texto = mi[2].trim();
    const parsed = parsearTextoItemPoe(texto);
    if (parsed) {
      parsed.id = `pob-${a.id}`;
      parsed.origem = 'pob2';
      itemsPorId.set(String(a.id), parsed);
    }
  }

  // Mapeia slots equipados (usa o ItemSet ativo se existir, senão slots diretos)
  const items = [];
  const slotsUsados = new Set();
  const reSlot = /<Slot\b([^>]*)\/?>/gi;
  let msl;
  while ((msl = reSlot.exec(src)) !== null) {
    const a = extrairAtributos(msl[1]);
    if (!a.itemId || a.itemId === '0') continue;
    const baseItem = itemsPorId.get(String(a.itemId));
    if (!baseItem) continue;
    const slot = normalizarSlotPob(a.name, '', baseItem.typeLine || baseItem.name);
    if (slot === 'Outro' && /swap/i.test(String(a.name || ''))) continue;
    const chave = `${slot}:${a.itemId}`;
    if (slotsUsados.has(chave)) continue;
    slotsUsados.add(chave);
    items.push({ ...baseItem, slot, inventoryId: a.name || slot });
  }

  // Se o XML tinha itens mas nenhum <Slot>, inclui todos os itens parseados
  if (!items.length && itemsPorId.size) {
    for (const it of itemsPorId.values()) items.push(it);
  }

  // 3. <Skills> -> <Skill ...><Gem .../></Skill>
  const skills = [];
  const reSkill = /<Skill\b([^>]*)>([\s\S]*?)<\/Skill>/gi;
  let msk;
  while ((msk = reSkill.exec(src)) !== null) {
    const sa = extrairAtributos(msk[1]);
    if (sa.enabled === 'false') continue;
    const gemas = [];
    const reGem = /<Gem\b([^>]*)\/?>/gi;
    let mg;
    while ((mg = reGem.exec(msk[2])) !== null) {
      const ga = extrairAtributos(mg[1]);
      if (ga.enabled === 'false') continue;
      const gNome = ga.nameSpec || ga.skillId || '';
      if (!gNome) continue;
      const isSup = /support/i.test(ga.gemId || '') || /support/i.test(ga.skillId || '') || /support/i.test(gNome);
      gemas.push({
        name: gNome,
        level: parseInt(ga.level || '0', 10) || 0,
        quality: parseInt(ga.quality || '0', 10) || 0,
        support: isSup,
        icon: '',
      });
    }
    if (gemas.length) {
      skills.push({
        origem: sa.label || gemas[0].name,
        slot: sa.slot || 'Skill',
        gemas,
      });
    }
  }

  // 4. <Tree> -> <Spec nodes="..."/> e <Socket .../>
  let passivas = null;
  const mSpec = src.match(/<Spec\b([^>]*)>/i);
  if (mSpec) {
    const ta = extrairAtributos(mSpec[1]);
    const hashes = String(ta.nodes || '')
      .split(',')
      .map((n) => parseInt(n.trim(), 10))
      .filter((n) => Number.isFinite(n));
    const socketsMatch = src.match(/<Socket\b[^>]*itemId="[1-9]\d*"/gi) || [];
    passivas = {
      total: hashes.length,
      hashes: hashes.slice(0, 400),
      ascendancy: buildAttrs.ascendClassName || buildAttrs.className || null,
      jewels: socketsMatch.length,
      destaques: [],
    };
  }

  const charName = buildAttrs.characterName || nomeFallback;
  return {
    charName,
    fonte: 'pob2',
    classe: buildAttrs.ascendClassName || buildAttrs.className || '',
    level: parseInt(buildAttrs.level || '0', 10) || 0,
    stats,
    items,
    skills,
    passivas,
    diag: [
      `Importado via Path of Building 2 (${items.length} itens, ${skills.length} skills, ${passivas ? passivas.total : 0} passivas)`,
    ],
    atualizadoEm: Date.now(),
  };
}

function listarPastasPob2() {
  const home = os.homedir();
  const candidatas = [
    path.join(home, 'Documents', 'Path of Building (PoE2)', 'Builds'),
    path.join(home, 'OneDrive', 'Documents', 'Path of Building (PoE2)', 'Builds'),
    path.join(home, 'OneDrive', 'Documentos', 'Path of Building (PoE2)', 'Builds'),
    path.join(home, 'Documentos', 'Path of Building (PoE2)', 'Builds'),
    path.join(home, 'Documents', 'Path of Building', 'Builds'),
  ];
  return candidatas.filter((p) => {
    try { return fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch { return false; }
  });
}

function listarBuildsLocais() {
  const pastas = listarPastasPob2();
  const encontrados = [];
  for (const dir of pastas) {
    try {
      const arqs = fs.readdirSync(dir);
      for (const f of arqs) {
        if (!f.toLowerCase().endsWith('.xml')) continue;
        const full = path.join(dir, f);
        const st = fs.statSync(full);
        encontrados.push({
          nome: f.replace(/\.xml$/i, ''),
          caminho: full,
          atualizadoEm: st.mtimeMs,
        });
      }
    } catch {}
  }
  return encontrados.sort((a, b) => b.atualizadoEm - a.atualizadoEm).slice(0, 30);
}

async function importarPob2(entrada, { fetchFn, nomeFallback } = {}) {
  const txt = String(entrada || '').trim();
  if (!txt) throw new Error('Informe um código PoB2, link pobb.in ou arquivo .xml.');

  // 1. Caminho de arquivo local .xml
  if (txt.toLowerCase().endsWith('.xml') && fs.existsSync(txt)) {
    const xml = fs.readFileSync(txt, 'utf8');
    return parsearXmlPob(xml, nomeFallback || path.basename(txt, '.xml'));
  }

  // 2. Link pobb.in
  const mPobbin = txt.match(/^https?:\/\/(?:www\.)?pobb\.in\/([a-zA-Z0-9_-]+)/i);
  if (mPobbin) {
    if (!fetchFn) throw new Error('fetch indisponível para baixar link pobb.in.');
    const rawUrl = `https://pobb.in/${mPobbin[1]}/raw`;
    const r = await fetchFn(rawUrl, { headers: { Accept: 'text/plain' } });
    if (!r.ok) throw new Error(`Falha ao baixar pobb.in (HTTP ${r.status}).`);
    const codigo = await r.text();
    const xml = decodificarCodigoPob(codigo);
    return parsearXmlPob(xml, nomeFallback || `pobb.in/${mPobbin[1]}`);
  }

  // 3. Código PoB2 (base64url + zlib) ou XML direto
  const xml = decodificarCodigoPob(txt);
  return parsearXmlPob(xml, nomeFallback || 'Build PoB2');
}

module.exports = {
  decodificarCodigoPob,
  parsearXmlPob,
  listarBuildsLocais,
  importarPob2,
};
