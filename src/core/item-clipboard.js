// Olho de Horus — Parser de texto de item do Path of Exile 2 (PT-BR e EN) + Avaliador de Bases Valiosas
'use strict';

const CLASSE_PARA_SLOT = [
  [/helmet|helm|elmo/i, 'Helm'],
  [/body armour|body armor|peitoral|peitorais|armadura corporal/i, 'BodyArmour'],
  [/glove|luva/i, 'Gloves'],
  [/boot|bota/i, 'Boots'],
  [/amulet|amuleto/i, 'Amulet'],
  [/ring|anel|anéis/i, 'Ring'],
  [/belt|cinto/i, 'Belt'],
  [/quiver|shield|focus|foci|buckler|aljava|escudo|foco/i, 'Offhand'],
  [/flask|frasco/i, 'Flask'],
  [/charm|patuá|patua|amuleto de cinto/i, 'Charm'],
  [/wand|staff|staves|bow|crossbow|sword|axe|mace|flail|spear|dagger|claw|sceptre|quarterstaff|varinha|cajado|arco|besta|espada|machado|maça|mangual|lança|adaga|garra|cetro|bastão/i, 'Weapon'],
];

const RARIDADE_PT_EN = {
  normal: 'normal',
  mágico: 'magic',
  magico: 'magic',
  magic: 'magic',
  raro: 'rare',
  rare: 'rare',
  único: 'unique',
  unico: 'unique',
  unique: 'unique',
  gema: 'gem',
  gem: 'gem',
  moeda: 'currency',
  currency: 'currency',
  relíquia: 'relic',
  reliquia: 'relic',
  relic: 'relic',
};

// Bases brancas valiosas para Orbe da Chance (PT-BR e EN)
const BASES_CHANCE_VALIOSAS = [
  { re: /cinto de utilidade|utility belt/i, alvo: 'Sangue Mágico (Mageblood)', tier: 'S' },
  { re: /cinto pesado|heavy belt/i, alvo: 'Caça-cabeças (Headhunter)', tier: 'S' },
  { re: /amuleto estelar|stellar amulet/i, alvo: 'Astramentis / Visão de Hinekora', tier: 'S' },
  { re: /amuleto laz[úu]li|azure amulet/i, alvo: 'Olhar Eterno (Everlasting Gaze)', tier: 'A' },
  { re: /anel de safira|sapphire ring/i, alvo: 'Fragmentos dos Sonhos / Círculo Glacial', tier: 'A' },
  { re: /anel de ouro|gold ring/i, alvo: 'Aposta de Ventor / Andvarius', tier: 'A' },
  { re: /anel de ametista|amethyst ring/i, alvo: 'Pecado Original / Coração de Ming', tier: 'A' },
  { re: /m[áa]scara tribal|tribal mask/i, alvo: 'Zênite (The Vertex)', tier: 'B' },
];

function inferirSlotPorClasse(itemClass, typeLine = '') {
  const txt = `${itemClass || ''} ${typeLine || ''}`;
  for (const [re, slot] of CLASSE_PARA_SLOT) {
    if (re.test(txt)) return slot;
  }
  return 'Outro';
}

function normalizarSlotPob(slotRaw, itemClass = '', typeLine = '') {
  const s = String(slotRaw || '').trim().toLowerCase();
  if (!s) return inferirSlotPorClasse(itemClass, typeLine);
  if (s === 'weapon 1' || s === 'weapon' || s === 'mainhand') return 'Weapon';
  if (s === 'weapon 2' || s === 'offhand' || s === 'weapon 1 swap') return 'Offhand';
  if (s === 'helmet' || s === 'helm' || s === 'elmo') return 'Helm';
  if (s === 'body armour' || s === 'bodyarmour' || s === 'chest' || s === 'peitoral') return 'BodyArmour';
  if (s === 'gloves' || s === 'luvas') return 'Gloves';
  if (s === 'boots' || s === 'botas') return 'Boots';
  if (s === 'amulet' || s === 'amuleto') return 'Amulet';
  if (s === 'ring 1' || s === 'ring' || s === 'anel') return 'Ring';
  if (s === 'ring 2' || s === 'ring2') return 'Ring2';
  if (s === 'belt' || s === 'cinto') return 'Belt';
  if (s.includes('flask') || s.includes('frasco')) return 'Flask';
  if (s.includes('charm') || s.includes('patuá') || s.includes('patua')) return 'Charm';
  return inferirSlotPorClasse(itemClass, typeLine);
}

function ehTextoItemPoe(texto) {
  if (typeof texto !== 'string') return false;
  return /(?:Rarity|Raridade):\s*(Normal|Magic|M[áa]gico|Rare|Raro|Unique|[ÚU]nico|Gem|Gema|Currency|Moeda|Relic|Rel[íi]quia)/i.test(texto);
}

function avaliarItemPoe2(item) {
  if (!item) return null;
  const motivos = [];
  let destaque = false;
  let nivel = 'comum';

  const baseCompleta = `${item.name || ''} ${item.typeLine || ''}`.trim();
  const ilvl = Number(item.ilvl || 0);
  const modsTodos = [
    ...(item.implicitMods || []),
    ...(item.enchantMods || []),
    ...(item.runeMods || []),
    ...(item.fracturedMods || []),
    ...(item.craftedMods || []),
    ...(item.explicitMods || []),
  ];

  // 1. Base branca para Orbe da Chance
  if (item.raridade === 'normal') {
    for (const b of BASES_CHANCE_VALIOSAS) {
      if (b.re.test(baseCompleta)) {
        destaque = true;
        nivel = b.tier === 'S' ? 'ouro' : 'valioso';
        motivos.push(`Base de Orbe da Chance (Tier ${b.tier}) → ${b.alvo}`);
        break;
      }
    }
    // 2. Base branca de Craft Endgame (iLvl 81-82+)
    if (ilvl >= 82 && ['Boots', 'BodyArmour', 'Helm', 'Weapon', 'Offhand', 'Amulet', 'Ring'].includes(item.slot)) {
      destaque = true;
      if (nivel === 'comum') nivel = 'valioso';
      motivos.push(
        item.slot === 'Boots'
          ? `Base de Craft iLvl ${ilvl} (libera 35% Velocidade de Movimento)`
          : `Base de Craft Endgame iLvl ${ilvl} (libera mods Tier 1)`
      );
    } else if (ilvl >= 81 && /varinha|cetro|cajado|wand|sceptre|staff/i.test(`${item.itemClass || ''} ${baseCompleta}`)) {
      destaque = true;
      if (nivel === 'comum') nivel = 'valioso';
      motivos.push(`Base Caster iLvl ${ilvl} (alta procura para +Nível de Habilidades)`);
    }
  }

  // 3. Qualidade excepcional (> 20%)
  const propQual = (item.propriedades || []).find((p) => /quality|qualidade/i.test(p.name));
  if (propQual) {
    const qNum = parseInt(String(propQual.val || '').replace(/[^\d]/g, ''), 10) || 0;
    if (qNum > 20) {
      destaque = true;
      nivel = 'ouro';
      motivos.push(`Item Excepcional com Qualidade +${qNum}%`);
    }
  }

  // 4. Mods de alto valor em itens mágicos/raros (PT-BR e EN)
  if (item.raridade === 'magic' || item.raridade === 'rare') {
    for (const m of modsTodos) {
      if (/(?:3[0-5]%.*(?:movement speed|velocidade de movimento)|(?:movement speed|velocidade de movimento).*3[0-5]%)/i.test(m)) {
        destaque = true;
        motivos.push(`🔥 ${m}`);
      } else if (/\+[2-6]\s*(?:to level of|ao n[íi]vel de)/i.test(m)) {
        destaque = true;
        motivos.push(`🔥 ${m}`);
      } else if (/\+(?:[4-9]\d|\d{3})\s*(?:(?:to|de|ao)\s+)?(?:spirit|esp[íi]rito)/i.test(m)) {
        destaque = true;
        motivos.push(`🔥 ${m}`);
      } else if (/(?:[2-9]\d%.*(?:rarity of items found|raridade de itens encontrados)|(?:rarity of items found|raridade de itens encontrados).*[2-9]\d%)/i.test(m)) {
        destaque = true;
        motivos.push(`⭐ ${m}`);
      }
    }
    if (destaque && nivel === 'comum') nivel = 'valioso';
  }

  if (!motivos.length) return null;
  return {
    destaque,
    nivel, // 'ouro' | 'valioso'
    resumo: motivos[0],
    motivos: motivos.slice(0, 4),
  };
}

function parsearTextoItemPoe(texto, slotForcado = null) {
  if (!ehTextoItemPoe(texto)) return null;
  const limpo = String(texto).replace(/\r\n/g, '\n').trim();
  const secoes = limpo.split(/\n-{4,}\n/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean));
  if (!secoes.length) return null;

  let itemClass = '';
  let raridade = 'normal';
  let name = '';
  let typeLine = '';
  let ilvl = 0;
  let corrupted = false;
  const propriedades = [];
  const implicitMods = [];
  const enchantMods = [];
  const runeMods = [];
  const fracturedMods = [];
  const craftedMods = [];
  const explicitMods = [];

  // Seção 0: Classe do Item / Item Class, Raridade / Rarity, Nome, Base
  const head = secoes[0];
  const linhasNome = [];
  for (const l of head) {
    const mClass = l.match(/^(?:Item Class|Classe do Item):\s*(.+)$/i);
    if (mClass) { itemClass = mClass[1].trim(); continue; }
    const mRar = l.match(/^(?:Rarity|Raridade):\s*(.+)$/i);
    if (mRar) {
      const rKey = mRar[1].trim().toLowerCase();
      raridade = RARIDADE_PT_EN[rKey] || rKey;
      continue;
    }
    linhasNome.push(l);
  }
  if (linhasNome.length >= 2) {
    name = linhasNome[0];
    typeLine = linhasNome[1];
  } else if (linhasNome.length === 1) {
    name = linhasNome[0];
    typeLine = '';
  }

  // Demais seções
  let achouIlvlOuMod = false;
  for (let i = 1; i < secoes.length; i++) {
    const linhas = secoes[i];
    if (!linhas.length) continue;

    if (/^(?:Requirements|Requisitos|Requer):/i.test(linhas[0])) continue;
    if (/^(?:Sockets|Encaixes):/i.test(linhas[0])) continue;
    if (/^(?:Note|Nota):/i.test(linhas[0])) continue;
    if (/^(?:Unidentified|N[ãa]o Identificado)$/i.test(linhas[0])) continue;
    if (linhas.length === 1 && /^(?:Corrupted|Corrompido)$/i.test(linhas[0])) {
      corrupted = true;
      continue;
    }

    // Item Level / Nível do Item
    if (linhas.some((l) => /^(?:Item Level|N[íi]vel do Item):\s*\d+/i.test(l))) {
      for (const l of linhas) {
        const mIlvl = l.match(/^(?:Item Level|N[íi]vel do Item):\s*(\d+)/i);
        if (mIlvl) ilvl = parseInt(mIlvl[1], 10) || 0;
      }
      achouIlvlOuMod = true;
      continue;
    }

    // Seção de propriedades (antes do Nível do Item)
    if (!achouIlvlOuMod && linhas.every((l) => /^[^:]+:\s*.+$/.test(l) || /^(One Handed|Two Handed|Staff|Wand|Bow|Crossbow|Quarterstaff|Shield|Focus|Varinha|Cajado|Arco|Besta|Escudo)/i.test(l))) {
      for (const l of linhas) {
        const idx = l.indexOf(':');
        if (idx > 0) {
          propriedades.push({ name: l.slice(0, idx).trim(), val: l.slice(idx + 1).trim() });
        }
      }
      continue;
    }

    // Ignora flavour text em únicos
    const pareceFlavour = raridade === 'unique' && i === secoes.length - 1 && !linhas.some((l) => /\d|\(implicit\)|\(impl[íi]cito\)|\(enchant\)|\(encantamento\)|\(rune\)|\(runa\)|Corrupted|Corrompido/i.test(l));
    if (pareceFlavour) continue;

    for (const l of linhas) {
      if (/^(?:Corrupted|Corrompido)$/i.test(l)) { corrupted = true; continue; }
      if (/^\{.*\}/.test(l)) {
        const textoSemTag = l.replace(/^(\{[^}]+\})+/g, '').trim();
        if (!textoSemTag) continue;
        if (/\{implicit\}/i.test(l)) implicitMods.push(textoSemTag);
        else if (/\{enchant\}/i.test(l)) enchantMods.push(textoSemTag);
        else if (/\{rune\}/i.test(l)) runeMods.push(textoSemTag);
        else if (/\{fractured\}/i.test(l)) fracturedMods.push(textoSemTag);
        else if (/\{crafted\}/i.test(l)) craftedMods.push(textoSemTag);
        else explicitMods.push(textoSemTag);
        continue;
      }
      if (/\((?:implicit|impl[íi]cito)\)\s*$/i.test(l)) {
        implicitMods.push(l.replace(/\s*\((?:implicit|impl[íi]cito)\)\s*$/i, '').trim());
      } else if (/\((?:enchant|encantamento)\)\s*$/i.test(l)) {
        enchantMods.push(l.replace(/\s*\((?:enchant|encantamento)\)\s*$/i, '').trim());
      } else if (/\((?:rune|runa)\)\s*$/i.test(l)) {
        runeMods.push(l.replace(/\s*\((?:rune|runa)\)\s*$/i, '').trim());
      } else if (/\((?:fractured|fraturado)\)\s*$/i.test(l)) {
        fracturedMods.push(l.replace(/\s*\((?:fractured|fraturado)\)\s*$/i, '').trim());
      } else if (/\((?:crafted|criado)\)\s*$/i.test(l)) {
        craftedMods.push(l.replace(/\s*\((?:crafted|criado)\)\s*$/i, '').trim());
      } else if (!/^(Unique ID|Item Level|N[íi]vel do Item|Implicits|Quality|Qualidade|Sockets|Encaixes|LevelReq|Armour|Armadura|Evasion|Evas[ãa]o|EnergyShield|Escudo de Energia|Ward|Variant|Selected Variant|Prefix|Suffix|League|Crafted|Radius):/i.test(l)) {
        explicitMods.push(l);
      }
    }
  }

  const slot = normalizarSlotPob(slotForcado, itemClass, typeLine || name);
  const item = {
    id: `clip-${slot}-${name}`.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
    slot,
    inventoryId: slot,
    itemClass,
    name: name || typeLine || 'Item',
    typeLine,
    raridade,
    ilvl,
    icon: '',
    propriedades,
    implicitMods,
    enchantMods,
    runeMods,
    fracturedMods,
    craftedMods,
    explicitMods,
    corrupted,
    socketedItems: [],
    origem: 'clipboard',
  };
  item.avaliacao = avaliarItemPoe2(item);
  return item;
}

module.exports = {
  ehTextoItemPoe,
  parsearTextoItemPoe,
  avaliarItemPoe2,
  normalizarSlotPob,
  inferirSlotPorClasse,
  BASES_CHANCE_VALIOSAS,
};
