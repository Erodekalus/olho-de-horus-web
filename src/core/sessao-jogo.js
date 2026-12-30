// Olho de Horus — Fase 2: Monitor de Sessão e Eventos em Tempo Real via Client.txt (PoE 2)
'use strict';

const fs = require('fs');
const path = require('path');

const CAMINHOS_PADRAO = [
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'D:\\Games\\Path of Exile 2\\logs\\Client.txt',
  'E:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'F:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
];

const RE_ZONA_SEGURA = /hideout|encampment|refuge|caravan|town|clearfell encampment|vastiri outskirts|ziggurat/i;

function ehZonaSegura(nomeArea) {
  return RE_ZONA_SEGURA.test(String(nomeArea || ''));
}

function extrairTimestampLinha(linha) {
  const m = String(linha || '').match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return Date.now();
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime();
}

function parsearLinhaClientTxt(linha) {
  const txt = String(linha || '').trim();
  if (!txt) return null;
  const ts = extrairTimestampLinha(txt);

  // 1. Entrada em área / mapa (EN e PT-BR)
  const mArea =
    txt.match(/:\s*You have entered\s+(.+?)\.?$/i) ||
    txt.match(/:\s*Você entrou em\s+(.+?)\.?$/i);
  if (mArea) {
    const area = mArea[1].trim();
    return {
      tipo: 'area',
      ts,
      area,
      segura: ehZonaSegura(area),
      resumo: `Entrou em ${area}`,
    };
  }

  // 2. Sussurro de Trade (@From Jogador: Hi, I would like to buy...)
  const mWhisper = txt.match(/@From\s+(?:<[^>]+>\s*)?([^:]+):\s*(.+)$/i);
  if (mWhisper) {
    const remetente = mWhisper[1].trim();
    const mensagem = mWhisper[2].trim();
    const mBuy = mensagem.match(/buy your\s+(.+?)\s+listed for\s+(.+?)\s+in\s+(.+?)(?:\s+\(stash tab\s+"([^"]+)"(?:;\s*position:\s*([^)]+))?\))?$/i);
    const ehTrade = Boolean(mBuy) || /would like to buy|wtb|listed for|stash tab/i.test(mensagem);
    return {
      tipo: ehTrade ? 'trade' : 'whisper',
      ts,
      remetente,
      mensagem,
      item: mBuy ? mBuy[1].trim() : null,
      preco: mBuy ? mBuy[2].trim() : null,
      liga: mBuy ? mBuy[3].trim() : null,
      aba: mBuy && mBuy[4] ? mBuy[4].trim() : null,
      posicao: mBuy && mBuy[5] ? mBuy[5].trim() : null,
      resumo: mBuy
        ? `Trade de ${remetente}: ${mBuy[1].trim()} (${mBuy[2].trim()})`
        : `Sussurro de ${remetente}: ${mensagem.slice(0, 80)}`,
    };
  }

  // 3. Level Up
  const mLvl = txt.match(/:\s*([^\s]+)\s+\([^)]+\)\s+is now level\s+(\d+)/i);
  if (mLvl) {
    return {
      tipo: 'level_up',
      ts,
      personagem: mLvl[1],
      level: Number(mLvl[2]),
      resumo: `${mLvl[1]} atingiu o nível ${mLvl[2]}`,
    };
  }

  // 4. Morte
  const mMorte = txt.match(/:\s*([^\s]+)\s+has been slain\.?$/i);
  if (mMorte) {
    return {
      tipo: 'morte',
      ts,
      personagem: mMorte[1],
      resumo: `${mMorte[1]} foi derrotado`,
    };
  }

  return null;
}

function detectarClientTxt(customPath = null) {
  if (customPath) {
    try { if (fs.existsSync(customPath)) return customPath; } catch {}
  }
  for (const p of CAMINHOS_PADRAO) {
    try { if (fs.existsSync(p)) return p; } catch {}
  }
  return null;
}

function criar({ pastaDados, logger, onEvento }) {
  const arqCfg = path.join(pastaDados, 'horus-sessao-cfg.json');

  const log = (nivel, msg, extra) => {
    if (logger && typeof logger[nivel] === 'function') logger[nivel]('SESSAO', msg, extra);
  };

  function lerCfg() {
    try { return JSON.parse(fs.readFileSync(arqCfg, 'utf8')); } catch { return {}; }
  }

  function salvarCfg(obj) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      fs.writeFileSync(arqCfg, JSON.stringify({ ...lerCfg(), ...obj }));
    } catch {}
  }

  const cfgInicial = lerCfg();
  let caminhoArquivo = detectarClientTxt(cfgInicial.clientTxtPath || null);
  let alertasTrade = cfgInicial.alertasTrade !== false;
  let inicioSessao = Date.now();
  let areaAtual = null;
  let entradaAreaEm = null;
  let totalMapas = 0;
  let duracoesMapasSeg = [];
  let mortes = 0;
  let levelUps = 0;
  let trades = [];
  let eventos = [];
  let tradesNaoLidos = 0;

  let timer = null;
  let offsetBytes = 0;

  function registrarEvento(ev, emitir = true) {
    if (!ev) return;

    if (ev.tipo === 'area') {
      // Calcula duração na área anterior se não era hideout/cidade
      if (areaAtual && entradaAreaEm && !ehZonaSegura(areaAtual)) {
        const dur = Math.max(1, Math.round((ev.ts - entradaAreaEm) / 1000));
        if (dur <= 7200) duracoesMapasSeg.push(dur);
      }
      areaAtual = ev.area;
      entradaAreaEm = ev.ts;
      if (!ev.segura) totalMapas += 1;
    } else if (ev.tipo === 'trade') {
      const id = `tr-${ev.ts}-${Math.random().toString(36).slice(2, 6)}`;
      trades.unshift({ ...ev, id });
      if (trades.length > 50) trades.pop();
      if (emitir) tradesNaoLidos += 1;
    } else if (ev.tipo === 'morte') {
      mortes += 1;
    } else if (ev.tipo === 'level_up') {
      levelUps += 1;
    }

    const itemEv = {
      id: `ev-${ev.ts}-${Math.random().toString(36).slice(2, 6)}`,
      ...ev,
      areaContexto: areaAtual,
    };
    eventos.unshift(itemEv);
    if (eventos.length > 150) eventos.pop();

    if (emitir && typeof onEvento === 'function') {
      onEvento(itemEv, obterEstado());
    }
  }

  function calcularMetricas() {
    const agora = Date.now();
    const horasSessao = Math.max(1 / 60, (agora - inicioSessao) / 3600000);
    const mapasPorHora = totalMapas > 0 ? Math.round((totalMapas / horasSessao) * 10) / 10 : 0;
    const tempoMedioMapaSeg = duracoesMapasSeg.length
      ? Math.round(duracoesMapasSeg.reduce((a, b) => a + b, 0) / duracoesMapasSeg.length)
      : 0;
    const tempoAreaAtualSeg = entradaAreaEm ? Math.max(0, Math.round((agora - entradaAreaEm) / 1000)) : 0;
    return {
      mapasPorHora,
      tempoMedioMapaSeg,
      tempoAreaAtualSeg,
    };
  }

  function obterEstado() {
    const metricas = calcularMetricas();
    return {
      caminhoArquivo,
      monitorando: Boolean(timer),
      alertasTrade,
      inicioSessao,
      areaAtual,
      entradaAreaEm,
      totalMapas,
      mortes,
      levelUps,
      tradesNaoLidos,
      trades: trades.slice(0, 30),
      eventos: eventos.slice(0, 80),
      ...metricas,
    };
  }

  function marcarTradesLidos() {
    tradesNaoLidos = 0;
    return obterEstado();
  }

  function zerarSessao() {
    inicioSessao = Date.now();
    totalMapas = 0;
    duracoesMapasSeg = [];
    mortes = 0;
    levelUps = 0;
    trades = [];
    eventos = [];
    tradesNaoLidos = 0;
    log('info', 'Contadores da sessão zerados');
    return obterEstado();
  }

  function lerRecentes(bytesMax = 65536) {
    if (!caminhoArquivo || !fs.existsSync(caminhoArquivo)) return obterEstado();
    try {
      const st = fs.statSync(caminhoArquivo);
      const inicio = Math.max(0, st.size - bytesMax);
      const len = st.size - inicio;
      if (len <= 0) return obterEstado();
      const fd = fs.openSync(caminhoArquivo, 'r');
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, inicio);
      fs.closeSync(fd);
      offsetBytes = st.size;

      const linhas = buf.toString('utf8').split(/\r?\n/);
      // Pula primeira linha se cortada no meio
      if (inicio > 0 && linhas.length > 1) linhas.shift();
      let qtd = 0;
      for (const l of linhas) {
        const ev = parsearLinhaClientTxt(l);
        if (ev) {
          registrarEvento(ev, false);
          qtd += 1;
        }
      }
      log('info', `Histórico recente lido de Client.txt (${qtd} eventos)`);
    } catch (e) {
      log('erro', 'Falha ao ler histórico de Client.txt', e.message);
    }
    return obterEstado();
  }

  function pararMonitor() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function iniciarMonitor() {
    pararMonitor();
    if (!caminhoArquivo || !fs.existsSync(caminhoArquivo)) return false;
    try {
      offsetBytes = fs.statSync(caminhoArquivo).size;
      log('info', `Monitorando Client.txt em tempo real: ${caminhoArquivo}`);
      timer = setInterval(() => {
        try {
          if (!caminhoArquivo || !fs.existsSync(caminhoArquivo)) return;
          const st = fs.statSync(caminhoArquivo);
          if (st.size < offsetBytes) {
            // Arquivo foi truncado/rotacionado
            offsetBytes = 0;
          }
          if (st.size <= offsetBytes) return;
          const len = Math.min(131072, st.size - offsetBytes);
          const fd = fs.openSync(caminhoArquivo, 'r');
          const buf = Buffer.alloc(len);
          fs.readSync(fd, buf, 0, len, offsetBytes);
          fs.closeSync(fd);
          offsetBytes += len;

          const linhas = buf.toString('utf8').split(/\r?\n/);
          for (const l of linhas) {
            const ev = parsearLinhaClientTxt(l);
            if (ev) registrarEvento(ev, true);
          }
        } catch {}
      }, 1200);
      return true;
    } catch (e) {
      log('erro', 'Falha ao iniciar monitor Client.txt', e.message);
      return false;
    }
  }

  function definirCaminho(novoCaminho) {
    const limpo = String(novoCaminho || '').trim();
    if (!limpo || !fs.existsSync(limpo)) {
      throw new Error('Arquivo Client.txt não encontrado no caminho informado.');
    }
    caminhoArquivo = limpo;
    salvarCfg({ clientTxtPath: limpo });
    iniciarMonitor();
    lerRecentes();
    return obterEstado();
  }

  function definirAlertasTrade(ativo) {
    alertasTrade = Boolean(ativo);
    salvarCfg({ alertasTrade });
    return obterEstado();
  }

  return {
    obterEstado,
    iniciarMonitor,
    pararMonitor,
    definirCaminho,
    definirAlertasTrade,
    lerRecentes,
    zerarSessao,
    marcarTradesLidos,
    registrarEvento,
  };
}

module.exports = {
  criar,
  parsearLinhaClientTxt,
  detectarClientTxt,
  ehZonaSegura,
};
