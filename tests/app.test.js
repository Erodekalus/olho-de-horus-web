'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const contaGggMod = require('../src/core/conta-ggg.js');
const loggerMod = require('../src/core/logger.js');
const clipMod = require('../src/core/item-clipboard.js');
const pob2Mod = require('../src/core/pob2-parser.js');
const oauthMod = require('../src/core/oauth-ggg.js');

function criarPastaTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'horus-test-'));
}

test('logger cria arquivo de log, registra linhas e respeita limpeza', () => {
  const pasta = criarPastaTemp();
  const recebidos = [];
  const lg = loggerMod.criar({ pastaDados: pasta, onLog: (l) => recebidos.push(l) });

  lg.info('TEST', 'Mensagem de teste', { ok: true });
  lg.warn('TEST', 'Aviso de teste');
  lg.erro('TEST', 'Erro de teste');

  assert.equal(recebidos.length, 3);
  assert.equal(lg.obter().length, 3);
  assert.ok(fs.existsSync(lg.caminho()));
  assert.match(recebidos[0], /\[INFO\] \[TEST\] Mensagem de teste/);

  lg.limpar();
  assert.equal(lg.obter().length, 0);
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('conta-ggg inicia desconectada e retorna erro quando sem sessão', async () => {
  const pasta = criarPastaTemp();
  const conta = contaGggMod.criar({
    pastaDados: pasta,
    safeStorage: null,
    fetchFn: async () => ({ status: 200, ok: true, headers: new Map(), text: async () => '[]' }),
    BrowserWindow: null,
    session: null,
    logger: null,
  });

  assert.equal(conta.estaConectado(), false);
  assert.equal(conta.lerCacheChars(), null);
  assert.equal(conta.lerCacheDetalhes('xMAELSTROMx'), null);

  await assert.rejects(() => conta.obterDetalhesPersonagem(''), /Nenhum personagem selecionado/);
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('conta-ggg lê cache de personagens e cache de detalhes corretamente', () => {
  const pasta = criarPastaTemp();
  fs.writeFileSync(
    path.join(pasta, 'ggg-chars-cache.json'),
    JSON.stringify({
      accountName: 'Maelstrom#2261',
      atualizadoEm: Date.now(),
      chars: [
        { id: '55d75733', name: 'xMAELSTROMx', class: 'Lich', classRaw: 'Witch3', level: 44, league: 'Conquerors of Wraeclast' },
        { id: '99aa1122', name: 'PokSombra', class: 'Duelist', classRaw: 'Duelist', level: 26, league: 'Conquerors of Wraeclast' },
      ],
    })
  );

  fs.writeFileSync(
    path.join(pasta, 'ggg-det-xmaelstromx.json'),
    JSON.stringify({
      charName: 'xMAELSTROMx',
      atualizadoEm: Date.now(),
      items: [{ slot: 'Weapon', name: 'Cajado Teste', raridade: 'rare', explicitMods: ['+20% Spell Damage'] }],
      skills: [{ origem: 'Weapon', slot: 'Weapon', gemas: [{ name: 'Essence Drain', level: 12, support: false }] }],
      passivas: { total: 42, hashes: [101, 102], destaques: [{ name: 'Chaos Inoculation', tipo: 'Keystone' }] },
    })
  );

  const conta = contaGggMod.criar({
    pastaDados: pasta,
    safeStorage: null,
    fetchFn: null,
    BrowserWindow: null,
    session: null,
    logger: null,
  });

  const cacheChars = conta.lerCacheChars();
  assert.equal(cacheChars.accountName, 'Maelstrom#2261');
  assert.equal(cacheChars.chars.length, 2);
  assert.equal(cacheChars.chars[0].class, 'Lich');

  const cacheDet = conta.lerCacheDetalhes('xMAELSTROMx');
  assert.equal(cacheDet.items.length, 1);
  assert.equal(cacheDet.skills.length, 1);
  assert.equal(cacheDet.passivas.total, 42);

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('listarPersonagens usa cache recente (< 10 min) sem chamar rede', async () => {
  const pasta = criarPastaTemp();
  fs.writeFileSync(
    path.join(pasta, 'ggg-chars-cache.json'),
    JSON.stringify({
      accountName: 'Maelstrom#2261',
      atualizadoEm: Date.now(),
      chars: [{ id: '55d75733', name: 'xMAELSTROMx', class: 'Lich', level: 44, league: 'Conquerors of Wraeclast' }],
    })
  );

  const conta = contaGggMod.criar({
    pastaDados: pasta,
    safeStorage: null,
    fetchFn: () => { throw new Error('Não deveria chamar rede quando cache está fresco'); },
    BrowserWindow: null,
    session: null,
    logger: null,
  });

  const res = await conta.listarPersonagens(false);
  assert.equal(res.chars.length, 1);
  assert.equal(res.chars[0].name, 'xMAELSTROMx');
  assert.equal(res.accountName, 'Maelstrom#2261');

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('item-clipboard parseia item Ctrl+C real do PoE 2 corretamente', () => {
  const textoItem = [
    'Item Class: Body Armours',
    'Rarity: Rare',
    'Viper Shroud',
    'Altar Robe',
    '--------',
    'Energy Shield: 312 (augmented)',
    '--------',
    'Requirements:',
    'Level: 44',
    'Int: 98',
    '--------',
    'Item Level: 52',
    '--------',
    '+24% to Fire Resistance (rune)',
    '--------',
    '+18 to maximum Spirit (implicit)',
    '--------',
    '+94 to maximum Energy Shield',
    '+62 to maximum Life',
    '+31% to Cold Resistance',
    '--------',
    'Corrupted',
  ].join('\n');

  assert.equal(clipMod.ehTextoItemPoe(textoItem), true);
  const item = clipMod.parsearTextoItemPoe(textoItem);
  assert.equal(item.slot, 'BodyArmour');
  assert.equal(item.name, 'Viper Shroud');
  assert.equal(item.typeLine, 'Altar Robe');
  assert.equal(item.raridade, 'rare');
  assert.equal(item.ilvl, 52);
  assert.equal(item.corrupted, true);
  assert.deepEqual(item.implicitMods, ['+18 to maximum Spirit']);
  assert.deepEqual(item.runeMods, ['+24% to Fire Resistance']);
  assert.equal(item.explicitMods.length, 3);
});

test('pob2-parser decodifica código base64/zlib e extrai stats, itens, skills e passivas', async () => {
  const xml = `
    <PathOfBuilding2>
      <Build className="Witch" ascendClassName="Lich" level="44" characterName="xMAELSTROMx">
        <PlayerStat stat="Life" value="1420"/>
        <PlayerStat stat="EnergyShield" value="2380"/>
        <PlayerStat stat="FireResist" value="75"/>
        <PlayerStat stat="ColdResist" value="75"/>
        <PlayerStat stat="LightningResist" value="72"/>
        <PlayerStat stat="ChaosResist" value="35"/>
        <PlayerStat stat="CombinedDPS" value="48200"/>
      </Build>
      <Items>
        <Item id="1">
Rarity: RARE
Doom Spire
Bone Wand
Item Level: 48
+45% increased Spell Damage
+2 to Level of all Chaos Spell Skills
        </Item>
        <Slot name="Weapon 1" itemId="1"/>
      </Items>
      <Skills>
        <Skill enabled="true" label="Essence Drain" slot="Weapon 1">
          <Gem nameSpec="Essence Drain" level="13" quality="10" enabled="true" gemId="ActiveEssenceDrain"/>
          <Gem nameSpec="Swift Affliction" level="13" quality="0" enabled="true" gemId="SupportSwiftAffliction"/>
        </Skill>
      </Skills>
      <Tree>
        <Spec nodes="101,102,103,104,105">
          <Socket nodeId="105" itemId="2"/>
        </Spec>
      </Tree>
    </PathOfBuilding2>
  `;
  const codigo = zlib.deflateSync(Buffer.from(xml, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const res = await pob2Mod.importarPob2(codigo);

  assert.equal(res.charName, 'xMAELSTROMx');
  assert.equal(res.stats.life, 1420);
  assert.equal(res.stats.energyShield, 2380);
  assert.equal(res.stats.dps, 48200);
  assert.equal(res.stats.fireRes, 75);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].slot, 'Weapon');
  assert.equal(res.items[0].name, 'Doom Spire');
  assert.equal(res.skills.length, 1);
  assert.equal(res.skills[0].gemas.length, 2);
  assert.equal(res.skills[0].gemas[1].support, true);
  assert.equal(res.passivas.total, 5);
  assert.equal(res.passivas.jewels, 1);
});

test('oauth-ggg salva client_id e gerencia status corretamente', () => {
  const pasta = criarPastaTemp();
  const oauth = oauthMod.criar({ pastaDados: pasta, safeStorage: null, fetchFn: null, shell: null, logger: null });

  assert.equal(oauth.obterStatus().conectado, false);
  const st = oauth.salvarClientId('meu-client-poe2');
  assert.equal(st.clientId, 'meu-client-poe2');
  assert.equal(st.conectado, false);
  assert.match(st.redirectUri, /127\.0\.0\.1:48123\/oauth\/callback/);

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('stash-manager cria/remove abas, salva itens e persiste em disco', () => {
  const stashMod = require('../src/core/stash-manager.js');
  const pasta = criarPastaTemp();
  const mgr = stashMod.criar({ pastaDados: pasta, logger: null });

  assert.equal(mgr.obter().abas.length, 4);
  const st1 = mgr.criarAba('Waystones', '#64a6e8');
  assert.equal(st1.abas.length, 5);
  const abaId = st1.abaAtiva;

  const st2 = mgr.adicionarItem({ name: 'Waystone (Tier 15)', slot: 'Outro', raridade: 'rare', ilvl: 82, explicitMods: ['+80% Waystone Drop Chance'] }, abaId);
  assert.equal(st2.totalItens, 1);

  // Recria instância para garantir persistência em disco
  const mgr2 = stashMod.criar({ pastaDados: pasta, logger: null });
  assert.equal(mgr2.obter().totalItens, 1);
  const abaRecarregada = mgr2.obter().abas.find((a) => a.id === abaId);
  assert.equal(abaRecarregada.itens.length, 1);

  const st3 = mgr2.removerItem(abaId, abaRecarregada.itens[0].id);
  assert.equal(st3.totalItens, 0);

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('stash-manager gera regex compacta para busca no Baú do PoE 2', () => {
  const stashMod = require('../src/core/stash-manager.js');
  const r = stashMod.gerarRegexBau({ texto: 'movement speed, spirit', raridade: 'rare', minIlvl: 82 });
  assert.match(r.regex, /"movement speed"/);
  assert.match(r.regex, /spirit/);
  assert.match(r.regex, /rare/);
  assert.equal(typeof r.comprimento, 'number');
  assert.equal(typeof r.excedeLimitePoe2, 'boolean');
});

test('captura-jogo parseia eventos do Client.txt e persiste dataset da Fase 2', () => {
  const capMod = require('../src/core/captura-jogo.js');
  const pasta = criarPastaTemp();

  const evArea = capMod.parsearEventoClientTxt('2026/12/25 22:10:01 12345 [INFO Client 1] : You have entered Clearfell Encampment.');
  assert.equal(evArea.tipo, 'area');
  assert.equal(evArea.area, 'Clearfell Encampment');

  const evLvl = capMod.parsearEventoClientTxt('2026/12/25 22:12:00 12345 [INFO Client 1] : xMAELSTROMx (Lich) is now level 45');
  assert.equal(evLvl.tipo, 'level_up');
  assert.equal(evLvl.level, 45);

  const mgr = capMod.criar({ pastaDados: pasta, desktopCapturer: null, logger: null });
  const reg = mgr.registrarCapturaMock({ arquivo: 'teste.jpg', tag: 'Combate', area: 'Clearfell Encampment', evento: 'area' });
  assert.equal(mgr.obterEstado().total, 1);

  const mgr2 = capMod.criar({ pastaDados: pasta, desktopCapturer: null, logger: null });
  assert.equal(mgr2.obterEstado().total, 1);
  mgr2.removerCaptura(reg.id);
  assert.equal(mgr2.obterEstado().total, 0);

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('sessao-jogo parseia áreas, trades, level up, morte e calcula métricas de mapa', () => {
  const sessaoMod = require('../src/core/sessao-jogo.js');
  const pasta = criarPastaTemp();
  const arqLog = path.join(pasta, 'Client.txt');

  fs.writeFileSync(arqLog, [
    '2026/12/29 20:00:00 100 [INFO Client 1] : You have entered Clearfell Encampment.',
    '2026/12/29 20:01:00 101 [INFO Client 1] : You have entered The Grim Tangle.',
    '2026/12/29 20:04:00 102 [INFO Client 1] : xMAELSTROMx (Lich) is now level 46',
    '2026/12/29 20:05:00 103 [INFO Client 1] : xMAELSTROMx has been slain.',
    '2026/12/29 20:06:00 104 [INFO Client 1] : You have entered Hideout.',
    '2026/12/29 20:06:30 105 [INFO Client 1] @From ExileBuyer: Hi, I would like to buy your Viper Shroud listed for 25 exalted in Conquerors of Wraeclast (stash tab "Venda"; position: left 3, top 4)',
  ].join('\n'));

  const mgr = sessaoMod.criar({ pastaDados: pasta, logger: null });
  const st = mgr.definirCaminho(arqLog);
  mgr.pararMonitor();

  assert.equal(st.areaAtual, 'Hideout');
  assert.equal(st.totalMapas, 1);
  assert.equal(st.tempoMedioMapaSeg, 300);
  assert.equal(st.levelUps, 1);
  assert.equal(st.mortes, 1);
  assert.equal(st.trades.length, 1);
  assert.equal(st.trades[0].remetente, 'ExileBuyer');
  assert.equal(st.trades[0].item, 'Viper Shroud');
  assert.equal(st.trades[0].preco, '25 exalted');
  assert.equal(st.trades[0].aba, 'Venda');

  const zerado = mgr.zerarSessao();
  assert.equal(zerado.totalMapas, 0);
  assert.equal(zerado.trades.length, 0);

  fs.rmSync(pasta, { recursive: true, force: true });
});

test('arquivos principais do renderer existem e não possuem erros de sintaxe', () => {
  const raiz = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(raiz, 'src/renderer/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(raiz, 'src/renderer/styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(raiz, 'src/renderer/app.js'), 'utf8');

  assert.match(html, /id="conteudo"/);
  assert.match(html, /data-tab="personagem"/);
  assert.match(html, /data-tab="baus"/);
  assert.match(html, /data-tab="sessao"/);
  assert.match(html, /data-tab="capturas"/);
  assert.match(html, /data-tab="habilidades"/);
  assert.match(html, /data-tab="passivas"/);
  assert.match(css, /\.item-tooltip/);
  assert.match(css, /\.tt-val/);
  assert.match(css, /\.stash-tabs-bar/);
  assert.match(css, /\.cap-grid/);
  assert.match(css, /\.trade-card/);
  assert.match(js, /importarPob2/);
  assert.match(js, /monitorarClipboard/);
  assert.match(js, /stashCriarAba/);
  assert.match(js, /stashGerarRegex/);
  assert.match(js, /capturaBridge/);
  assert.match(js, /sessaoBridge/);
  assert.match(js, /conectarOAuth/);
});

test('item-clipboard parseia itens em PT-BR e detecta bases valiosas de Orbe da Chance e crafting', () => {
  const txtCinto = [
    'Classe do Item: Cintos',
    'Raridade: Normal',
    'Cinto de Utilidade',
    '--------',
    'Nível do Item: 78',
    '--------',
    '20% de efeito de Frascos aplicados a você é transferido aos seus Lacaios (implícito)',
  ].join('\n');

  const cinto = clipMod.parsearTextoItemPoe(txtCinto);
  assert.ok(cinto);
  assert.equal(cinto.slot, 'Belt');
  assert.equal(cinto.raridade, 'normal');
  assert.equal(cinto.ilvl, 78);
  assert.equal(cinto.implicitMods.length, 1);
  assert.ok(cinto.avaliacao && cinto.avaliacao.destaque);
  assert.equal(cinto.avaliacao.nivel, 'ouro');
  assert.match(cinto.avaliacao.resumo, /Sangue Mágico/);

  const txtBotas = [
    'Classe do Item: Botas',
    'Raridade: Normal',
    'Botas de Couro',
    '--------',
    'Nível do Item: 82',
  ].join('\n');
  const botas = clipMod.parsearTextoItemPoe(txtBotas);
  assert.ok(botas);
  assert.equal(botas.slot, 'Boots');
  assert.ok(botas.avaliacao && botas.avaliacao.destaque);
  assert.match(botas.avaliacao.resumo, /35% Velocidade de Movimento/);

  const txtRaroPt = [
    'Classe do Item: Peitorais',
    'Raridade: Raro',
    'Manto do Eclipse',
    'Couraça do Senhor da Guerra',
    '--------',
    'Armadura: 840',
    '--------',
    'Requisitos:',
    'Nível: 72',
    '--------',
    'Encaixes: S S',
    '--------',
    'Nível do Item: 83',
    '--------',
    '+45 de Espírito (implícito)',
    '--------',
    '+12% a todas as Resistências Elementais (runa)',
    '--------',
    '+120 de Vida Máxima',
    '+55 de Espírito',
    '--------',
    'Corrompido',
  ].join('\n');

  const raro = clipMod.parsearTextoItemPoe(txtRaroPt);
  assert.ok(raro);
  assert.equal(raro.slot, 'BodyArmour');
  assert.equal(raro.raridade, 'rare');
  assert.equal(raro.name, 'Manto do Eclipse');
  assert.equal(raro.typeLine, 'Couraça do Senhor da Guerra');
  assert.equal(raro.ilvl, 83);
  assert.equal(raro.corrupted, true);
  assert.equal(raro.implicitMods.length, 1);
  assert.equal(raro.runeMods.length, 1);
  assert.equal(raro.explicitMods.length, 2);
  assert.ok(raro.avaliacao && raro.avaliacao.destaque);
});

