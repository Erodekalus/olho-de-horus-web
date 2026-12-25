// Olho de Horus — Logger do backend (memória + arquivo horus-backend.log)
'use strict';

const fs = require('fs');
const path = require('path');

function criar({ pastaDados, onLog }) {
  const arqLog = path.join(pastaDados, 'horus-backend.log');
  const linhas = [];

  try {
    fs.mkdirSync(pastaDados, { recursive: true });
    fs.writeFileSync(arqLog, `=== Olho de Horus Log iniciado em ${new Date().toISOString()} ===\n`);
  } catch {}

  function escrever(nivel, origem, msg, extra) {
    const hora = new Date().toLocaleTimeString('pt-BR', { hour12: false });
    const det = extra !== undefined ? ` | ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : '';
    const linha = `[${hora}] [${nivel}] [${origem}] ${msg}${det}`;
    linhas.push(linha);
    if (linhas.length > 300) linhas.shift();
    try { fs.appendFileSync(arqLog, linha + '\n'); } catch {}
    if (onLog) onLog(linha);
    return linha;
  }

  return {
    info: (origem, msg, extra) => escrever('INFO', origem, msg, extra),
    warn: (origem, msg, extra) => escrever('WARN', origem, msg, extra),
    erro: (origem, msg, extra) => escrever('ERRO', origem, msg, extra),
    obter: () => [...linhas],
    limpar: () => {
      linhas.length = 0;
      try { fs.writeFileSync(arqLog, ''); } catch {}
    },
    caminho: () => arqLog,
  };
}

module.exports = { criar };
