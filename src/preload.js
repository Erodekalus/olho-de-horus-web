'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('horusOverlay', {
  obterEstado: () => ipcRenderer.invoke('overlay:obter-estado'),
  alternarClique: (ativo) => ipcRenderer.invoke('overlay:alternar-clique', ativo),
  ocultar: () => ipcRenderer.invoke('overlay:ocultar'),
  definirOpacidade: (val) => ipcRenderer.invoke('overlay:opacidade', val),
  resetarPosicao: () => ipcRenderer.invoke('overlay:resetar-posicao'),
  aoEstado: (cb) => ipcRenderer.on('overlay:estado', (_e, dados) => cb(dados)),
});

contextBridge.exposeInMainWorld('horusConta', {
  obter: () => ipcRenderer.invoke('conta:obter'),
  conectar: () => ipcRenderer.invoke('conta:conectar'),
  desconectar: () => ipcRenderer.invoke('conta:desconectar'),
  listarPersonagens: () => ipcRenderer.invoke('conta:listar-personagens'),
  selecionarPersonagem: (nome) => ipcRenderer.invoke('conta:selecionar-personagem', nome),
  obterDetalhes: (nome, forcar) => ipcRenderer.invoke('conta:obter-detalhes', nome, forcar),
  abrirUrl: (url) => ipcRenderer.invoke('conta:abrir-url', url),
  listarBuildsLocais: () => ipcRenderer.invoke('pob2:listar-locais'),
  importarPob2: (entrada) => ipcRenderer.invoke('pob2:importar', entrada),
  lerClipboardAgora: (destino) => ipcRenderer.invoke('clip:ler-agora', destino),
  monitorarClipboard: (ativo) => ipcRenderer.invoke('clip:monitorar', ativo),
  definirDestinoClipboard: (destino) => ipcRenderer.invoke('clip:definir-destino', destino),
  removerItemEquipado: (itemKey) => ipcRenderer.invoke('detalhes:remover-item', itemKey),
  stashObter: () => ipcRenderer.invoke('stash:obter'),
  stashSelecionarAba: (id) => ipcRenderer.invoke('stash:selecionar-aba', id),
  stashCriarAba: (nome, cor) => ipcRenderer.invoke('stash:criar-aba', nome, cor),
  stashRemoverAba: (id) => ipcRenderer.invoke('stash:remover-aba', id),
  stashRemoverItem: (abaId, itemId) => ipcRenderer.invoke('stash:remover-item', abaId, itemId),
  stashGerarRegex: (opts) => ipcRenderer.invoke('stash:gerar-regex', opts),
  stashSincronizarOAuth: () => ipcRenderer.invoke('stash:sincronizar-oauth'),
  salvarOAuthClientId: (clientId) => ipcRenderer.invoke('oauth:salvar-client-id', clientId),
  conectarOAuth: () => ipcRenderer.invoke('oauth:conectar'),
  desconectarOAuth: () => ipcRenderer.invoke('oauth:desconectar'),
  aoAtualizar: (cb) => ipcRenderer.on('conta:atualizada', (_e, dados) => cb(dados)),
});

contextBridge.exposeInMainWorld('horusLogs', {
  obter: () => ipcRenderer.invoke('logs:obter'),
  limpar: () => ipcRenderer.invoke('logs:limpar'),
  abrirPasta: () => ipcRenderer.invoke('logs:abrir-pasta'),
  aoLog: (cb) => ipcRenderer.on('logs:novo', (_e, linha) => cb(linha)),
});

contextBridge.exposeInMainWorld('horusCaptura', {
  obter: () => ipcRenderer.invoke('captura:obter'),
  capturar: (opts) => ipcRenderer.invoke('captura:agora', opts),
  alternarAuto: (ativo, intervaloSeg) => ipcRenderer.invoke('captura:auto', ativo, intervaloSeg),
  definirTag: (tag) => ipcRenderer.invoke('captura:tag', tag),
  remover: (id) => ipcRenderer.invoke('captura:remover', id),
  limpar: () => ipcRenderer.invoke('captura:limpar'),
  abrirPasta: () => ipcRenderer.invoke('captura:abrir-pasta'),
  aoAtualizar: (cb) => ipcRenderer.on('captura:atualizada', (_e, dados) => cb(dados)),
});

contextBridge.exposeInMainWorld('horusSessao', {
  obter: () => ipcRenderer.invoke('sessao:obter'),
  selecionarArquivo: () => ipcRenderer.invoke('sessao:selecionar-arquivo'),
  lerRecentes: () => ipcRenderer.invoke('sessao:ler-recentes'),
  zerar: () => ipcRenderer.invoke('sessao:zerar'),
  alternarAlertasTrade: (ativo) => ipcRenderer.invoke('sessao:alertas-trade', ativo),
  marcarLidos: () => ipcRenderer.invoke('sessao:marcar-lidos'),
  copiar: (texto) => ipcRenderer.invoke('sessao:copiar', texto),
  aoAtualizar: (cb) => ipcRenderer.on('sessao:atualizada', (_e, dados) => cb(dados)),
});
