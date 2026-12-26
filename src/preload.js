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
  aoAtualizar: (cb) => ipcRenderer.on('conta:atualizada', (_e, dados) => cb(dados)),
});

contextBridge.exposeInMainWorld('horusLogs', {
  obter: () => ipcRenderer.invoke('logs:obter'),
  limpar: () => ipcRenderer.invoke('logs:limpar'),
  abrirPasta: () => ipcRenderer.invoke('logs:abrir-pasta'),
  aoLog: (cb) => ipcRenderer.on('logs:novo', (_e, linha) => cb(linha)),
});
