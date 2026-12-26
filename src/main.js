'use strict';

const { app, BrowserWindow, globalShortcut, Tray, Menu, ipcMain, net, session, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const contaGggMod = require('./core/conta-ggg.js');
const loggerMod = require('./core/logger.js');

const RAIZ = path.join(__dirname, '..');
const ICONE = path.join(RAIZ, 'icone', 'olho.png');
const PASTA_DADOS = path.join(app.getPath('userData'), 'olho-de-horus-dados');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  iniciar();
}

function iniciar() {
  let win = null;
  let tray = null;

  const estadoOverlay = {
    visivel: true,
    clickThrough: false,
    opacidade: 0.92,
    versao: app.getVersion(),
  };

  function enviarEstado() {
    if (win && !win.isDestroyed()) {
      win.webContents.send('overlay:estado', { ...estadoOverlay });
    }
  }

  function alternarVisibilidade() {
    if (!win || win.isDestroyed()) return;
    if (win.isVisible()) {
      win.hide();
      estadoOverlay.visivel = false;
    } else {
      win.showInactive();
      win.setAlwaysOnTop(true, 'screen-saver');
      estadoOverlay.visivel = true;
    }
    enviarEstado();
  }

  function definirClickThrough(ativo) {
    if (!win || win.isDestroyed()) return;
    estadoOverlay.clickThrough = Boolean(ativo);
    win.setIgnoreMouseEvents(estadoOverlay.clickThrough, { forward: true });
    enviarEstado();
  }

  function resetarPosicao() {
    if (!win || win.isDestroyed()) return;
    win.setBounds({ x: 32, y: 32, width: 940, height: 640 });
    win.showInactive();
    estadoOverlay.visivel = true;
    definirClickThrough(false);
  }

  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    const iconOpt = fs.existsSync(ICONE) ? ICONE : undefined;

    win = new BrowserWindow({
      width: 940,
      height: 640,
      minWidth: 720,
      minHeight: 480,
      x: 32,
      y: 32,
      title: 'Olho de Horus · Overlay',
      icon: iconOpt,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      resizable: true,
      hasShadow: false,
      skipTaskbar: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

    if (iconOpt) {
      tray = new Tray(iconOpt);
      tray.setToolTip('Olho de Horus · Overlay PoE 2');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Mostrar / Ocultar (F8)', click: alternarVisibilidade },
        { label: 'Travar / Destravar Cliques (F9)', click: () => definirClickThrough(!estadoOverlay.clickThrough) },
        { label: 'Resetar Posição', click: resetarPosicao },
        { type: 'separator' },
        { label: 'Sair', click: () => app.quit() },
      ]));
      tray.on('click', alternarVisibilidade);
    }

    globalShortcut.register('F8', alternarVisibilidade);
    globalShortcut.register('F9', () => definirClickThrough(!estadoOverlay.clickThrough));

    ipcMain.handle('overlay:obter-estado', () => ({ ...estadoOverlay }));
    ipcMain.handle('overlay:alternar-clique', (_e, val) => {
      const prox = typeof val === 'boolean' ? val : !estadoOverlay.clickThrough;
      definirClickThrough(prox);
      return { ...estadoOverlay };
    });
    ipcMain.handle('overlay:ocultar', () => {
      alternarVisibilidade();
      return { ...estadoOverlay };
    });
    ipcMain.handle('overlay:opacidade', (_e, valor) => {
      const n = Math.min(0.98, Math.max(0.45, Number(valor) || 0.92));
      estadoOverlay.opacidade = n;
      enviarEstado();
      return { ...estadoOverlay };
    });
    ipcMain.handle('overlay:resetar-posicao', () => {
      resetarPosicao();
      return { ...estadoOverlay };
    });

    const logger = loggerMod.criar({
      pastaDados: PASTA_DADOS,
      onLog: (linha) => {
        if (win && !win.isDestroyed()) win.webContents.send('logs:novo', linha);
      },
    });
    logger.info('APP', `Olho de Horus v${app.getVersion()} iniciado`);

    ipcMain.handle('logs:obter', () => ({ linhas: logger.obter(), caminho: logger.caminho() }));
    ipcMain.handle('logs:limpar', () => { logger.limpar(); return { linhas: [], caminho: logger.caminho() }; });
    ipcMain.handle('logs:abrir-pasta', () => shell.showItemInFolder(logger.caminho()));

    // ---------- Etapa 2: Conta GGG & Listagem de Personagens ----------
    const contaGgg = contaGggMod.criar({
      pastaDados: PASTA_DADOS,
      safeStorage,
      fetchFn: (...args) => net.fetch(...args),
      BrowserWindow,
      session,
      logger,
    });

    const estadoConta = {
      conectado: contaGgg.estaConectado(),
      carregando: false,
      carregandoDetalhes: false,
      erro: null,
      erroDetalhes: null,
      accountName: null,
      diag: [],
      chars: [],
      selecionado: null,
      detalhes: {},
    };

    function enviarConta() {
      if (win && !win.isDestroyed()) {
        win.webContents.send('conta:atualizada', { ...estadoConta });
      }
    }

    async function atualizarDetalhes(nomeChar, forcar = false) {
      const alvo = String(nomeChar || estadoConta.selecionado || '').trim();
      if (!alvo || !contaGgg.estaConectado()) return { ...estadoConta };
      estadoConta.carregandoDetalhes = true;
      estadoConta.erroDetalhes = null;
      enviarConta();
      try {
        const det = await contaGgg.obterDetalhesPersonagem(alvo, forcar);
        estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: det };
      } catch (e) {
        estadoConta.erroDetalhes = e.message;
        logger.erro('DET', `Falha ao carregar detalhes de ${alvo}`, e.message);
      } finally {
        estadoConta.carregandoDetalhes = false;
        enviarConta();
      }
      return { ...estadoConta };
    }

    async function atualizarPersonagens(forcar = false) {
      if (!contaGgg.estaConectado()) {
        estadoConta.conectado = false;
        estadoConta.accountName = null;
        estadoConta.diag = [];
        estadoConta.chars = [];
        estadoConta.selecionado = null;
        estadoConta.detalhes = {};
        enviarConta();
        return { ...estadoConta };
      }
      estadoConta.carregando = true;
      estadoConta.erro = null;
      enviarConta();
      try {
        const res = await contaGgg.listarPersonagens(forcar);
        const lista = Array.isArray(res) ? res : (res.chars || []);
        estadoConta.conectado = true;
        estadoConta.accountName = res.accountName || estadoConta.accountName;
        estadoConta.diag = res.diag || [];
        estadoConta.chars = lista;
        if (lista.length && (!estadoConta.selecionado || !lista.some((c) => c.name === estadoConta.selecionado))) {
          estadoConta.selecionado = lista[0].name;
        }
        // Carrega cache local de detalhes do personagem selecionado (sem fazer requisição extra)
        if (estadoConta.selecionado && !estadoConta.detalhes[estadoConta.selecionado]) {
          const cacheDet = contaGgg.lerCacheDetalhes(estadoConta.selecionado);
          if (cacheDet) {
            estadoConta.detalhes = { ...estadoConta.detalhes, [estadoConta.selecionado]: cacheDet };
          }
        }
      } catch (e) {
        estadoConta.erro = e.message;
        if (e.expirada || e.semSessao) estadoConta.conectado = false;
      } finally {
        estadoConta.carregando = false;
        enviarConta();
      }
      return { ...estadoConta };
    }

    ipcMain.handle('conta:obter', () => ({ ...estadoConta }));

    ipcMain.handle('conta:conectar', async () => {
      const r = await contaGgg.abrirLogin();
      if (r && r.conectado) {
        return atualizarPersonagens(!(r.chars && r.chars.length));
      }
      return { ...estadoConta, erro: r && r.erro ? r.erro : null };
    });

    ipcMain.handle('conta:desconectar', async () => {
      await contaGgg.desconectar();
      estadoConta.conectado = false;
      estadoConta.erro = null;
      estadoConta.erroDetalhes = null;
      estadoConta.chars = [];
      estadoConta.selecionado = null;
      estadoConta.detalhes = {};
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('conta:listar-personagens', () => atualizarPersonagens(true));

    ipcMain.handle('conta:selecionar-personagem', (_e, nome) => {
      const alvo = String(nome || '') || null;
      estadoConta.selecionado = alvo;
      if (alvo && !estadoConta.detalhes[alvo]) {
        const cacheDet = contaGgg.lerCacheDetalhes(alvo);
        if (cacheDet) estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: cacheDet };
      }
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('conta:obter-detalhes', (_e, nome, forcar) => atualizarDetalhes(nome, Boolean(forcar)));

    ipcMain.handle('conta:abrir-url', (_e, url) => {
      const u = String(url || '');
      if (/^https:\/\/(www\.)?pathofexile2?\.com\//i.test(u)) {
        shell.openExternal(u);
      }
    });

    if (contaGgg.estaConectado()) {
      setTimeout(atualizarPersonagens, 600);
    }
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
