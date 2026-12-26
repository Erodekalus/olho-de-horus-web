// Olho de Horus — Módulo de Captura de Tela e Eventos do Jogo (Base para Fase 2)
'use strict';

const fs = require('fs');
const path = require('path');

const TAGS_PADRAO = [
  'Combate',
  'Inventário',
  'Baú',
  'Habilidades',
  'Árvore Passiva',
  'Mapa / Atlas',
  'Trade / Loja',
  'Outro',
];

const CAMINHOS_CLIENT_TXT = [
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'E:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
];

function parsearEventoClientTxt(linha) {
  const txt = String(linha || '').trim();
  if (!txt) return null;

  const mArea = txt.match(/:\s*You have entered\s+(.+?)\.?$/i) || txt.match(/:\s*Você entrou em\s+(.+?)\.?$/i);
  if (mArea) return { tipo: 'area', area: mArea[1].trim(), resumo: `Entrou em ${mArea[1].trim()}` };

  const mLvl = txt.match(/:\s*([^\s]+)\s+\([^)]+\)\s+is now level\s+(\d+)/i);
  if (mLvl) return { tipo: 'level_up', personagem: mLvl[1], level: Number(mLvl[2]), resumo: `${mLvl[1]} atingiu nível ${mLvl[2]}` };

  const mMorte = txt.match(/:\s*([^\s]+)\s+has been slain\.?$/i);
  if (mMorte) return { tipo: 'morte', personagem: mMorte[1], resumo: `${mMorte[1]} foi derrotado` };

  const mTrade = txt.match(/@From\s+([^:]+):\s*(Hi, I would like to buy.+)/i);
  if (mTrade) return { tipo: 'trade', remetente: mTrade[1].trim(), resumo: `Trade de ${mTrade[1].trim()}` };

  return null;
}

function detectarClientTxt() {
  for (const p of CAMINHOS_CLIENT_TXT) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

function criar({ pastaDados, desktopCapturer, logger }) {
  const pastaCapturas = path.join(pastaDados, 'capturas-fase2');
  const arqDataset = path.join(pastaCapturas, 'dataset-fase2.json');

  const log = (nivel, msg, extra) => {
    if (logger && typeof logger[nivel] === 'function') logger[nivel]('CAPTURA', msg, extra);
  };

  function carregarDataset() {
    try {
      const raw = JSON.parse(fs.readFileSync(arqDataset, 'utf8'));
      if (raw && Array.isArray(raw.capturas)) return raw;
    } catch {}
    return {
      versaoSchema: 1,
      criadoEm: Date.now(),
      atualizadoEm: Date.now(),
      capturas: [],
    };
  }

  let dataset = carregarDataset();

  function salvarDataset() {
    try {
      fs.mkdirSync(pastaCapturas, { recursive: true });
      dataset.atualizadoEm = Date.now();
      fs.writeFileSync(arqDataset, JSON.stringify(dataset, null, 2));
    } catch (e) {
      log('erro', 'Falha ao salvar dataset-fase2.json', e.message);
    }
  }

  function obterEstado({ ativoAuto = false, intervaloSeg = 15, tagAtual = 'Combate', eventoAtual = null, clientTxt = null } = {}) {
    return {
      pastaCapturas,
      arqDataset,
      tags: TAGS_PADRAO,
      total: dataset.capturas.length,
      capturas: dataset.capturas.slice(0, 60),
      ativoAuto,
      intervaloSeg,
      tagAtual,
      eventoAtual,
      clientTxt,
    };
  }

  async function capturarAgora({
    tag = 'Combate',
    nota = '',
    personagem = null,
    area = null,
    evento = 'manual',
    apenasJanelaJogo = true,
  } = {}) {
    if (!desktopCapturer) {
      throw new Error('desktopCapturer indisponível fora do Electron.');
    }

    fs.mkdirSync(pastaCapturas, { recursive: true });
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 1920, height: 1080 },
    });

    let alvo = null;
    if (apenasJanelaJogo) {
      alvo = sources.find((s) => /path of exile 2|pathofexile/i.test(String(s.name || '')));
    }
    if (!alvo) {
      alvo = sources.find((s) => String(s.id || '').startsWith('screen:')) || sources[0];
    }
    if (!alvo || !alvo.thumbnail || alvo.thumbnail.isEmpty()) {
      throw new Error('Não foi possível capturar a tela do jogo.');
    }

    const agora = Date.now();
    const id = `cap-${agora}-${Math.random().toString(36).slice(2, 6)}`;
    const tagSlug = String(tag || 'jogo').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) || 'jogo';
    const nomeArq = `${new Date(agora).toISOString().replace(/[:.]/g, '-')}_${tagSlug}.jpg`;
    const caminho = path.join(pastaCapturas, nomeArq);

    const jpgBuf = alvo.thumbnail.toJPEG(86);
    fs.writeFileSync(caminho, jpgBuf);

    const tam = alvo.thumbnail.getSize();
    const miniB64 = alvo.thumbnail.resize({ width: 320 }).toJPEG(68).toString('base64');

    const registro = {
      id,
      arquivo: nomeArq,
      caminho,
      criadoEm: agora,
      fonte: alvo.name || 'Tela',
      largura: tam.width || 0,
      altura: tam.height || 0,
      tamanhoBytes: jpgBuf.length,
      tag: String(tag || 'Outro'),
      nota: String(nota || '').trim(),
      personagem: personagem || null,
      area: area || null,
      evento: String(evento || 'manual'),
      preview: `data:image/jpeg;base64,${miniB64}`,
    };

    dataset.capturas.unshift(registro);
    // Limite de segurança de 250 capturas para não lotar o disco
    if (dataset.capturas.length > 250) {
      const removida = dataset.capturas.pop();
      if (removida && removida.caminho && fs.existsSync(removida.caminho)) {
        try { fs.unlinkSync(removida.caminho); } catch {}
      }
    }
    salvarDataset();
    log('info', `Captura salva: ${nomeArq}`, { tag: registro.tag, evento: registro.evento, fonte: registro.fonte });
    return registro;
  }

  function registrarCapturaMock(meta) {
    fs.mkdirSync(pastaCapturas, { recursive: true });
    const reg = {
      id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      arquivo: meta.arquivo || 'mock.jpg',
      caminho: path.join(pastaCapturas, meta.arquivo || 'mock.jpg'),
      criadoEm: Date.now(),
      fonte: meta.fonte || 'Path of Exile 2',
      largura: 1920,
      altura: 1080,
      tamanhoBytes: 1024,
      tag: meta.tag || 'Combate',
      nota: meta.nota || '',
      personagem: meta.personagem || null,
      area: meta.area || null,
      evento: meta.evento || 'manual',
      preview: '',
    };
    dataset.capturas.unshift(reg);
    salvarDataset();
    return reg;
  }

  function removerCaptura(id) {
    const idx = dataset.capturas.findIndex((c) => c.id === id);
    if (idx >= 0) {
      const [rem] = dataset.capturas.splice(idx, 1);
      if (rem && rem.caminho && fs.existsSync(rem.caminho)) {
        try { fs.unlinkSync(rem.caminho); } catch {}
      }
      salvarDataset();
      log('info', `Captura removida: ${rem.arquivo}`);
    }
    return dataset.capturas.length;
  }

  function limparTodas() {
    for (const c of dataset.capturas) {
      if (c && c.caminho && fs.existsSync(c.caminho)) {
        try { fs.unlinkSync(c.caminho); } catch {}
      }
    }
    dataset.capturas = [];
    salvarDataset();
    log('info', 'Todas as capturas da Fase 2 foram limpas');
    return 0;
  }

  return {
    obterEstado,
    capturarAgora,
    registrarCapturaMock,
    removerCaptura,
    limparTodas,
    pastaCapturas: () => pastaCapturas,
  };
}

module.exports = {
  criar,
  parsearEventoClientTxt,
  detectarClientTxt,
  TAGS_PADRAO,
};
