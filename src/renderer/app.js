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

  const state = {
    tab: 'inicio',
    collapsed: false,
    filtro: '',
    itemFocado: null,
    overlay: { visivel: true, clickThrough: false, opacidade: 0.96, versao: '0.3.0' },
    conta: { conectado: false, carregando: false, carregandoDetalhes: false, erro: null, erroDetalhes: null, chars: [], selecionado: null, detalhes: {} },
    logs: { linhas: [], caminho: '' },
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
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Início</h1>
            <p class="page-sub">Buscador oficial de conta GGG em overlay para Path of Exile 2.</p>
          </div>
          ${c.conectado
            ? `<button id="btn-go-conta" class="btn-gold-solid">Ver personagens (${c.chars.length}) →</button>`
            : `<button id="btn-login-hero" class="btn-gold-solid">Conectar conta GGG →</button>`}
        </div>

        <div class="home-grid">
          <div class="hero-card">
            <div class="hero-kicker">${c.conectado ? 'CONTA GGG CONECTADA' : 'ETAPA 2 · LOGIN & LISTAGEM'}</div>
            <div class="hero-title">${ativo ? esc(ativo.name) : 'Buscador de Conta GGG'}</div>
            <p class="page-sub">${ativo ? `${esc(ativo.class || 'Classe')} · Nível ${ativo.level || '?'} · Liga ${esc(ativo.league || 'Standard')}` : 'Entre com sua conta oficial do pathofexile.com para listar todos os seus personagens.'}</p>
          </div>

          <div class="col-stack">
            <div class="card">
              <div class="card-kicker">CONTA GGG</div>
              <div style="font-size:15px;font-weight:700;margin-bottom:4px;color:${c.conectado ? 'var(--green)' : 'var(--text)'}">
                ${c.conectado ? `Conectada · ${c.chars.length} personagem(ns)` : 'Desconectada'}
              </div>
              <div style="font-size:12px;color:var(--muted)">
                ${c.conectado && ativo ? `Selecionado: ${esc(ativo.name)}` : 'Nenhuma senha salva — usa sessão oficial GGG.'}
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
            <p class="page-sub">${ativo ? `${esc(ativo.class || 'Classe')} · Nível ${ativo.level || '?'} · Liga ${esc(ativo.league || 'PoE 2')}` : 'Selecione um personagem na aba Minha Conta.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            ${ativo ? `<button id="btn-load-detalhes" class="btn-gold-solid" ${c.carregandoDetalhes ? 'disabled' : ''}>${c.carregandoDetalhes ? 'Carregando…' : (det ? 'Atualizar dados' : 'Carregar equipamentos')}</button>` : ''}
            <button id="btn-ir-conta" class="btn-outline">Trocar…</button>
          </div>
        </div>

        ${c.erroDetalhes ? `<div class="err-banner">⚠ ${esc(c.erroDetalhes)}</div>` : ''}

        <div class="metrics-strip">
          <div class="metric-cell"><div class="metric-lbl">NÍVEL</div><div class="metric-val">${ativo ? esc(ativo.level) : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">ITENS EQUIP.</div><div class="metric-val">${det ? items.length : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">HABILIDADES</div><div class="metric-val">${det ? (det.skills || []).length : '—'}</div></div>
          <div class="metric-cell"><div class="metric-lbl">PASSIVAS</div><div class="metric-val">${passivas ? passivas.total : '—'}</div></div>
        </div>

        <div class="card">
          <div class="card-kicker">ITENS EQUIPADOS ${det ? `· ${items.length} encontrado(s)` : ''}</div>
          ${!ativo ? `<p class="page-sub">Selecione um personagem na aba Minha Conta para visualizar os equipamentos.</p>` : `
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
                    ${focado.propriedades && focado.propriedades.length ? `<div class="tt-sec">${focado.propriedades.map((p) => `<div><span>${esc(p.name)}:</span> <b>${esc(p.val)}</b></div>`).join('')}</div>` : ''}
                    ${focado.implicitMods && focado.implicitMods.length ? `<div class="tt-sec tt-imp">${focado.implicitMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
                    ${focado.enchantMods && focado.enchantMods.length ? `<div class="tt-sec tt-enc">${focado.enchantMods.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}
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
                  ${det && !items.length ? `<p class="page-sub" style="margin-top:10px">Nenhum item retornado ainda. Confira a aba <b>Logs (Back)</b> para ver os endpoints XHR capturados em pathofexile2.com.</p>` : `<p class="page-sub" style="margin-top:10px">Clique em <b>Carregar equipamentos</b> para buscar os itens, habilidades e passivas de <b>${esc(ativo.name)}</b>.</p>`}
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

            ${det && det.diag && det.diag.length && !items.length ? `<div style="margin-top:10px;font-size:11px;color:var(--muted);line-height:1.5">${det.diag.map((d) => `<div>• ${esc(d)}</div>`).join('')}</div>` : ''}
          `}
        </div>
      `;
      bindEvents();
      return;
    }

    if (state.tab === 'baus') {
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Baús (Stash)</h1>
            <p class="page-sub">Abas do baú e itens guardados da conta GGG (Etapa 4).</p>
          </div>
        </div>
        <div class="card"><p class="page-sub">A leitura de baús será ativada na Etapa 4.</p></div>
      `;
      return;
    }

    if (state.tab === 'habilidades') {
      const det = (ativo && c.detalhes && c.detalhes[ativo.name]) || null;
      const skills = (det && Array.isArray(det.skills)) ? det.skills : [];
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Habilidades</h1>
            <p class="page-sub">${ativo ? `Gemas ativas e de suporte de ${esc(ativo.name)}.` : 'Selecione um personagem na aba Minha Conta.'}</p>
          </div>
          ${ativo ? `<button id="btn-load-detalhes" class="btn-gold-solid" ${c.carregandoDetalhes ? 'disabled' : ''}>${c.carregandoDetalhes ? 'Carregando…' : (det ? 'Atualizar dados' : 'Carregar habilidades')}</button>` : ''}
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
                    <span class="skill-slot">${esc(grp.slot || '')}</span>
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
          ` : `<p class="page-sub">${det ? 'Nenhuma habilidade retornada ainda para este personagem. Verifique os endpoints XHR na aba <b>Logs (Back)</b>.' : 'Clique em <b>Carregar habilidades</b> para buscar as gemas do personagem selecionado.'}</p>`}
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
            <p class="page-sub">${ativo ? `Pontos alocados e destaques de ${esc(ativo.name)}.` : 'Selecione um personagem na aba Minha Conta.'}</p>
          </div>
          <div style="display:flex;gap:8px">
            ${ativo ? `<button id="btn-load-detalhes" class="btn-gold-solid" ${c.carregandoDetalhes ? 'disabled' : ''}>${c.carregandoDetalhes ? 'Carregando…' : (det ? 'Atualizar dados' : 'Carregar passivas')}</button>` : ''}
            ${det && det.url ? `<button id="btn-open-poe2" class="btn-outline">Abrir no site</button>` : ''}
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
          ` : `<p class="page-sub">${det ? 'Nenhuma informação de passivas retornada ainda. Verifique os endpoints XHR na aba <b>Logs (Back)</b>.' : 'Clique em <b>Carregar passivas</b> para buscar a árvore do personagem selecionado.'}</p>`}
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
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Configurações do Overlay</h1>
            <p class="page-sub">Ajuste opacidade, posição e modo click-through.</p>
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
    const btnIrConta = document.getElementById('btn-ir-conta');
    if (btnIrConta) btnIrConta.onclick = () => { state.tab = 'conta'; render(); };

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

    const btnLoadDet = document.getElementById('btn-load-detalhes');
    if (btnLoadDet) {
      btnLoadDet.onclick = async () => {
        const ativo = charAtivo();
        if (!ativo) return;
        btnLoadDet.disabled = true;
        btnLoadDet.textContent = 'Carregando…';
        const res = await contaBridge.obterDetalhes(ativo.name, true);
        aplicarEstadoConta(res);
        render();
      };
    }

    const btnOpenPoe2 = document.getElementById('btn-open-poe2');
    if (btnOpenPoe2) {
      btnOpenPoe2.onclick = () => {
        const ativo = charAtivo();
        const det = (ativo && state.conta.detalhes && state.conta.detalhes[ativo.name]) || null;
        if (det && det.url) contaBridge.abrirUrl(det.url);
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
  }

  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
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

  Promise.all([overlayBridge.obterEstado(), contaBridge.obter(), logsBridge.obter()]).then(([ov, c, lg]) => {
    aplicarEstadoOverlay(ov);
    aplicarEstadoConta(c);
    if (lg) state.logs = lg;
    render();
  });

  // Sem dados de exemplo: fora do Electron, informa que a conexão real ocorre no app Windows (.exe)
  function criarFallbackConta() {
    const vazio = { conectado: false, carregando: false, carregandoDetalhes: false, erro: null, erroDetalhes: null, chars: [], selecionado: null, detalhes: {} };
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
      aoAtualizar: () => {},
    };
  }
})();
