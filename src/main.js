'use strict';

const { app, BrowserWindow, globalShortcut, Tray, Menu, ipcMain, net, session, safeStorage, shell, clipboard, desktopCapturer, dialog, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const contaGggMod = require('./core/conta-ggg.js');
const loggerMod = require('./core/logger.js');
const pob2Mod = require('./core/pob2-parser.js');
const clipMod = require('./core/item-clipboard.js');
const oauthMod = require('./core/oauth-ggg.js');
const stashMod = require('./core/stash-manager.js');
const capturaMod = require('./core/captura-jogo.js');
const sessaoMod = require('./core/sessao-jogo.js');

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

    const oauthGgg = oauthMod.criar({
      pastaDados: PASTA_DADOS,
      safeStorage,
      fetchFn: (...args) => net.fetch(...args),
      shell,
      logger,
    });

    const stashMgr = stashMod.criar({
      pastaDados: PASTA_DADOS,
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
      buildsLocais: pob2Mod.listarBuildsLocais(),
      monitorClipboard: false,
      destinoClipboard: 'personagem',
      ultimoItemClipboard: null,
      oauth: oauthGgg.obterStatus(),
      stash: stashMgr.obter(),
    };

    let timerClipboard = null;
    let ultimoTextoClipboard = '';

    function enviarConta() {
      if (win && !win.isDestroyed()) {
        win.webContents.send('conta:atualizada', { ...estadoConta });
      }
    }

    function salvarDetalhesLocal(nomeChar, det) {
      try {
        const slug = String(nomeChar || '').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
        fs.mkdirSync(PASTA_DADOS, { recursive: true });
        fs.writeFileSync(path.join(PASTA_DADOS, `ggg-det-${slug}.json`), JSON.stringify(det));
      } catch {}
    }

    function notificarItemValioso(item) {
      if (!item || !item.avaliacao || !item.avaliacao.destaque) return;
      logger.info('VALOR', `Base/Item valioso detectado: ${item.name} — ${item.avaliacao.resumo}`, {
        nivel: item.avaliacao.nivel,
        ilvl: item.ilvl,
        raridade: item.raridade,
        motivos: item.avaliacao.motivos,
      });
      try {
        if (Notification && Notification.isSupported()) {
          const titulo = item.avaliacao.nivel === 'ouro'
            ? 'Olho de Horus · Base/Item OURO!'
            : 'Olho de Horus · Base/Item Valioso';
          new Notification({
            title: titulo,
            body: `${item.name}${item.ilvl ? ` (iLvl ${item.ilvl})` : ''}\n${item.avaliacao.resumo}`,
            icon: fs.existsSync(ICONE) ? ICONE : undefined,
          }).show();
        }
      } catch {}
    }

    function aplicarItemClipboard(texto, destinoForcado = null) {
      const item = clipMod.parsearTextoItemPoe(texto);
      if (!item) return null;
      const destino = destinoForcado || estadoConta.destinoClipboard || 'personagem';
      notificarItemValioso(item);

      if (destino === 'bau') {
        estadoConta.stash = stashMgr.adicionarItem(item);
        estadoConta.ultimoItemClipboard = item.avaliacao && item.avaliacao.destaque
          ? `Baú: ${item.name} · ${item.avaliacao.resumo}`
          : `Baú: ${item.name}`;
        enviarConta();
        return item;
      }

      const alvo = estadoConta.selecionado || (estadoConta.chars[0] && estadoConta.chars[0].name) || 'Personagem';
      const atual = estadoConta.detalhes[alvo] || {
        charName: alvo,
        fonte: 'clipboard',
        items: [],
        skills: [],
        passivas: null,
        diag: [],
        atualizadoEm: Date.now(),
      };
      const lista = Array.isArray(atual.items) ? [...atual.items] : [];
      let slotAlvo = item.slot;
      if (slotAlvo === 'Ring' && lista.some((x) => x.slot === 'Ring') && !lista.some((x) => x.slot === 'Ring2')) {
        slotAlvo = 'Ring2';
      }
      const itemFinal = { ...item, slot: slotAlvo, inventoryId: slotAlvo };
      const idx = lista.findIndex((x) => x.slot === slotAlvo && slotAlvo !== 'Outro' && slotAlvo !== 'Flask' && slotAlvo !== 'Charm');
      if (idx >= 0) lista[idx] = itemFinal;
      else lista.unshift(itemFinal);

      const novoDet = {
        ...atual,
        items: lista,
        atualizadoEm: Date.now(),
        diag: [`Último item via Ctrl+C: ${itemFinal.name} (${slotAlvo})`],
      };
      estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: novoDet };
      estadoConta.ultimoItemClipboard = itemFinal.avaliacao && itemFinal.avaliacao.destaque
        ? `${itemFinal.name} (${slotAlvo}) · ${itemFinal.avaliacao.resumo}`
        : `${itemFinal.name} (${slotAlvo})`;
      salvarDetalhesLocal(alvo, novoDet);
      logger.info('CLIP', `Item capturado via Ctrl+C: ${itemFinal.name}`, { slot: slotAlvo, raridade: itemFinal.raridade });
      enviarConta();
      return itemFinal;
    }

    function definirMonitorClipboard(ativo) {
      estadoConta.monitorClipboard = Boolean(ativo);
      if (timerClipboard) {
        clearInterval(timerClipboard);
        timerClipboard = null;
      }
      if (estadoConta.monitorClipboard) {
        ultimoTextoClipboard = clipboard.readText() || '';
        logger.info('CLIP', 'Monitoramento de itens Ctrl+C ativado');
        timerClipboard = setInterval(() => {
          try {
            const txt = clipboard.readText() || '';
            if (txt && txt !== ultimoTextoClipboard) {
              ultimoTextoClipboard = txt;
              if (clipMod.ehTextoItemPoe(txt)) {
                aplicarItemClipboard(txt);
              }
            }
          } catch {}
        }, 600);
      } else {
        logger.info('CLIP', 'Monitoramento de itens Ctrl+C desativado');
      }
      enviarConta();
      return { ...estadoConta };
    }

    async function atualizarDetalhes(nomeChar, forcar = false) {
      const alvo = String(nomeChar || estadoConta.selecionado || '').trim();
      if (!alvo) return { ...estadoConta };
      estadoConta.carregandoDetalhes = true;
      estadoConta.erroDetalhes = null;
      enviarConta();
      try {
        // Se OAuth 2.1 oficial estiver conectado, consulta api.pathofexile.com/character/poe2/{nome}
        if (oauthGgg.obterStatus().conectado) {
          const rawOauth = await oauthGgg.buscarPersonagemPoe2(alvo);
          if (rawOauth && rawOauth.character) {
            const ch = rawOauth.character;
            const detOauth = {
              charName: alvo,
              fonte: 'oauth',
              items: Array.isArray(ch.equipment) ? ch.equipment : [],
              skills: Array.isArray(ch.skills) ? ch.skills : [],
              passivas: ch.passives ? { total: (ch.passives.hashes || []).length, hashes: ch.passives.hashes || [], destaques: [] } : null,
              diag: ['Carregado via API oficial OAuth 2.1 da GGG'],
              atualizadoEm: Date.now(),
            };
            estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: detOauth };
            salvarDetalhesLocal(alvo, detOauth);
            return { ...estadoConta };
          }
        }
        if (contaGgg.estaConectado()) {
          const det = await contaGgg.obterDetalhesPersonagem(alvo, forcar);
          estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: det };
        }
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

    // ---------- Etapa 3: PoB2 (pasta local / código / pobb.in), Ctrl+C e OAuth 2.1 ----------
    ipcMain.handle('pob2:listar-locais', () => {
      estadoConta.buildsLocais = pob2Mod.listarBuildsLocais();
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('pob2:importar', async (_e, entrada) => {
      estadoConta.carregandoDetalhes = true;
      estadoConta.erroDetalhes = null;
      enviarConta();
      try {
        const alvo = estadoConta.selecionado || (estadoConta.chars[0] && estadoConta.chars[0].name) || 'Build PoB2';
        const det = await pob2Mod.importarPob2(entrada, {
          fetchFn: (...args) => net.fetch(...args),
          nomeFallback: alvo,
        });
        const chave = estadoConta.selecionado || det.charName || alvo;
        estadoConta.detalhes = { ...estadoConta.detalhes, [chave]: { ...det, charName: chave } };
        if (!estadoConta.selecionado) estadoConta.selecionado = chave;
        salvarDetalhesLocal(chave, { ...det, charName: chave });
        logger.info('POB2', `Build importada para "${chave}"`, {
          itens: det.items.length,
          skills: det.skills.length,
          passivas: det.passivas ? det.passivas.total : 0,
        });
      } catch (e) {
        estadoConta.erroDetalhes = e.message;
        logger.erro('POB2', 'Falha ao importar PoB2', e.message);
      } finally {
        estadoConta.carregandoDetalhes = false;
        enviarConta();
      }
      return { ...estadoConta };
    });

    ipcMain.handle('clip:ler-agora', (_e, destino) => {
      estadoConta.erroDetalhes = null;
      const txt = clipboard.readText() || '';
      const item = aplicarItemClipboard(txt, destino || null);
      if (!item) {
        estadoConta.erroDetalhes = 'A área de transferência não contém um item do PoE 2. Passe o mouse sobre um item no jogo e aperte Ctrl+C.';
        enviarConta();
      }
      return { ...estadoConta };
    });

    ipcMain.handle('clip:monitorar', (_e, ativo) => definirMonitorClipboard(ativo));

    ipcMain.handle('clip:definir-destino', (_e, destino) => {
      estadoConta.destinoClipboard = destino === 'bau' ? 'bau' : 'personagem';
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('detalhes:remover-item', (_e, itemKey) => {
      const alvo = estadoConta.selecionado;
      if (alvo && estadoConta.detalhes[alvo]) {
        const det = estadoConta.detalhes[alvo];
        const novaLista = (det.items || []).filter((it) => (it.id || `${it.slot}:${it.name}`) !== itemKey);
        const novoDet = { ...det, items: novaLista, atualizadoEm: Date.now() };
        estadoConta.detalhes = { ...estadoConta.detalhes, [alvo]: novoDet };
        salvarDetalhesLocal(alvo, novoDet);
        enviarConta();
      }
      return { ...estadoConta };
    });

    // ---------- Etapa 4: Baús (Stash) ----------
    ipcMain.handle('stash:obter', () => stashMgr.obter());

    ipcMain.handle('stash:selecionar-aba', (_e, id) => {
      estadoConta.stash = stashMgr.selecionarAba(id);
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('stash:criar-aba', (_e, nome, cor) => {
      estadoConta.erroDetalhes = null;
      try {
        estadoConta.stash = stashMgr.criarAba(nome, cor);
      } catch (e) {
        estadoConta.erroDetalhes = e.message;
      }
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('stash:remover-aba', (_e, id) => {
      estadoConta.erroDetalhes = null;
      try {
        estadoConta.stash = stashMgr.removerAba(id);
      } catch (e) {
        estadoConta.erroDetalhes = e.message;
      }
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('stash:remover-item', (_e, abaId, itemId) => {
      estadoConta.stash = stashMgr.removerItem(abaId, itemId);
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('stash:gerar-regex', (_e, opts) => stashMod.gerarRegexBau(opts));

    ipcMain.handle('stash:sincronizar-oauth', async () => {
      estadoConta.erroDetalhes = null;
      if (!oauthGgg.obterStatus().conectado) {
        estadoConta.erroDetalhes = 'Conecte o OAuth 2.1 oficial em Configurações para sincronizar baús direto da GGG, ou use a captura Ctrl+C.';
        enviarConta();
        return { ...estadoConta };
      }
      const ch = estadoConta.chars.find((x) => x.name === estadoConta.selecionado) || estadoConta.chars[0];
      const liga = (ch && ch.league) || 'Standard';
      const res = await oauthGgg.buscarStashesPoe2(liga);
      if (res && Array.isArray(res.stashes)) {
        estadoConta.stash = stashMgr.mesclarAbasOAuth(res.stashes);
      } else {
        estadoConta.erroDetalhes = `Não foi possível carregar baús OAuth da liga "${liga}".`;
      }
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('oauth:salvar-client-id', (_e, clientId) => {
      estadoConta.oauth = oauthGgg.salvarClientId(clientId);
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('oauth:conectar', async () => {
      estadoConta.erro = null;
      try {
        estadoConta.oauth = await oauthGgg.iniciarLogin();
      } catch (e) {
        estadoConta.erro = e.message;
        logger.erro('OAUTH', 'Falha no login OAuth 2.1', e.message);
      }
      enviarConta();
      return { ...estadoConta };
    });

    ipcMain.handle('oauth:desconectar', () => {
      estadoConta.oauth = oauthGgg.desconectar();
      enviarConta();
      return { ...estadoConta };
    });

    // ---------- Fase 2: Captura de Tela do Jogo + Eventos Client.txt ----------
    const capturaJogo = capturaMod.criar({
      pastaDados: PASTA_DADOS,
      desktopCapturer,
      logger,
    });

    const cfgCaptura = {
      ativoAuto: false,
      intervaloSeg: 15,
      tagAtual: 'Combate',
      eventoAtual: null,
      areaAtual: null,
      clientTxt: capturaMod.detectarClientTxt(),
    };
    let timerCapturaAuto = null;
    let timerClientTxt = null;
    let clientTxtPos = 0;

    function estadoCapturaAtual() {
      return capturaJogo.obterEstado(cfgCaptura);
    }

    function enviarCaptura() {
      if (win && !win.isDestroyed()) {
        win.webContents.send('captura:atualizada', estadoCapturaAtual());
      }
    }

    async function executarCaptura({ tag, nota, evento = 'manual' } = {}) {
      try {
        await capturaJogo.capturarAgora({
          tag: tag || cfgCaptura.tagAtual,
          nota: nota || '',
          personagem: estadoConta.selecionado || null,
          area: cfgCaptura.areaAtual || null,
          evento,
        });
        enviarCaptura();
      } catch (e) {
        logger.erro('CAPTURA', 'Erro ao capturar tela do jogo', e.message);
      }
      return estadoCapturaAtual();
    }

    function definirCapturaAuto(ativo, intervaloSeg) {
      cfgCaptura.ativoAuto = Boolean(ativo);
      if (intervaloSeg) cfgCaptura.intervaloSeg = Math.max(5, Math.min(300, Number(intervaloSeg) || 15));
      if (timerCapturaAuto) {
        clearInterval(timerCapturaAuto);
        timerCapturaAuto = null;
      }
      if (cfgCaptura.ativoAuto) {
        logger.info('CAPTURA', `Captura contínua ativada a cada ${cfgCaptura.intervaloSeg}s`);
        timerCapturaAuto = setInterval(() => {
          executarCaptura({ evento: 'automatico' });
        }, cfgCaptura.intervaloSeg * 1000);
      } else {
        logger.info('CAPTURA', 'Captura contínua desativada');
      }
      enviarCaptura();
      return estadoCapturaAtual();
    }

    // ---------- Fase 2: Monitor em Tempo Real Client.txt (Sessão + Trades + Mapas/h) ----------
    let sessaoJogo = null;
    function enviarSessao() {
      if (win && !win.isDestroyed() && sessaoJogo) {
        win.webContents.send('sessao:atualizada', sessaoJogo.obterEstado());
      }
    }

    sessaoJogo = sessaoMod.criar({
      pastaDados: PASTA_DADOS,
      logger,
      onEvento: (ev, st) => {
        cfgCaptura.eventoAtual = ev.resumo;
        if (ev.area) cfgCaptura.areaAtual = ev.area;
        cfgCaptura.clientTxt = st.caminhoArquivo;

        if (ev.tipo === 'trade' && st.alertasTrade) {
          try {
            if (Notification && Notification.isSupported()) {
              new Notification({
                title: 'Olho de Horus · Sussurro de Trade',
                body: ev.resumo,
              }).show();
            }
          } catch {}
        }

        if (cfgCaptura.ativoAuto && (ev.tipo === 'area' || ev.tipo === 'level_up' || ev.tipo === 'morte')) {
          executarCaptura({
            tag: ev.tipo === 'area' ? 'Mapa / Atlas' : cfgCaptura.tagAtual,
            nota: ev.resumo,
            evento: ev.tipo,
          });
        } else {
          enviarCaptura();
        }
        enviarSessao();
      },
    });

    cfgCaptura.clientTxt = sessaoJogo.obterEstado().caminhoArquivo;
    if (cfgCaptura.clientTxt) {
      sessaoJogo.lerRecentes();
      sessaoJogo.iniciarMonitor();
    }

    ipcMain.handle('sessao:obter', () => sessaoJogo.obterEstado());
    ipcMain.handle('sessao:selecionar-arquivo', async () => {
      const res = await dialog.showOpenDialog(win, {
        title: 'Selecionar Client.txt do Path of Exile 2',
        properties: ['openFile'],
        filters: [
          { name: 'Log do PoE 2 (Client.txt)', extensions: ['txt'] },
          { name: 'Todos os arquivos', extensions: ['*'] },
        ],
      });
      if (!res.canceled && res.filePaths && res.filePaths[0]) {
        const st = sessaoJogo.definirCaminho(res.filePaths[0]);
        cfgCaptura.clientTxt = st.caminhoArquivo;
        enviarCaptura();
        enviarSessao();
        return st;
      }
      return sessaoJogo.obterEstado();
    });
    ipcMain.handle('sessao:ler-recentes', () => {
      const st = sessaoJogo.lerRecentes();
      enviarSessao();
      return st;
    });
    ipcMain.handle('sessao:zerar', () => {
      const st = sessaoJogo.zerarSessao();
      enviarSessao();
      return st;
    });
    ipcMain.handle('sessao:alertas-trade', (_e, ativo) => {
      const st = sessaoJogo.definirAlertasTrade(ativo);
      enviarSessao();
      return st;
    });
    ipcMain.handle('sessao:marcar-lidos', () => {
      const st = sessaoJogo.marcarTradesLidos();
      enviarSessao();
      return st;
    });
    ipcMain.handle('sessao:copiar', (_e, texto) => {
      clipboard.writeText(String(texto || ''));
      return true;
    });

    globalShortcut.register('F10', () => executarCaptura({ evento: 'atalho-F10' }));

    ipcMain.handle('captura:obter', () => estadoCapturaAtual());
    ipcMain.handle('captura:agora', (_e, opts) => executarCaptura(opts || {}));
    ipcMain.handle('captura:auto', (_e, ativo, intervaloSeg) => definirCapturaAuto(ativo, intervaloSeg));
    ipcMain.handle('captura:tag', (_e, tag) => {
      cfgCaptura.tagAtual = String(tag || 'Combate');
      enviarCaptura();
      return estadoCapturaAtual();
    });
    ipcMain.handle('captura:remover', (_e, id) => {
      capturaJogo.removerCaptura(id);
      enviarCaptura();
      return estadoCapturaAtual();
    });
    ipcMain.handle('captura:limpar', () => {
      capturaJogo.limparTodas();
      enviarCaptura();
      return estadoCapturaAtual();
    });
    ipcMain.handle('captura:abrir-pasta', () => {
      const p = capturaJogo.pastaCapturas();
      fs.mkdirSync(p, { recursive: true });
      shell.openPath(p);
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
