(function () {
  'use strict';

  if (!window.horusOverlay) {
    document.body.classList.add('web-preview');
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const overlayBridge = window.horusOverlay || {
    obterEstado: () => Promise.resolve({ visivel: true, clickThrough: false, opacidade: 0.96, versao: '0.2.0-preview' }),
    alternarClique: (v) => Promise.resolve({ visivel: true, clickThrough: Boolean(v), opacidade: 0.96, versao: '0.2.0-preview' }),
    ocultar: () => Promise.resolve({ visivel: false, clickThrough: false, opacidade: 0.96, versao: '0.2.0-preview' }),
    definirOpacidade: (v) => Promise.resolve({ visivel: true, clickThrough: false, opacidade: Number(v), versao: '0.2.0-preview' }),
    resetarPosicao: () => Promise.resolve({ visivel: true, clickThrough: false, opacidade: 0.96, versao: '0.2.0-preview' }),
    aoEstado: () => {},
  };

  const contaBridge = window.horusConta || criarFallbackConta();
  const logsBridge = window.horusLogs || {
    obter: () => Promise.resolve({ linhas: ['[preview] Logs do backend disponíveis apenas no .exe'], caminho: '' }),
    limpar: () => Promise.resolve({ linhas: [] }),
    abrirPasta: () => {},
    aoLog: () => {},
  };
  const capturaBridge = window.horusCaptura || {
    obter: () => Promise.resolve({ pastaCapturas: '', tags: ['Combate', 'Inventário', 'Baú', 'Habilidades', 'Árvore Passiva', 'Mapa / Atlas', 'Trade / Loja', 'Outro'], total: 0, capturas: [], ativoAuto: false, intervaloSeg: 15, tagAtual: 'Combate', eventoAtual: null, clientTxt: null }),
    capturar: () => Promise.resolve({ total: 0, capturas: [] }),
    alternarAuto: () => Promise.resolve({ ativoAuto: false }),
    definirTag: (t) => Promise.resolve({ tagAtual: t }),
    remover: () => Promise.resolve({}),
    limpar: () => Promise.resolve({ total: 0, capturas: [] }),
    abrirPasta: () => {},
    aoAtualizar: () => {},
  };
  const sessaoBridge = window.horusSessao || {
    obter: () => Promise.resolve({ caminhoArquivo: null, monitorando: false, alertasTrade: true, areaAtual: null, totalMapas: 0, mapasPorHora: 0, tempoMedioMapaSeg: 0, tempoAreaAtualSeg: 0, mortes: 0, levelUps: 0, tradesNaoLidos: 0, trades: [], eventos: [] }),
    selecionarArquivo: () => Promise.resolve({}),
    lerRecentes: () => Promise.resolve({}),
    zerar: () => Promise.resolve({ totalMapas: 0, mortes: 0, levelUps: 0, trades: [], eventos: [] }),
    alternarAlertasTrade: (v) => Promise.resolve({ alertasTrade: Boolean(v) }),
    marcarLidos: () => Promise.resolve({ tradesNaoLidos: 0 }),
    copiar: (t) => { navigator.clipboard?.writeText(String(t || '')).catch(() => {}); return Promise.resolve(true); },
    aoAtualizar: () => {},
  };

  const fmtDur = (seg) => {
    const s = Math.max(0, Math.floor(Number(seg) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}m ${String(r).padStart(2, '0')}s`;
  };

  const state = {
    tab: 'inicio',
    collapsed: false,
    filtro: '',
    itemFocado: null,
    stashFiltro: '',
    stashRaridade: 'todas',
    stashMinIlvl: '',
    stashItemFocado: null,
    stashRegexRes: null,
    sessaoFiltro: 'todos',
    overlay: { visivel: true, clickThrough: false, opacidade: 0.96, versao: '1.2.1' },
    conta: {
      conectado: false,
      carregando: false,
      carregandoDetalhes: false,
      erro: null,
      erroDetalhes: null,
      chars: [],
      selecionado: null,
      detalhes: {},
      buildsLocais: [],
      monitorClipboard: false,
      destinoClipboard: 'personagem',
      oauth: { clientId: '', conectado: false },
      stash: { abaAtiva: 'geral', abas: [], totalItens: 0 },
    },
    logs: { linhas: [], caminho: '' },
    captura: { pastaCapturas: '', tags: ['Combate', 'Inventário', 'Baú', 'Habilidades', 'Árvore Passiva', 'Mapa / Atlas', 'Trade / Loja', 'Outro'], total: 0, capturas: [], ativoAuto: false, intervaloSeg: 15, tagAtual: 'Combate', eventoAtual: null, clientTxt: null },
    sessao: { caminhoArquivo: null, monitorando: false, alertasTrade: true, areaAtual: null, totalMapas: 0, mapasPorHora: 0, tempoMedioMapaSeg: 0, tempoAreaAtualSeg: 0, mortes: 0, levelUps: 0, tradesNaoLidos: 0, trades: [], eventos: [] },
  };

  function aplicarEstadoOverlay(ov) {
    if (!ov) return;
    state.overlay = { ...state.overlay, ...ov };

    const shell = document.getElementById('overlay-shell');
    const btnClick = document.getElementById('btn-click-mode');
    const ver = document.getElementById('ver-label');

    if (shell) {
      shell.style.opacity = String(state.overlay.opacidade || 0.96);
      shell.classList.toggle('locked', Boolean(state.overlay.clickThrough));
    }
    if (btnClick) {
      btnClick.classList.toggle('locked', Boolean(state.overlay.clickThrough));
      btnClick.textContent = state.overlay.clickThrough ? '🔒 Click-Through' : '🔓 Interativo';
    }
    if (ver) {
      ver.textContent = `PoE2 Assist · v${state.overlay.versao || '0.2.0'}`;
    }
  }

  function aplicarEstadoConta(c) {
    if (!c) return;
    state.conta = { ...state.conta, ...c };
    const dot = document.getElementById('ggg-dot');
    const txt = document.getElementById('ggg-status-txt');
    if (dot) {
      dot.className = `dot ${state.conta.conectado ? 'green' : 'red'}`;
    }
    if (txt) {
      txt.textContent = state.conta.conectado
        ? `GGG conectada (${(state.conta.chars || []).length})`
        : 'GGG desconectada';
    }
  }

  function charAtivo() {
    const lista = state.conta.chars || [];
    return lista.find((c) => c.name === state.conta.selecionado) || lista[0] || null;
  }

  function render() {
    const root = document.getElementById('conteudo');
    if (!root) return;

    document.querySelectorAll('.nav-item[data-tab]').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === state.tab);
    });

    const c = state.conta;
    const ativo = charAtivo();

    if (state.tab === 'inicio') {
      const detAtivo = (ativo && c.detalhes && c.detalhes[ativo.name]) || null;
      const statsAtivo = detAtivo && detAtivo.stats ? detAtivo.stats : null;
      const totalStash = (c.stash && c.stash.totalItens) || 0;
      const alertas = [];
      if (statsAtivo) {
        if (statsAtivo.fireRes != null && statsAtivo.fireRes < 75) alertas.push(`Resistência a Fogo em ${statsAtivo.fireRes}% (meta: 75%)`);
        if (statsAtivo.coldRes != null && statsAtivo.coldRes < 75) alertas.push(`Resistência a Frio em ${statsAtivo.coldRes}% (meta: 75%)`);
        if (statsAtivo.lightningRes != null && statsAtivo.lightningRes < 75) alertas.push(`Resistência a Raio em ${statsAtivo.lightningRes}% (meta: 75%)`);
        if (statsAtivo.chaosRes != null && statsAtivo.chaosRes < 0) alertas.push(`Resistência a Caos negativa (${statsAtivo.chaosRes}%)`);
      }
      if (detAtivo && Array.isArray(detAtivo.items) && detAtivo.items.length < 9) {
        alertas.push(`${detAtivo.items.length}/10 slots preenchidos na aba Personagem`);
      }

      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Início</h1>
            <p class="page-sub">Assistente Overlay completo para Path of Exile 2 — Conta GGG, Build PoB2, Ctrl+C e Baús.</p>
          </div>
          <div style="display:flex;gap:8px">
            ${c.conectado
              ? `<button id="btn-go-personagem" class="btn-gold-solid">Abrir Personagem →</button>`
              : `<button id="btn-login-hero" class="btn-gold-solid">Conectar conta GGG →</button>`}
          </div>
        </div>

        <div class="home-grid">
          <div class="col-stack">
            <div class="hero-card">
              <div class="hero-kicker">${c.conectado ? 'OLHO DE HORUS · PRONTO PARA JOGAR' : 'CONECTE SUA CONTA GGG'}</div>
              <div class="hero-title">${ativo ? esc(ativo.name) : 'Assistente PoE 2'}</div>
              <p class="page-sub">${ativo ? `${esc(ativo.class || 'Classe')} · Nível ${ativo.level || '?'} · Liga ${esc(ativo.league || 'PoE 2')}` : 'Entre com sua conta oficial do pathofexile2.com para listar personagens e acompanhar sua build.'}</p>
              <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
                <button id="btn-go-conta" class="btn-outline">Personagens (${(c.chars || []).length})</button>
                <button id="btn-go-baus" class="btn-outline">Baús (${totalStash} itens)</button>
                <button id="btn-toggle-clip" class="${c.monitorClipboard ? 'pill-btn locked' : 'btn-outline'}">${c.monitorClipboard ? '🟢 Ctrl+C Ativo' : '📋 Ativar Ctrl+C'}</button>
              </div>
            </div>

            <div class="card">
              <div class="card-kicker">DIAGNÓSTICO RÁPIDO DA BUILD</div>
              ${!detAtivo ? `
                <p class="page-sub">Importe sua build do <b>Path of Building 2</b> ou copie itens com <b>Ctrl+C</b> na aba Personagem para ativar o diagnóstico de resistências e slots.</p>
              ` : alertas.length ? `
                <div style="display:flex;flex-direction:column;gap:6px;font-size:12px">
                  ${alertas.map((a) => `<div style="color:var(--gold)">⚠ ${esc(a)}</div>`).join('')}
                </div>
              ` : `
                <div style="color:var(--green);font-size:12px;font-weight:600">✓ Resistências elementais e equipamentos principais em dia!</div>
              `}
            </div>
          </div>

          <div class="col-stack">
            <div class="card">
              <div class="card-kicker">CONTA GGG</div>
              <div style="font-size:15px;font-weight:700;margin-bottom:4px;color:${c.conectado ? 'var(--green)' : 'var(--text)'}">
                ${c.conectado ? `Conectada · ${c.chars.length} personagem(ns)` : 'Desconectada'}
              </div>
              <div style="font-size:12px;color:var(--muted)">
                ${c.conectado && c.accountName ? `Conta: ${esc(c.accountName)}` : 'Nenhuma senha salva — sessão oficial GGG.'}
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:6px">
                PoB2 locais: <b>${(c.buildsLocais || []).length}</b> · OAuth 2.1: <b>${c.oauth && c.oauth.conectado ? 'Ativo' : 'Opcional'}</b>
              </div>
            </div>

            <div class="card">
              <div class="card-kicker">ATALHOS DO OVERLAY</div>
              <div class="shortcut-row"><kbd>F8</kbd><span>Mostrar / ocultar overlay</span></div>
              <div class="shortcut-row"><kbd>F9</kbd><span>Travar / destravar cliques</span></div>
              <div class="shortcut-row"><kbd>Ctrl K</kbd><span>Buscar personagem ou item</span></div>
            </div>
          </div>
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'conta') {
      const q = state.filtro.trim().toLowerCase();
      const charsFiltrados = (c.chars || []).filter((ch) => !q || String(ch.name || '').toLowerCase().includes(q) || String(ch.class || '').toLowerCase().includes(q) || String(ch.league || '').toLowerCase().includes(q));

      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Minha Conta</h1>
            <p class="page-sub">${c.conectado ? `${c.chars.length} personagem(ns) encontrados na sua conta GGG.` : 'Entre no pathofexile.com para listar seus personagens.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            ${c.conectado
              ? `<button id="btn-refresh-chars" class="btn-gold-solid" ${c.carregando ? 'disabled' : ''}>${c.carregando ? 'Buscando…' : 'Atualizar lista'}</button>
                 <button id="btn-logout-ggg" class="btn-outline">Desconectar</button>`
              : `<button id="btn-login-ggg" class="btn-gold-solid">Entrar no pathofexile.com</button>`}
          </div>
        </div>

        ${c.erro ? `<div class="err-banner">⚠ ${esc(c.erro)}</div>` : ''}

        ${!c.conectado ? `
          <div class="card">
            <div class="card-kicker">LOGIN OFICIAL PATH OF EXILE</div>
            <p class="page-sub" style="margin-bottom:10px">Ao clicar em <b>Entrar no pathofexile.com</b>, uma janela oficial da GGG será aberta. O aplicativo guarda apenas o token de sessão criptografado localmente.</p>
          </div>
        ` : `
          <div class="card">
            <div class="card-kicker">PERSONAGENS DA CONTA ${q ? `(FILTRO: "${esc(state.filtro)}")` : ''}</div>
            ${charsFiltrados.length ? `
              <div class="char-grid">
                ${charsFiltrados.map((ch) => {
                  const sel = ativo && ch.name === ativo.name;
                  return `
                    <button class="char-card ${sel ? 'selected' : ''}" data-pick-char="${esc(ch.name)}">
                      <div class="char-head">
                        <span class="char-name">${esc(ch.name)}</span>
                        ${sel ? '<span class="char-badge">Selecionado</span>' : `<span style="font-size:11px;color:var(--gold)">Nv ${ch.level || '?'}</span>`}
                      </div>
                      <div class="char-meta">${esc(ch.class || 'Sem classe')} · Nível ${ch.level || '?'}</div>
                      <div class="char-meta" style="font-size:11px">Liga: ${esc(ch.league || 'Standard')}</div>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : `
              <p class="page-sub">Nenhum personagem retornado pela API GGG.</p>
              ${c.accountName ? `<p class="page-sub" style="margin-top:6px">Conta detectada: <b>${esc(c.accountName)}</b></p>` : ''}
              ${(c.diag && c.diag.length) ? `<div style="margin-top:8px;font-size:11px;color:var(--muted);line-height:1.5">${c.diag.map((d) => `<div>• ${esc(d)}</div>`).join('')}</div>` : ''}
            `}
          </div>
        `}
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'personagem') {
      const det = (ativo && c.detalhes && c.detalhes[ativo.name]) || null;
      const items = (det && Array.isArray(det.items)) ? det.items : [];
      const passivas = (det && det.passivas) || null;
      const stats = (det && det.stats) || null;
      const buildsLocais = Array.isArray(c.buildsLocais) ? c.buildsLocais : [];
      const porSlot = {};
      for (const it of items) {
        if (!porSlot[it.slot]) porSlot[it.slot] = it;
      }
      const focado = (state.itemFocado && items.find((i) => (i.id || i.slot + ':' + i.name) === state.itemFocado)) || items[0] || null;
      const slotDefs = [
        ['Weapon', 'Arma 1', true],
        ['Helm', 'Elmo', false],
        ['Offhand', 'Arma 2', true],
        ['Ring', 'Anel 1', false],
        ['BodyArmour', 'Peitoral', true],
        ['Ring2', 'Anel 2', false],
        ['Gloves', 'Luvas', false],
        ['Belt', 'Cinto', false],
        ['Boots', 'Botas', false],
      ];
      const listaSlots = [
        ['Weapon', 'Arma 1'],
        ['Offhand', 'Arma 2'],
        ['Helm', 'Elmo'],
        ['BodyArmour', 'Peitoral'],
        ['Gloves', 'Luvas'],
        ['Boots', 'Botas'],
        ['Amulet', 'Amuleto'],
        ['Ring', 'Anel 1'],
        ['Ring2', 'Anel 2'],
        ['Belt', 'Cinto'],
      ];

      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">${ativo ? esc(ativo.name) : 'Personagem'}</h1>
            <p class="page-sub">${ativo ? `${esc(ativo.class || 'Classe')} · Nível ${ativo.level || '?'} · Liga ${esc(ativo.league || 'PoE 2')}` : 'Selecione um personagem ou importe uma build do Path of Building 2.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-toggle-clip" class="${c.monitorClipboard ? 'pill-btn locked' : 'btn-outline'}">${c.monitorClipboard ? '🟢 Ctrl+C Ativo' : '📋 Monitorar Ctrl+C'}</button>
            <button id="btn-read-clip" class="btn-outline" title="Lê o item que você acabou de copiar com Ctrl+C no PoE 2">Ler Ctrl+C</button>
            <button id="btn-ir-conta" class="btn-outline">Trocar…</button>
          </div>
        </div>

        ${c.erroDetalhes ? `<div class="err-banner">⚠ ${esc(c.erroDetalhes)}</div>` : ''}

        <div class="metrics-strip">
          <div class="metric-cell"><div class="metric-lbl">NÍVEL</div><div class="metric-val">${ativo ? esc(ativo.level) : (det && det.level ? det.level : '—')}</div></div>
          <div class="metric-cell"><div class="metric-lbl">${stats && stats.life ? 'VIDA' : 'ITENS EQUIP.'}</div><div class="metric-val">${stats && stats.life ? stats.life.toLocaleString('pt-BR') : (det ? items.length : '—')}</div></div>
          <div class="metric-cell"><div class="metric-lbl">${stats && stats.energyShield ? 'ESCUDO' : 'HABILIDADES'}</div><div class="metric-val">${stats && stats.energyShield ? stats.energyShield.toLocaleString('pt-BR') : (det ? (det.skills || []).length : '—')}</div></div>
          <div class="metric-cell"><div class="metric-lbl">${stats && stats.dps ? 'DPS (PoB2)' : 'PASSIVAS'}</div><div class="metric-val">${stats && stats.dps ? stats.dps.toLocaleString('pt-BR') : (passivas ? passivas.total : '—')}</div></div>
        </div>

        ${stats && (stats.fireRes != null || stats.coldRes != null || stats.lightningRes != null || stats.chaosRes != null) ? `
          <div class="res-bar">
            <span>RESISTÊNCIAS</span>
            <span style="color:var(--red)">Fogo ${stats.fireRes != null ? `${stats.fireRes}%` : '—'}</span>
            <span style="color:var(--blue)">Frio ${stats.coldRes != null ? `${stats.coldRes}%` : '—'}</span>
            <span style="color:var(--gold)">Raio ${stats.lightningRes != null ? `${stats.lightningRes}%` : '—'}</span>
            <span style="color:var(--purple)">Caos ${stats.chaosRes != null ? `${stats.chaosRes}%` : '—'}</span>
          </div>
        ` : ''}

        <div class="card">
          <div class="card-kicker">IMPORTAR DO PATH OF BUILDING 2 (PoB2) OU CTRL+C NO JOGO</div>
          <div class="import-row">
            <input id="input-pob2" class="text-input" type="text" placeholder="Cole aqui um código PoB2 ou link https://pobb.in/..." />
            <button id="btn-import-pob2" class="btn-gold-solid" ${c.carregandoDetalhes ? 'disabled' : ''}>${c.carregandoDetalhes ? 'Importando…' : 'Importar PoB2'}</button>
          </div>
          ${buildsLocais.length ? `
            <div class="import-row" style="margin-top:8px">
              <select id="select-pob2-local" class="text-input">
                ${buildsLocais.map((b) => `<option value="${esc(b.caminho)}">${esc(b.nome)}</option>`).join('')}
              </select>
              <button id="btn-import-pob2-local" class="btn-outline">Carregar build local</button>
              <button id="btn-scan-pob2" class="btn-outline" title="Reescanear pasta do Path of Building 2">↻</button>
            </div>
          ` : `
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;gap:8px">
              <span class="page-sub" style="margin:0">Dica: salve sua build no Path of Building 2 (Documentos) ou passe o mouse nos itens do jogo e aperte <b>Ctrl+C</b> com o monitor ativo.</span>
              <button id="btn-scan-pob2" class="btn-outline">Buscar pasta PoB2</button>
            </div>
          `}
        </div>

        <div class="card">
          <div class="card-kicker">ITENS EQUIPADOS ${det ? `· ${items.length} encontrado(s)` : ''} ${c.ultimoItemClipboard ? `· Último Ctrl+C: ${esc(c.ultimoItemClipboard)}` : ''}</div>
          <div class="equip-grid">
            <div class="paperdoll">
              ${slotDefs.map(([key, label, tall]) => {
                const it = porSlot[key];
                const itemKey = it ? (it.id || `${it.slot}:${it.name}`) : '';
                const sel = focado && it && (focado.id || `${focado.slot}:${focado.name}`) === itemKey;
                const rarCls = it ? `rar-${esc(it.raridade || 'normal')}` : '';
                return `
                  <button class="doll-slot ${tall ? 'tall' : ''} ${it ? 'filled ' + rarCls : ''} ${sel ? 'active' : ''}" ${it ? `data-item-key="${esc(itemKey)}"` : 'disabled'} title="${it ? esc(it.name) : label}">
                    ${it && it.icon ? `<img class="doll-ico" src="${esc(it.icon)}" alt="" />` : ''}
                    <span class="doll-lbl">${it ? esc(it.name) : label}</span>
                  </button>
                `;
              }).join('')}
            </div>

            <div class="slot-right">
              ${focado ? `
                <div class="item-tooltip rar-${esc(focado.raridade || 'normal')}">
                  <div class="tt-head">
                    <div>
                      <div class="tt-name">${esc(focado.name)}</div>
                      ${focado.typeLine ? `<div class="tt-type">${esc(focado.typeLine)}</div>` : ''}
                    </div>
                    <span class="tt-slot">${esc(focado.slot)}${focado.ilvl ? ` · iLvl ${focado.ilvl}` : ''}</span>
                  </div>
                  ${focado.avaliacao && focado.avaliacao.destaque ? `
                    <div class="tt-val ${focado.avaliacao.nivel === 'ouro' ? 'ouro' : ''}">
                      <div class="tt-val-title">${focado.avaliacao.nivel === 'ouro' ? '★ Base / Item Ouro (PoE 2)' : '★ Destaque de Valor (PoE 2)'}</div>
                      ${(focado.avaliacao.motivos || []).map((m) => `<div>${esc(m)}</div>`).join('')}
                    </div>
                  ` : ''}
                  ${focado.propriedades && focado.propriedades.length ? `<div class="tt-sec">${focado.propriedades.map((p) => `<div><span>${esc(p.name)}:</span> <b>${esc(p.val)}</b></div>`).join('')}</div>` : ''}
                  ${focado.implicitMods && focado.implicitMods.length ? `<div class="tt-sec tt-imp">${focado.implicitMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                  ${focado.enchantMods && focado.enchantMods.length ? `<div class="tt-sec tt-enc">${focado.enchantMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                  ${focado.runeMods && focado.runeMods.length ? `<div class="tt-sec tt-enc">${focado.runeMods.map((m) => `<div>${esc(m)} (runa)</div>`).join('')}</div>` : ''}
                  ${focado.explicitMods && focado.explicitMods.length ? `<div class="tt-sec tt-exp">${focado.explicitMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                  ${focado.corrupted ? `<div class="tt-corrupt">Corrompido</div>` : ''}
                </div>
              ` : `
                <div class="slot-table">
                  ${listaSlots.map(([key, label]) => {
                    const it = porSlot[key];
                    return `<div class="slot-row"><span class="slot-name">${label}</span><span class="slot-item">${it ? esc(it.name) : '—'}</span></div>`;
                  }).join('')}
                </div>
              `}
            </div>
          </div>

          ${det && items.length ? `
            <div class="slot-table" style="margin-top:14px">
              ${items.map((it) => {
                const itemKey = it.id || `${it.slot}:${it.name}`;
                const sel = focado && (focado.id || `${focado.slot}:${focado.name}`) === itemKey;
                return `<button class="slot-row slot-btn ${sel ? 'active' : ''}" data-item-key="${esc(itemKey)}">
                  <span class="slot-name">${esc(it.slot)}</span>
                  <span class="slot-item rar-txt-${esc(it.raridade || 'normal')}">${esc(it.name)}${it.typeLine ? ` <span class="slot-type">${esc(it.typeLine)}</span>` : ''}</span>
                  <span class="slot-mods">${(it.explicitMods || []).length} mod(s)</span>
                </button>`;
              }).join('')}
            </div>
          ` : ''}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'baus') {
      const stash = c.stash || { abaAtiva: 'geral', abas: [], totalItens: 0 };
      const abas = Array.isArray(stash.abas) ? stash.abas : [];
      const abaAtual = abas.find((a) => a.id === stash.abaAtiva) || abas[0] || { id: 'geral', nome: 'Geral', itens: [] };
      const qStash = (state.stashFiltro || '').trim().toLowerCase();
      const rarFiltro = state.stashRaridade || 'todas';
      const minIlvl = parseInt(state.stashMinIlvl || '0', 10) || 0;

      const itensFiltrados = (abaAtual.itens || []).filter((it) => {
        if (rarFiltro !== 'todas' && String(it.raridade || '').toLowerCase() !== rarFiltro) return false;
        if (minIlvl > 0 && (Number(it.ilvl || 0) < minIlvl)) return false;
        if (!qStash) return true;
        const bloco = [
          it.name,
          it.typeLine,
          it.slot,
          ...(it.implicitMods || []),
          ...(it.explicitMods || []),
          ...(it.runeMods || []),
        ].join(' ').toLowerCase();
        return bloco.includes(qStash);
      });

      const itemBauFocado = (state.stashItemFocado && itensFiltrados.find((i) => i.id === state.stashItemFocado)) || itensFiltrados[0] || null;
      const modoBauAtivo = c.monitorClipboard && c.destinoClipboard === 'bau';

      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Baús (Stash)</h1>
            <p class="page-sub">${stash.totalItens || 0} item(ns) catalogados em ${abas.length} aba(s) · Busca instantânea e gerador de Regex PoE 2.</p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-stash-clip-toggle" class="${modoBauAtivo ? 'pill-btn locked' : 'btn-gold-solid'}">${modoBauAtivo ? '🟢 Capturando Ctrl+C → Baú' : '📦 Capturar Ctrl+C no Baú'}</button>
            <button id="btn-stash-clip-once" class="btn-outline">Ler Ctrl+C</button>
            <button id="btn-stash-oauth" class="btn-outline">Sincronizar OAuth</button>
          </div>
        </div>

        ${c.erroDetalhes ? `<div class="err-banner">⚠ ${esc(c.erroDetalhes)}</div>` : ''}

        <div class="card">
          <div class="card-kicker">ABAS DO BAÚ</div>
          <div class="stash-tabs-bar">
            ${abas.map((a) => `
              <button class="stash-tab-pill ${a.id === abaAtual.id ? 'active' : ''}" data-stash-tab="${esc(a.id)}" style="--tab-cor:${esc(a.cor || '#e8c882')}">
                <span class="stash-dot"></span>
                <span>${esc(a.nome)}</span>
                <small>${(a.itens || []).length}</small>
              </button>
            `).join('')}
          </div>
          <div class="import-row" style="margin-top:10px">
            <input id="input-nova-aba" class="text-input" type="text" placeholder="Nome de uma nova aba (ex.: Joias, Waystones, Anéis)..." />
            <button id="btn-criar-aba" class="btn-outline">+ Nova aba</button>
            ${abas.length > 1 ? `<button id="btn-remover-aba" class="btn-outline" title="Remover aba atual">Excluir aba</button>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-kicker">BUSCA NO BAÚ & GERADOR DE REGEX POE 2 (MÁX. 50 CARACTERES)</div>
          <div class="import-row" style="flex-wrap:wrap">
            <input id="input-stash-filtro" class="text-input" type="text" value="${esc(state.stashFiltro)}" placeholder="Filtrar por nome, base ou mod (ex.: movement speed, fire resistance, spirit)..." />
            <select id="select-stash-rar" class="text-input" style="max-width:130px">
              <option value="todas" ${rarFiltro === 'todas' ? 'selected' : ''}>Todas rar.</option>
              <option value="unique" ${rarFiltro === 'unique' ? 'selected' : ''}>Único</option>
              <option value="rare" ${rarFiltro === 'rare' ? 'selected' : ''}>Raro</option>
              <option value="magic" ${rarFiltro === 'magic' ? 'selected' : ''}>Mágico</option>
              <option value="normal" ${rarFiltro === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="currency" ${rarFiltro === 'currency' ? 'selected' : ''}>Moeda</option>
            </select>
            <input id="input-stash-ilvl" class="text-input" style="max-width:95px" type="number" min="0" max="100" value="${esc(state.stashMinIlvl)}" placeholder="iLvl mín" />
            <button id="btn-gerar-regex" class="btn-outline">Gerar Regex</button>
          </div>
          ${state.stashRegexRes && state.stashRegexRes.regex ? `
            <div class="regex-bar">
              <code>${esc(state.stashRegexRes.regex)}</code>
              <span class="regex-len ${state.stashRegexRes.excedeLimitePoe2 ? 'warn' : ''}">${state.stashRegexRes.comprimento}/50 chars</span>
              <button id="btn-copiar-regex" class="btn-gold-solid" style="padding:5px 10px;font-size:11px">Copiar Regex</button>
            </div>
          ` : ''}
        </div>

        <div class="card">
          <div class="card-kicker">ITENS EM "${esc(abaAtual.nome)}" (${itensFiltrados.length})</div>
          ${itensFiltrados.length ? `
            <div class="stash-grid">
              <div class="slot-table">
                ${itensFiltrados.map((it) => `
                  <button class="slot-row slot-btn ${itemBauFocado && itemBauFocado.id === it.id ? 'active' : ''}" data-stash-item="${esc(it.id)}">
                    <span class="slot-name">${esc(it.slot || 'Item')}</span>
                    <span class="slot-item rar-txt-${esc(it.raridade || 'normal')}">${esc(it.name)}${it.typeLine ? ` <span class="slot-type">${esc(it.typeLine)}</span>` : ''}</span>
                    <span class="slot-mods">${it.ilvl ? `iLvl ${it.ilvl}` : `${(it.explicitMods || []).length} mod`}</span>
                  </button>
                `).join('')}
              </div>
              <div>
                ${itemBauFocado ? `
                  <div class="item-tooltip rar-${esc(itemBauFocado.raridade || 'normal')}">
                    <div class="tt-head">
                      <div>
                        <div class="tt-name">${esc(itemBauFocado.name)}</div>
                        ${itemBauFocado.typeLine ? `<div class="tt-type">${esc(itemBauFocado.typeLine)}</div>` : ''}
                      </div>
                      <button id="btn-del-stash-item" class="btn-outline" data-aba-id="${esc(abaAtual.id)}" data-item-id="${esc(itemBauFocado.id)}" style="padding:3px 8px;font-size:11px">Remover</button>
                    </div>
                    ${itemBauFocado.avaliacao && itemBauFocado.avaliacao.destaque ? `
                      <div class="tt-val ${itemBauFocado.avaliacao.nivel === 'ouro' ? 'ouro' : ''}">
                        <div class="tt-val-title">${itemBauFocado.avaliacao.nivel === 'ouro' ? '★ Base / Item Ouro (PoE 2)' : '★ Destaque de Valor (PoE 2)'}</div>
                        ${(itemBauFocado.avaliacao.motivos || []).map((m) => `<div>${esc(m)}</div>`).join('')}
                      </div>
                    ` : ''}
                    ${itemBauFocado.propriedades && itemBauFocado.propriedades.length ? `<div class="tt-sec">${itemBauFocado.propriedades.map((p) => `<div><span>${esc(p.name)}:</span> <b>${esc(p.val)}</b></div>`).join('')}</div>` : ''}
                    ${itemBauFocado.implicitMods && itemBauFocado.implicitMods.length ? `<div class="tt-sec tt-imp">${itemBauFocado.implicitMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                    ${itemBauFocado.runeMods && itemBauFocado.runeMods.length ? `<div class="tt-sec tt-enc">${itemBauFocado.runeMods.map((m) => `<div>${esc(m)} (runa)</div>`).join('')}</div>` : ''}
                    ${itemBauFocado.explicitMods && itemBauFocado.explicitMods.length ? `<div class="tt-sec tt-exp">${itemBauFocado.explicitMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                    ${itemBauFocado.corrupted ? `<div class="tt-corrupt">Corrompido</div>` : ''}
                  </div>
                ` : ''}
              </div>
            </div>
          ` : `<p class="page-sub">Nenhum item nesta aba${qStash ? ' para esse filtro' : ''}. Ative <b>Capturar Ctrl+C no Baú</b> e aperte <b>Ctrl+C</b> sobre itens no seu baú do PoE 2 para catalogá-los aqui.</p>`}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'habilidades') {
      const det = (ativo && c.detalhes && c.detalhes[ativo.name]) || null;
      const skills = (det && Array.isArray(det.skills)) ? det.skills : [];
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Habilidades</h1>
            <p class="page-sub">${ativo ? `Gemas ativas e de suporte de ${esc(ativo.name)}.` : 'Selecione um personagem ou importe uma build do PoB2.'}</p>
          </div>
          <button id="btn-go-personagem" class="btn-gold-solid">Importar via PoB2 →</button>
        </div>
        ${c.erroDetalhes ? `<div class="err-banner">⚠ ${esc(c.erroDetalhes)}</div>` : ''}
        <div class="card">
          <div class="card-kicker">GRUPOS DE HABILIDADES (${skills.length})</div>
          ${skills.length ? `
            <div class="skill-list">
              ${skills.map((grp) => `
                <div class="skill-group">
                  <div class="skill-head">
                    <b>${esc(grp.origem || 'Skill')}</b>
                    <span class="skill-slot">${esc(grp.slot || '')} · ${(grp.gemas || []).length} gema(s)</span>
                  </div>
                  <div class="gem-row">
                    ${(grp.gemas || []).map((g) => `
                      <div class="gem-pill ${g.support ? 'support' : 'active'}">
                        ${g.icon ? `<img class="gem-ico" src="${esc(g.icon)}" alt="" />` : ''}
                        <span>${esc(g.name)}</span>
                        ${g.level ? `<small>Nv ${g.level}${g.quality ? ` / ${g.quality}%` : ''}</small>` : ''}
                      </div>
                    `).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="page-sub">Importe sua build na aba <b>Personagem</b> (via Path of Building 2 ou link <code>pobb.in</code>) para listar todas as suas habilidades e suportes.</p>`}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'passivas') {
      const det = (ativo && c.detalhes && c.detalhes[ativo.name]) || null;
      const pass = (det && det.passivas) || null;
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Árvore Passiva</h1>
            <p class="page-sub">${ativo ? `Pontos alocados e destaques de ${esc(ativo.name)}.` : 'Selecione um personagem ou importe uma build do PoB2.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-go-personagem" class="btn-outline">Importar PoB2</button>
            <button id="btn-open-tree" class="btn-gold-solid">Abrir Árvore Oficial PoE 2</button>
          </div>
        </div>
        ${c.erroDetalhes ? `<div class="err-banner">⚠ ${esc(c.erroDetalhes)}</div>` : ''}
        <div class="metrics-strip">
          <div class="metric-cell"><div class="metric-lbl">PONTOS ALOCADOS</div><div class="metric-val">${pass ? pass.total : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">ASCENSÃO</div><div class="metric-val">${pass && pass.ascendancy ? esc(pass.ascendancy) : (ativo ? esc(ativo.class || '—') : '—')}</div></div>
          <div class="metric-cell"><div class="metric-lbl">JOIAS</div><div class="metric-val">${pass ? pass.jewels : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">NOTABLES</div><div class="metric-val">${pass && pass.destaques ? pass.destaques.length : '—'}</div></div>
        </div>
        <div class="card">
          <div class="card-kicker">RESUMO DA ÁRVORE</div>
          ${pass ? `
            ${pass.destaques && pass.destaques.length ? `
              <div class="node-tags">
                ${pass.destaques.map((n) => `<span class="node-tag ${n.tipo === 'Keystone' ? 'keystone' : ''}">${esc(n.name)} <small>${esc(n.tipo)}</small></span>`).join('')}
              </div>
            ` : `<p class="page-sub">Foram encontrados <b>${pass.total}</b> nós alocados (IDs salvos em cache).</p>`}
            ${pass.hashes && pass.hashes.length ? `<div class="hash-box">${esc(pass.hashes.slice(0, 60).join(', '))}${pass.hashes.length > 60 ? ` … (+${pass.hashes.length - 60})` : ''}</div>` : ''}
          ` : `<p class="page-sub">Importe sua build na aba <b>Personagem</b> (via Path of Building 2 ou link <code>pobb.in</code>) para visualizar seus pontos alocados e joias.</p>`}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'sessao') {
      const s = state.sessao || {};
      const filtro = state.sessaoFiltro || 'todos';
      const evs = (s.eventos || []).filter((e) => {
        if (filtro === 'areas') return e.tipo === 'area';
        if (filtro === 'trades') return e.tipo === 'trade' || e.tipo === 'whisper';
        if (filtro === 'combate') return e.tipo === 'morte' || e.tipo === 'level_up';
        return true;
      });
      const tempoAtual = s.entradaAreaEm ? Math.max(0, Math.round((Date.now() - s.entradaAreaEm) / 1000)) : (s.tempoAreaAtualSeg || 0);
      const iconeEv = (tipo) => ({ area: '🗺️', trade: '💰', whisper: '💬', level_up: '⬆️', morte: '💀' }[tipo] || '•');

      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Sessão em Tempo Real (Client.txt)</h1>
            <p class="page-sub">${s.caminhoArquivo ? `Monitorando: ${esc(s.caminhoArquivo)}` : 'Selecione o arquivo Client.txt do Path of Exile 2 para acompanhar mapas, trades e eventos ao vivo.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-sessao-arquivo" class="btn-gold-solid">${s.caminhoArquivo ? 'Trocar Client.txt' : 'Selecionar Client.txt…'}</button>
            <button id="btn-sessao-recentes" class="btn-outline">Ler histórico</button>
            <button id="btn-sessao-alertas" class="${s.alertasTrade ? 'pill-btn locked' : 'btn-outline'}">${s.alertasTrade ? '🔔 Alerta Trade ON' : '🔕 Alerta Trade OFF'}</button>
            <button id="btn-sessao-zerar" class="btn-outline">Zerar</button>
          </div>
        </div>

        <div class="metrics-strip">
          <div class="metric-cell">
            <div class="metric-lbl">ÁREA ATUAL (${fmtDur(tempoAtual)})</div>
            <div class="metric-val" style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(s.areaAtual || '—')}">${esc(s.areaAtual || '—')}</div>
          </div>
          <div class="metric-cell"><div class="metric-lbl">MAPAS / HORA</div><div class="metric-val">${s.mapasPorHora || 0} <small style="font-size:11px;color:var(--muted)">(${s.totalMapas || 0} tot)</small></div></div>
          <div class="metric-cell"><div class="metric-lbl">MÉDIA / MAPA</div><div class="metric-val">${s.tempoMedioMapaSeg ? fmtDur(s.tempoMedioMapaSeg) : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">LVL UP / MORTES</div><div class="metric-val"><span style="color:var(--green)">+${s.levelUps || 0}</span> / <span style="color:var(--red)">${s.mortes || 0}</span></div></div>
        </div>

        <div class="card">
          <div class="card-kicker">SUSSURROS DE TRADE RECEBIDOS (${(s.trades || []).length})</div>
          ${(s.trades || []).length ? `
            <div class="trade-list">
              ${s.trades.slice(0, 8).map((tr) => `
                <div class="trade-card">
                  <div class="trade-head">
                    <div>
                      <b style="color:var(--gold)">${esc(tr.remetente)}</b>
                      ${tr.preco ? `<span class="char-badge" style="margin-left:6px">${esc(tr.preco)}</span>` : ''}
                      <span style="font-size:11px;color:var(--muted);margin-left:6px">${new Date(tr.ts).toLocaleTimeString('pt-BR')}</span>
                    </div>
                    <div class="trade-actions">
                      <button class="btn-gold-solid trade-btn" data-copy-txt="${esc(`/invite ${tr.remetente}`)}">/invite</button>
                      <button class="btn-outline trade-btn" data-copy-txt="${esc(`@${tr.remetente} 1 sec, finishing map`)}">1 sec</button>
                      <button class="btn-outline trade-btn" data-copy-txt="${esc(`@${tr.remetente} sold, sorry`)}">Vendido</button>
                      <button class="btn-outline trade-btn" data-copy-txt="${esc(`@${tr.remetente} ty!`)}">ty!</button>
                    </div>
                  </div>
                  <div class="trade-body">${tr.item ? `<b>${esc(tr.item)}</b>` : esc(tr.mensagem)}${tr.aba ? ` · Aba: <b>${esc(tr.aba)}</b>${tr.posicao ? ` (${esc(tr.posicao)})` : ''}` : ''}</div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="page-sub">Nenhum sussurro de trade registrado nesta sessão. Assim que alguém mandar mensagem comprando um item no PoE 2, aparece aqui com botão rápido de <code>/invite</code>.</p>`}
        </div>

        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px">
            <div class="card-kicker" style="margin:0">TIMELINE DE EVENTOS (${evs.length})</div>
            <div style="display:flex;gap:6px">
              ${[['todos', 'Todos'], ['areas', 'Áreas'], ['trades', 'Trades'], ['combate', 'Mortes / Level']].map(([k, lbl]) => `
                <button class="btn-outline ${filtro === k ? 'pill-btn' : ''}" data-sessao-filtro="${k}" style="padding:3px 9px;font-size:11px">${lbl}</button>
              `).join('')}
            </div>
          </div>
          ${evs.length ? `
            <div class="timeline-list">
              ${evs.slice(0, 40).map((e) => `
                <div class="timeline-row">
                  <span class="tl-time">${new Date(e.ts).toLocaleTimeString('pt-BR')}</span>
                  <span class="tl-ico">${iconeEv(e.tipo)}</span>
                  <span class="tl-msg">${esc(e.resumo)}</span>
                </div>
              `).join('')}
            </div>
          ` : `<p class="page-sub">Aguardando eventos do jogo em <code>Client.txt</code>…</p>`}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'capturas') {
      const cap = state.captura || { tags: [], capturas: [], total: 0 };
      const tags = cap.tags && cap.tags.length ? cap.tags : ['Combate', 'Inventário', 'Baú', 'Habilidades', 'Árvore Passiva', 'Mapa / Atlas', 'Trade / Loja', 'Outro'];
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Capturas do Jogo (Base Fase 2)</h1>
            <p class="page-sub">${cap.total || 0} captura(s) salvas com metadados em <code>dataset-fase2.json</code> · Atalho global: <b>F10</b></p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-cap-agora" class="btn-gold-solid">📸 Capturar agora (F10)</button>
            <button id="btn-cap-auto" class="${cap.ativoAuto ? 'pill-btn locked' : 'btn-outline'}">${cap.ativoAuto ? `🟢 Gravando (${cap.intervaloSeg || 15}s)` : '⏱ Ativar contínuo'}</button>
            <button id="btn-cap-pasta" class="btn-outline">Abrir pasta</button>
          </div>
        </div>

        <div class="card">
          <div class="card-kicker">CONFIGURAÇÃO DA CAPTURA & EVENTOS DO JOGO (CLIENT.TXT)</div>
          <div class="import-row" style="flex-wrap:wrap">
            <select id="select-cap-tag" class="text-input" style="max-width:170px">
              ${tags.map((t) => `<option value="${esc(t)}" ${cap.tagAtual === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
            </select>
            <select id="select-cap-int" class="text-input" style="max-width:130px">
              ${[5, 10, 15, 30, 60].map((s) => `<option value="${s}" ${Number(cap.intervaloSeg || 15) === s ? 'selected' : ''}>A cada ${s}s</option>`).join('')}
            </select>
            <input id="input-cap-nota" class="text-input" type="text" placeholder="Nota opcional (ex.: Boss Ato 2, Tela de Craft, Baú de Waystones)..." />
            ${cap.total ? `<button id="btn-cap-limpar" class="btn-outline">Limpar tudo</button>` : ''}
          </div>
          <div style="display:flex;gap:14px;margin-top:8px;font-size:11px;color:var(--muted);flex-wrap:wrap">
            <span>Client.txt PoE 2: <b style="color:${cap.clientTxt ? 'var(--green)' : 'var(--muted)'}">${cap.clientTxt ? 'Detectado automaticamente' : 'Não detectado'}</b></span>
            ${cap.eventoAtual ? `<span>Último evento: <b style="color:var(--gold)">${esc(cap.eventoAtual)}</b></span>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-kicker">GALERIA DE CAPTURAS SALVAS (${(cap.capturas || []).length})</div>
          ${(cap.capturas || []).length ? `
            <div class="cap-grid">
              ${cap.capturas.map((item) => `
                <div class="cap-card">
                  ${item.preview ? `<img class="cap-thumb" src="${item.preview}" alt="${esc(item.tag)}" />` : `<div class="cap-thumb cap-empty">Sem prévia</div>`}
                  <div class="cap-info">
                    <div class="cap-top">
                      <span class="char-badge">${esc(item.tag)}</span>
                      <button class="btn-outline cap-del" data-del-cap="${esc(item.id)}" title="Excluir captura">✕</button>
                    </div>
                    <div class="cap-meta">${new Date(item.criadoEm).toLocaleTimeString('pt-BR')} · ${esc(item.evento || 'manual')}</div>
                    ${item.area ? `<div class="cap-meta">Área: ${esc(item.area)}</div>` : ''}
                    ${item.nota ? `<div class="cap-meta">${esc(item.nota)}</div>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="page-sub">Nenhuma captura ainda. Aperte <b>F10</b> dentro do Path of Exile 2 ou ative <b>Ativar contínuo</b> para registrar telas e eventos automaticamente como base para a Fase 2.</p>`}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'logs') {
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Logs do Backend</h1>
            <p class="page-sub">${state.logs.caminho ? `Arquivo: ${esc(state.logs.caminho)}` : 'Registro em tempo real das requisições e autenticação GGG.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-copy-logs" class="btn-gold-solid">Copiar Logs</button>
            <button id="btn-open-log-dir" class="btn-outline">Abrir Pasta</button>
            <button id="btn-clear-logs" class="btn-outline">Limpar</button>
          </div>
        </div>
        <div class="card">
          <div class="card-kicker">REGISTRO DE EVENTOS (${state.logs.linhas.length})</div>
          <div class="log-box">${state.logs.linhas.length ? esc(state.logs.linhas.join('\n')) : 'Nenhum log registrado ainda.'}</div>
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'config') {
      const pct = Math.round((state.overlay.opacidade || 0.96) * 100);
      const oauth = c.oauth || { clientId: '', conectado: false, redirectUri: 'http://127.0.0.1:48123/oauth/callback' };
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Configurações do Overlay</h1>
            <p class="page-sub">Ajuste opacidade, posição, click-through e API oficial OAuth 2.1 da GGG.</p>
          </div>
        </div>
        <div class="card">
          <div class="card-kicker">APARÊNCIA E CONTROLE</div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span>Opacidade</span>
            <b id="op-val" style="color:var(--gold)">${pct}%</b>
          </div>
          <div class="slider-row">
            <input id="range-opacidade" type="range" min="45" max="100" value="${pct}" />
          </div>
          <div style="display:flex;gap:8px;margin-top:14px">
            <button id="btn-reset-pos" class="btn-outline">Resetar Posição</button>
            <button id="btn-toggle-lock" class="btn-outline">${state.overlay.clickThrough ? 'Destravar Cliques' : 'Travar Cliques (F9)'}</button>
          </div>
        </div>

        <div class="card">
          <div class="card-kicker">API OFICIAL GGG — OAUTH 2.1 PKCE (${oauth.conectado ? 'CONECTADO' : 'OPCIONAL'})</div>
          <p class="page-sub" style="margin-bottom:10px">Se você possuir um <b>client_id</b> aprovado pela Grinding Gear Games, informe abaixo para puxar equipamentos e baús diretamente da <code>api.pathofexile.com</code>.</p>
          <div class="import-row">
            <input id="input-oauth-id" class="text-input" type="text" value="${esc(oauth.clientId || '')}" placeholder="client_id aprovado pela GGG" />
            <button id="btn-save-oauth" class="btn-outline">Salvar ID</button>
            ${oauth.conectado
              ? `<button id="btn-oauth-logout" class="btn-outline">Desconectar OAuth</button>`
              : `<button id="btn-oauth-login" class="btn-gold-solid">Conectar OAuth 2.1</button>`}
          </div>
          <p class="page-sub" style="margin-top:8px">Redirect URI para cadastro na GGG: <code>${esc(oauth.redirectUri || 'http://127.0.0.1:48123/oauth/callback')}</code></p>
        </div>
      `;
      bindEvents();
    }
  }

  function bindEvents() {
    const conectar = async () => {
      const res = await contaBridge.conectar();
      aplicarEstadoConta(res);
      state.tab = 'conta';
      render();
    };

    const btnHero = document.getElementById('btn-login-hero');
    if (btnHero) btnHero.onclick = conectar;
    const btnLogin = document.getElementById('btn-login-ggg');
    if (btnLogin) btnLogin.onclick = conectar;
    const btnGoConta = document.getElementById('btn-go-conta');
    if (btnGoConta) btnGoConta.onclick = () => { state.tab = 'conta'; render(); };
    const btnGoPers = document.getElementById('btn-go-personagem');
    if (btnGoPers) btnGoPers.onclick = () => { state.tab = 'personagem'; render(); };
    const btnGoBaus = document.getElementById('btn-go-baus');
    if (btnGoBaus) btnGoBaus.onclick = () => { state.tab = 'baus'; render(); };
    const btnOpenTree = document.getElementById('btn-open-tree');
    if (btnOpenTree) btnOpenTree.onclick = () => contaBridge.abrirUrl('https://pathofexile2.com/game/passive-skill-tree');
    const btnIrConta = document.getElementById('btn-ir-conta');
    if (btnIrConta) btnIrConta.onclick = () => { state.tab = 'conta'; render(); };

    // Eventos da aba Baús (Stash)
    document.querySelectorAll('[data-stash-tab]').forEach((el) => {
      el.onclick = async () => {
        state.stashItemFocado = null;
        const res = await contaBridge.stashSelecionarAba(el.dataset.stashTab);
        aplicarEstadoConta(res);
        render();
      };
    });

    const btnCriarAba = document.getElementById('btn-criar-aba');
    if (btnCriarAba) {
      btnCriarAba.onclick = async () => {
        const inp = document.getElementById('input-nova-aba');
        const nome = inp ? inp.value.trim() : '';
        if (!nome) return;
        const res = await contaBridge.stashCriarAba(nome, '#64a6e8');
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnRemoverAba = document.getElementById('btn-remover-aba');
    if (btnRemoverAba) {
      btnRemoverAba.onclick = async () => {
        const abaId = state.conta.stash && state.conta.stash.abaAtiva;
        if (!abaId) return;
        const res = await contaBridge.stashRemoverAba(abaId);
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnStashClipToggle = document.getElementById('btn-stash-clip-toggle');
    if (btnStashClipToggle) {
      btnStashClipToggle.onclick = async () => {
        const ativoBau = state.conta.monitorClipboard && state.conta.destinoClipboard === 'bau';
        if (ativoBau) {
          const res = await contaBridge.monitorarClipboard(false);
          aplicarEstadoConta(res);
        } else {
          await contaBridge.definirDestinoClipboard('bau');
          const res = await contaBridge.monitorarClipboard(true);
          aplicarEstadoConta(res);
        }
        render();
      };
    }

    const btnStashClipOnce = document.getElementById('btn-stash-clip-once');
    if (btnStashClipOnce) {
      btnStashClipOnce.onclick = async () => {
        const res = await contaBridge.lerClipboardAgora('bau');
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnStashOAuth = document.getElementById('btn-stash-oauth');
    if (btnStashOAuth) {
      btnStashOAuth.onclick = async () => {
        const res = await contaBridge.stashSincronizarOAuth();
        aplicarEstadoConta(res);
        render();
      };
    }

    const inpStashFiltro = document.getElementById('input-stash-filtro');
    if (inpStashFiltro) {
      inpStashFiltro.oninput = (e) => {
        state.stashFiltro = e.target.value;
        render();
        const novo = document.getElementById('input-stash-filtro');
        if (novo) { novo.focus(); novo.setSelectionRange(novo.value.length, novo.value.length); }
      };
    }

    const selStashRar = document.getElementById('select-stash-rar');
    if (selStashRar) {
      selStashRar.onchange = (e) => {
        state.stashRaridade = e.target.value;
        render();
      };
    }

    const inpStashIlvl = document.getElementById('input-stash-ilvl');
    if (inpStashIlvl) {
      inpStashIlvl.oninput = (e) => {
        state.stashMinIlvl = e.target.value;
        render();
      };
    }

    const btnGerarRegex = document.getElementById('btn-gerar-regex');
    if (btnGerarRegex) {
      btnGerarRegex.onclick = async () => {
        state.stashRegexRes = await contaBridge.stashGerarRegex({
          texto: state.stashFiltro,
          raridade: state.stashRaridade,
          minIlvl: parseInt(state.stashMinIlvl || '0', 10) || 0,
        });
        render();
      };
    }

    const btnCopiarRegex = document.getElementById('btn-copiar-regex');
    if (btnCopiarRegex) {
      btnCopiarRegex.onclick = () => {
        if (state.stashRegexRes && state.stashRegexRes.regex) {
          navigator.clipboard?.writeText(state.stashRegexRes.regex).catch(() => {});
          btnCopiarRegex.textContent = 'Copiado!';
          setTimeout(() => { btnCopiarRegex.textContent = 'Copiar Regex'; }, 1400);
        }
      };
    }

    document.querySelectorAll('[data-stash-item]').forEach((el) => {
      el.onclick = () => {
        state.stashItemFocado = el.dataset.stashItem;
        render();
      };
    });

    const btnDelStashItem = document.getElementById('btn-del-stash-item');
    if (btnDelStashItem) {
      btnDelStashItem.onclick = async () => {
        const res = await contaBridge.stashRemoverItem(btnDelStashItem.dataset.abaId, btnDelStashItem.dataset.itemId);
        state.stashItemFocado = null;
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnRefresh = document.getElementById('btn-refresh-chars');
    if (btnRefresh) btnRefresh.onclick = async () => {
      btnRefresh.disabled = true;
      btnRefresh.textContent = 'Buscando…';
      const res = await contaBridge.listarPersonagens();
      aplicarEstadoConta(res);
      render();
    };

    const btnLogout = document.getElementById('btn-logout-ggg');
    if (btnLogout) btnLogout.onclick = async () => {
      const res = await contaBridge.desconectar();
      aplicarEstadoConta(res);
      render();
    };

    document.querySelectorAll('[data-pick-char]').forEach((el) => {
      el.onclick = async () => {
        state.itemFocado = null;
        const res = await contaBridge.selecionarPersonagem(el.dataset.pickChar);
        aplicarEstadoConta(res);
        render();
      };
    });

    const btnImportPob2 = document.getElementById('btn-import-pob2');
    if (btnImportPob2) {
      btnImportPob2.onclick = async () => {
        const inp = document.getElementById('input-pob2');
        const val = inp ? inp.value.trim() : '';
        if (!val) return;
        btnImportPob2.disabled = true;
        btnImportPob2.textContent = 'Importando…';
        const res = await contaBridge.importarPob2(val);
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnImportLocal = document.getElementById('btn-import-pob2-local');
    if (btnImportLocal) {
      btnImportLocal.onclick = async () => {
        const sel = document.getElementById('select-pob2-local');
        if (!sel || !sel.value) return;
        const res = await contaBridge.importarPob2(sel.value);
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnScanPob2 = document.getElementById('btn-scan-pob2');
    if (btnScanPob2) {
      btnScanPob2.onclick = async () => {
        const res = await contaBridge.listarBuildsLocais();
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnToggleClip = document.getElementById('btn-toggle-clip');
    if (btnToggleClip) {
      btnToggleClip.onclick = async () => {
        const res = await contaBridge.monitorarClipboard(!state.conta.monitorClipboard);
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnReadClip = document.getElementById('btn-read-clip');
    if (btnReadClip) {
      btnReadClip.onclick = async () => {
        const res = await contaBridge.lerClipboardAgora();
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnSaveOAuth = document.getElementById('btn-save-oauth');
    if (btnSaveOAuth) {
      btnSaveOAuth.onclick = async () => {
        const inp = document.getElementById('input-oauth-id');
        const res = await contaBridge.salvarOAuthClientId(inp ? inp.value : '');
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnOAuthLogin = document.getElementById('btn-oauth-login');
    if (btnOAuthLogin) {
      btnOAuthLogin.onclick = async () => {
        const inp = document.getElementById('input-oauth-id');
        if (inp && inp.value.trim()) await contaBridge.salvarOAuthClientId(inp.value.trim());
        const res = await contaBridge.conectarOAuth();
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnOAuthLogout = document.getElementById('btn-oauth-logout');
    if (btnOAuthLogout) {
      btnOAuthLogout.onclick = async () => {
        const res = await contaBridge.desconectarOAuth();
        aplicarEstadoConta(res);
        render();
      };
    }

    document.querySelectorAll('[data-item-key]').forEach((el) => {
      el.onclick = () => {
        state.itemFocado = el.dataset.itemKey;
        render();
      };
    });

    const range = document.getElementById('range-opacidade');
    if (range) {
      range.oninput = async (e) => {
        const val = Number(e.target.value) / 100;
        document.getElementById('op-val').textContent = `${e.target.value}%`;
        const ov = await overlayBridge.definirOpacidade(val);
        aplicarEstadoOverlay(ov);
      };
    }
    const btnReset = document.getElementById('btn-reset-pos');
    if (btnReset) btnReset.onclick = () => overlayBridge.resetarPosicao();
    const btnLock = document.getElementById('btn-toggle-lock');
    if (btnLock) btnLock.onclick = async () => {
      const ov = await overlayBridge.alternarClique(!state.overlay.clickThrough);
      aplicarEstadoOverlay(ov);
      render();
    };
    const btnCopyLogs = document.getElementById('btn-copy-logs');
    if (btnCopyLogs) btnCopyLogs.onclick = () => {
      navigator.clipboard?.writeText(state.logs.linhas.join('\n')).catch(() => {});
      btnCopyLogs.textContent = 'Copiado!';
      setTimeout(() => { btnCopyLogs.textContent = 'Copiar Logs'; }, 1500);
    };
    const btnOpenLogDir = document.getElementById('btn-open-log-dir');
    if (btnOpenLogDir) btnOpenLogDir.onclick = () => logsBridge.abrirPasta();
    const btnClearLogs = document.getElementById('btn-clear-logs');
    if (btnClearLogs) btnClearLogs.onclick = async () => {
      const r = await logsBridge.limpar();
      state.logs = { ...state.logs, ...(r || { linhas: [] }) };
      render();
    };

    // Eventos da aba Capturas (Fase 2)
    const btnCapAgora = document.getElementById('btn-cap-agora');
    if (btnCapAgora) btnCapAgora.onclick = async () => {
      const tag = document.getElementById('select-cap-tag')?.value || state.captura.tagAtual;
      const nota = document.getElementById('input-cap-nota')?.value || '';
      btnCapAgora.disabled = true;
      btnCapAgora.textContent = 'Capturando…';
      const res = await capturaBridge.capturar({ tag, nota, evento: 'manual' });
      if (res) state.captura = { ...state.captura, ...res };
      render();
    };

    const btnCapAuto = document.getElementById('btn-cap-auto');
    if (btnCapAuto) btnCapAuto.onclick = async () => {
      const intervalo = Number(document.getElementById('select-cap-int')?.value || state.captura.intervaloSeg || 15);
      const res = await capturaBridge.alternarAuto(!state.captura.ativoAuto, intervalo);
      if (res) state.captura = { ...state.captura, ...res };
      render();
    };

    const selCapTag = document.getElementById('select-cap-tag');
    if (selCapTag) selCapTag.onchange = async (e) => {
      const res = await capturaBridge.definirTag(e.target.value);
      if (res) state.captura = { ...state.captura, ...res };
    };

    const selCapInt = document.getElementById('select-cap-int');
    if (selCapInt) selCapInt.onchange = async (e) => {
      const seg = Number(e.target.value) || 15;
      state.captura.intervaloSeg = seg;
      if (state.captura.ativoAuto) {
        const res = await capturaBridge.alternarAuto(true, seg);
        if (res) state.captura = { ...state.captura, ...res };
        render();
      }
    };

    const btnCapPasta = document.getElementById('btn-cap-pasta');
    if (btnCapPasta) btnCapPasta.onclick = () => capturaBridge.abrirPasta();

    const btnCapLimpar = document.getElementById('btn-cap-limpar');
    if (btnCapLimpar) btnCapLimpar.onclick = async () => {
      const res = await capturaBridge.limpar();
      if (res) state.captura = { ...state.captura, ...res };
      render();
    };

    document.querySelectorAll('[data-del-cap]').forEach((el) => {
      el.onclick = async () => {
        const res = await capturaBridge.remover(el.dataset.delCap);
        if (res) state.captura = { ...state.captura, ...res };
        render();
      };
    });

    // Eventos da aba Sessão (Live Client.txt)
    const btnSessArq = document.getElementById('btn-sessao-arquivo');
    if (btnSessArq) btnSessArq.onclick = async () => {
      const res = await sessaoBridge.selecionarArquivo();
      if (res) state.sessao = { ...state.sessao, ...res };
      atualizarBadgeTrade();
      render();
    };

    const btnSessRec = document.getElementById('btn-sessao-recentes');
    if (btnSessRec) btnSessRec.onclick = async () => {
      const res = await sessaoBridge.lerRecentes();
      if (res) state.sessao = { ...state.sessao, ...res };
      atualizarBadgeTrade();
      render();
    };

    const btnSessAlert = document.getElementById('btn-sessao-alertas');
    if (btnSessAlert) btnSessAlert.onclick = async () => {
      const res = await sessaoBridge.alternarAlertasTrade(!state.sessao.alertasTrade);
      if (res) state.sessao = { ...state.sessao, ...res };
      render();
    };

    const btnSessZerar = document.getElementById('btn-sessao-zerar');
    if (btnSessZerar) btnSessZerar.onclick = async () => {
      const res = await sessaoBridge.zerar();
      if (res) state.sessao = { ...state.sessao, ...res };
      atualizarBadgeTrade();
      render();
    };

    document.querySelectorAll('[data-sessao-filtro]').forEach((el) => {
      el.onclick = () => {
        state.sessaoFiltro = el.dataset.sessaoFiltro;
        render();
      };
    });

    document.querySelectorAll('[data-copy-txt]').forEach((el) => {
      el.onclick = async () => {
        await sessaoBridge.copiar(el.dataset.copyTxt);
        const orig = el.textContent;
        el.textContent = 'Copiado!';
        setTimeout(() => { el.textContent = orig; }, 1100);
      };
    });
  }

  function atualizarBadgeTrade() {
    const b = document.getElementById('badge-trade');
    if (!b) return;
    const n = Number(state.sessao && state.sessao.tradesNaoLidos) || 0;
    b.style.display = n > 0 ? 'inline-flex' : 'none';
    b.textContent = String(n > 9 ? '9+' : n);
  }

  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      if (state.tab === 'sessao' && state.sessao && state.sessao.tradesNaoLidos > 0) {
        sessaoBridge.marcarLidos().then((res) => {
          if (res) state.sessao = { ...state.sessao, ...res };
          atualizarBadgeTrade();
        });
      }
      render();
    };
  });

  document.getElementById('btn-collapse').onclick = () => {
    state.collapsed = !state.collapsed;
    document.getElementById('sidebar').classList.toggle('collapsed', state.collapsed);
  };

  document.getElementById('btn-click-mode').onclick = async () => {
    const ov = await overlayBridge.alternarClique(!state.overlay.clickThrough);
    aplicarEstadoOverlay(ov);
    if (state.tab === 'config') render();
  };

  document.getElementById('btn-hide').onclick = () => overlayBridge.ocultar();

  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.oninput = (e) => {
      state.filtro = e.target.value;
      if (state.tab !== 'conta' && state.filtro.trim()) state.tab = 'conta';
      render();
    };
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      searchInput?.focus();
    }
  });

  overlayBridge.aoEstado((ov) => {
    aplicarEstadoOverlay(ov);
    if (state.tab === 'config') render();
  });

  contaBridge.aoAtualizar((c) => {
    aplicarEstadoConta(c);
    render();
  });

  logsBridge.aoLog((linha) => {
    state.logs.linhas.push(linha);
    if (state.logs.linhas.length > 300) state.logs.linhas.shift();
    if (state.tab === 'logs') render();
  });

  capturaBridge.aoAtualizar((cap) => {
    if (cap) state.captura = { ...state.captura, ...cap };
    if (state.tab === 'capturas') render();
  });

  sessaoBridge.aoAtualizar((s) => {
    if (s) state.sessao = { ...state.sessao, ...s };
    atualizarBadgeTrade();
    if (state.tab === 'sessao') render();
  });

  Promise.all([overlayBridge.obterEstado(), contaBridge.obter(), logsBridge.obter(), capturaBridge.obter(), sessaoBridge.obter()]).then(([ov, c, lg, cap, ses]) => {
    aplicarEstadoOverlay(ov);
    aplicarEstadoConta(c);
    if (lg) state.logs = lg;
    if (cap) state.captura = { ...state.captura, ...cap };
    if (ses) state.sessao = { ...state.sessao, ...ses };
    atualizarBadgeTrade();
    render();
  });

  // Sem dados de exemplo: fora do Electron, informa que a conexão real ocorre no app Windows (.exe)
  function criarFallbackConta() {
    const vazio = {
      conectado: false,
      carregando: false,
      carregandoDetalhes: false,
      erro: null,
      erroDetalhes: null,
      chars: [],
      selecionado: null,
      detalhes: {},
      buildsLocais: [],
      monitorClipboard: false,
      destinoClipboard: 'personagem',
      oauth: { clientId: '', conectado: false },
      stash: { abaAtiva: 'geral', abas: [{ id: 'geral', nome: 'Geral', cor: '#e8c882', itens: [] }], totalItens: 0 },
    };
    return {
      obter: () => Promise.resolve({ ...vazio }),
      conectar: () => Promise.resolve({
        ...vazio,
        erro: 'A conexão oficial com o pathofexile.com (POESESSID) exige o aplicativo Windows (.exe portátil). No navegador comum não é possível capturar a sessão da GGG.',
      }),
      desconectar: () => Promise.resolve({ ...vazio }),
      listarPersonagens: () => Promise.resolve({ ...vazio }),
      selecionarPersonagem: () => Promise.resolve({ ...vazio }),
      obterDetalhes: () => Promise.resolve({ ...vazio }),
      abrirUrl: () => {},
      listarBuildsLocais: () => Promise.resolve({ ...vazio }),
      importarPob2: () => Promise.resolve({ ...vazio }),
      lerClipboardAgora: () => Promise.resolve({ ...vazio }),
      monitorarClipboard: () => Promise.resolve({ ...vazio }),
      definirDestinoClipboard: () => Promise.resolve({ ...vazio }),
      removerItemEquipado: () => Promise.resolve({ ...vazio }),
      stashObter: () => Promise.resolve({ ...vazio.stash }),
      stashSelecionarAba: () => Promise.resolve({ ...vazio }),
      stashCriarAba: () => Promise.resolve({ ...vazio }),
      stashRemoverAba: () => Promise.resolve({ ...vazio }),
      stashRemoverItem: () => Promise.resolve({ ...vazio }),
      stashGerarRegex: ({ texto = '' } = {}) => Promise.resolve({ regex: String(texto || '').trim(), comprimento: String(texto || '').trim().length, excedeLimitePoe2: false }),
      stashSincronizarOAuth: () => Promise.resolve({ ...vazio }),
      salvarOAuthClientId: () => Promise.resolve({ ...vazio }),
      conectarOAuth: () => Promise.resolve({ ...vazio }),
      desconectarOAuth: () => Promise.resolve({ ...vazio }),
      aoAtualizar: () => {},
    };
  }
})();
