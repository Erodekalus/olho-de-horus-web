// Olho de Horus — Gerenciador de Baús (Stash) PoE 2 (Etapa 4: Abas locais, Ctrl+C, OAuth GGG e Regex)
'use strict';

const fs = require('fs');
const path = require('path');

const ABAS_PADRAO = [
  { id: 'geral', nome: 'Geral', cor: '#e8c882', origem: 'local', itens: [] },
  { id: 'equipamentos', nome: 'Equipamentos', cor: '#64a6e8', origem: 'local', itens: [] },
  { id: 'craft', nome: 'Craft & Bases', cor: '#b47de8', origem: 'local', itens: [] },
  { id: 'trade', nome: 'Venda / Trade', cor: '#58c984', origem: 'local', itens: [] },
];

// Gera regex compacta (<= 50 caracteres, limite do campo de busca do Baú no PoE 2)
function gerarRegexBau({ texto = '', raridade = '', minIlvl = 0, corrompido = false } = {}) {
  const partes = [];
  const limpo = String(texto || '').trim();
  if (limpo) {
    const tokens = limpo
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((t) => (/\s/.test(t) ? `"${t}"` : t));
    if (tokens.length) partes.push(tokens.join(' '));
  }
  if (raridade && raridade !== 'todas') {
    partes.push(raridade);
  }
  if (Number(minIlvl) >= 80) {
    partes.push(`"item level: (8[${Math.min(9, Number(minIlvl) - 80)}-9]|9\\d)"`);
  } else if (Number(minIlvl) > 0) {
    partes.push(`"level: ${Number(minIlvl)}"`);
  }
  if (corrompido) {
    partes.push('corrupted');
  }
  const regex = partes.join(' ').trim();
  return {
    regex,
    comprimento: regex.length,
    excedeLimitePoe2: regex.length > 50,
  };
}

function criar({ pastaDados, logger }) {
  const arqStash = path.join(pastaDados, 'horus-stash.json');

  const log = (nivel, msg, extra) => {
    if (logger && typeof logger[nivel] === 'function') logger[nivel]('STASH', msg, extra);
  };

  function carregarEstado() {
    try {
      const raw = JSON.parse(fs.readFileSync(arqStash, 'utf8'));
      if (raw && Array.isArray(raw.abas) && raw.abas.length) {
        return {
          abaAtiva: raw.abaAtiva || raw.abas[0].id,
          abas: raw.abas,
          atualizadoEm: raw.atualizadoEm || Date.now(),
        };
      }
    } catch {}
    return {
      abaAtiva: ABAS_PADRAO[0].id,
      abas: ABAS_PADRAO.map((a) => ({ ...a, itens: [] })),
      atualizadoEm: Date.now(),
    };
  }

  let estado = carregarEstado();

  function salvar() {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      estado.atualizadoEm = Date.now();
      fs.writeFileSync(arqStash, JSON.stringify(estado));
    } catch (e) {
      log('erro', 'Falha ao salvar baús localmente', e.message);
    }
  }

  function obter() {
    return {
      abaAtiva: estado.abaAtiva,
      abas: estado.abas,
      totalItens: estado.abas.reduce((acc, a) => acc + (Array.isArray(a.itens) ? a.itens.length : 0), 0),
      atualizadoEm: estado.atualizadoEm,
    };
  }

  function selecionarAba(id) {
    if (estado.abas.some((a) => a.id === id)) {
      estado.abaAtiva = id;
      salvar();
    }
    return obter();
  }

  function criarAba(nome, cor = '#e8c882') {
    const limpo = String(nome || '').trim();
    if (!limpo) throw new Error('Informe um nome para a aba do baú.');
    const id = `aba-${limpo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`;
    estado.abas.push({ id, nome: limpo.slice(0, 32), cor, origem: 'local', itens: [] });
    estado.abaAtiva = id;
    salvar();
    log('info', `Nova aba de baú criada: ${limpo}`);
    return obter();
  }

  function removerAba(id) {
    if (estado.abas.length <= 1) throw new Error('Mantenha pelo menos uma aba de baú.');
    estado.abas = estado.abas.filter((a) => a.id !== id);
    if (!estado.abas.some((a) => a.id === estado.abaAtiva)) {
      estado.abaAtiva = estado.abas[0].id;
    }
    salvar();
    return obter();
  }

  function adicionarItem(item, abaId = null) {
    if (!item || !item.name) return obter();
    const alvoId = abaId || estado.abaAtiva;
    const aba = estado.abas.find((a) => a.id === alvoId) || estado.abas[0];
    const uid = `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    aba.itens.unshift({
      ...item,
      id: uid,
      adicionadoEm: Date.now(),
    });
    if (aba.itens.length > 200) aba.itens.pop();
    salvar();
    log('info', `Item salvo no baú "${aba.nome}": ${item.name}`);
    return obter();
  }

  function removerItem(abaId, itemId) {
    const aba = estado.abas.find((a) => a.id === abaId);
    if (aba) {
      aba.itens = (aba.itens || []).filter((i) => i.id !== itemId);
      salvar();
    }
    return obter();
  }

  function mesclarAbasOAuth(abasGgg) {
    if (!Array.isArray(abasGgg) || !abasGgg.length) return obter();
    const locais = estado.abas.filter((a) => a.origem !== 'oauth');
    const remotas = abasGgg.map((t) => ({
      id: `ggg-${t.id}`,
      gggId: t.id,
      nome: t.name || 'Stash GGG',
      cor: t.metadata && t.metadata.colour ? `#${t.metadata.colour}` : '#64a6e8',
      origem: 'oauth',
      itens: Array.isArray(t.items) ? t.items : [],
    }));
    estado.abas = [...remotas, ...locais];
    estado.abaAtiva = remotas[0].id;
    salvar();
    log('info', `${remotas.length} aba(s) de baú sincronizadas via OAuth 2.1`);
    return obter();
  }

  return {
    obter,
    selecionarAba,
    criarAba,
    removerAba,
    adicionarItem,
    removerItem,
    mesclarAbasOAuth,
  };
}

module.exports = { criar, gerarRegexBau };
