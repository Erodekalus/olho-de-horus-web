// Olho de Horus — Parser de texto de item do Path of Exile 2 (Ctrl+C no jogo e blocos <Item> do PoB2)
'use strict';

const CLASSE_PARA_SLOT = [
  [/helmet|helm/i, 'Helm'],
  [/body armour|body armor/i, 'BodyArmour'],
  [/glove/i, 'Gloves'],
  [/boot/i, 'Boots'],
  [/amulet/i, 'Amulet'],
  [/ring/i, 'Ring'],
  [/belt/i, 'Belt'],
  [/quiver|shield|focus|foci|buckler/i, 'Offhand'],
  [/flask/i, 'Flask'],
  [/charm/i, 'Charm'],
  [/wand|staff|staves|bow|crossbow|sword|axe|mace|flail|spear|dagger|claw|sceptre|quarterstaff/i, 'Weapon'],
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
  if (s === 'helmet' || s === 'helm') return 'Helm';
  if (s === 'body armour' || s === 'bodyarmour' || s === 'chest') return 'BodyArmour';
  if (s === 'gloves') return 'Gloves';
  if (s === 'boots') return 'Boots';
  if (s === 'amulet') return 'Amulet';
  if (s === 'ring 1' || s === 'ring') return 'Ring';
  if (s === 'ring 2' || s === 'ring2') return 'Ring2';
  if (s === 'belt') return 'Belt';
  if (s.includes('flask')) return 'Flask';
  if (s.includes('charm')) return 'Charm';
  return inferirSlotPorClasse(itemClass, typeLine);
}

function ehTextoItemPoe(texto) {
  if (typeof texto !== 'string') return false;
  return /Rarity:\s*(Normal|Magic|Rare|Unique|Gem|Currency|Relic)/i.test(texto);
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

  // Seção 0: Item Class, Rarity, Name, Base Type
  const head = secoes[0];
  const linhasNome = [];
  for (const l of head) {
    const mClass = l.match(/^Item Class:\s*(.+)$/i);
    if (mClass) { itemClass = mClass[1].trim(); continue; }
    const mRar = l.match(/^Rarity:\s*(.+)$/i);
    if (mRar) { raridade = mRar[1].trim().toLowerCase(); continue; }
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

    // Ignora seção de Requirements / Sockets / Note / Flavour
    if (/^Requirements:/i.test(linhas[0])) continue;
    if (/^Sockets:/i.test(linhas[0])) continue;
    if (/^Note:/i.test(linhas[0])) continue;
    if (/^Unidentified$/i.test(linhas[0])) continue;
    if (linhas.length === 1 && /^Corrupted$/i.test(linhas[0])) {
      corrupted = true;
      continue;
    }

    // Item Level
    if (linhas.some((l) => /^Item Level:\s*\d+/i.test(l))) {
      for (const l of linhas) {
        const mIlvl = l.match(/^Item Level:\s*(\d+)/i);
        if (mIlvl) ilvl = parseInt(mIlvl[1], 10) || 0;
      }
      achouIlvlOuMod = true;
      continue;
    }

    // Seção de propriedades (antes do Item Level, linhas com "Chave: Valor")
    if (!achouIlvlOuMod && linhas.every((l) => /^[^:]+:\s*.+$/.test(l) || /^(One Handed|Two Handed|Staff|Wand|Bow|Crossbow|Quarterstaff|Shield|Focus)/i.test(l))) {
      for (const l of linhas) {
        const idx = l.indexOf(':');
        if (idx > 0) {
          propriedades.push({ name: l.slice(0, idx).trim(), val: l.slice(idx + 1).trim() });
        }
      }
      continue;
    }

    // Verifica se são mods (implícitos, encantamentos, runas, explícitos)
    // Ignora flavour text (geralmente última seção em itens únicos sem números/tags)
    const pareceFlavour = raridade === 'unique' && i === secoes.length - 1 && !linhas.some((l) => /\d|\(implicit\)|\(enchant\)|\(rune\)|Corrupted/i.test(l));
    if (pareceFlavour) continue;

    for (const l of linhas) {
      if (/^Corrupted$/i.test(l)) { corrupted = true; continue; }
      if (/^\{.*\}/.test(l)) {
        // Linhas PoB2 com tags {crafted}, {fractured}, {rune}, {enchant}, {implicit}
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
      if (/\(implicit\)\s*$/i.test(l)) {
        implicitMods.push(l.replace(/\s*\(implicit\)\s*$/i, '').trim());
      } else if (/\(enchant\)\s*$/i.test(l)) {
        enchantMods.push(l.replace(/\s*\(enchant\)\s*$/i, '').trim());
      } else if (/\(rune\)\s*$/i.test(l)) {
        runeMods.push(l.replace(/\s*\(rune\)\s*$/i, '').trim());
      } else if (/\(fractured\)\s*$/i.test(l)) {
        fracturedMods.push(l.replace(/\s*\(fractured\)\s*$/i, '').trim());
      } else if (/\(crafted\)\s*$/i.test(l)) {
        craftedMods.push(l.replace(/\s*\(crafted\)\s*$/i, '').trim());
      } else if (!/^(Unique ID|Item Level|Implicits|Quality|Sockets|LevelReq|Armour|Evasion|EnergyShield|Ward|Variant|Selected Variant|Prefix|Suffix|League|Crafted|Radius):/i.test(l)) {
        explicitMods.push(l);
      }
    }
  }

  const slot = normalizarSlotPob(slotForcado, itemClass, typeLine || name);
  return {
    id: `clip-${slot}-${name}`.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
    slot,
    inventoryId: slot,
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
}

module.exports = {
  ehTextoItemPoe,
  parsearTextoItemPoe,
  normalizarSlotPob,
  inferirSlotPorClasse,
};
