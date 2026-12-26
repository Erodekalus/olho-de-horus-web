// Olho de Horus — Fluxo OAuth 2.1 PKCE oficial da GGG (pronto para uso com client_id aprovado)
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const AUTH_URL = 'https://www.pathofexile.com/oauth/authorize';
const TOKEN_URL = 'https://www.pathofexile.com/oauth/token';
const API_BASE = 'https://api.pathofexile.com';
const REDIRECT_PORT = 48123;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/oauth/callback`;
const SCOPES = 'account:profile account:characters account:stashes';

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function criar({ pastaDados, safeStorage, fetchFn, shell, logger }) {
  const arqCfg = path.join(pastaDados, 'ggg-oauth-cfg.json');
  const arqTok = path.join(pastaDados, 'ggg-oauth-token.bin');

  const log = (nivel, msg, extra) => {
    if (logger && typeof logger[nivel] === 'function') logger[nivel]('OAUTH', msg, extra);
  };

  function lerConfig() {
    try { return JSON.parse(fs.readFileSync(arqCfg, 'utf8')); } catch { return { clientId: '' }; }
  }

  function salvarClientId(clientId) {
    const limpo = String(clientId || '').trim();
    fs.mkdirSync(pastaDados, { recursive: true });
    fs.writeFileSync(arqCfg, JSON.stringify({ clientId: limpo }));
    log('info', limpo ? `OAuth client_id salvo (${limpo.slice(0, 6)}…)` : 'OAuth client_id limpo');
    return obterStatus();
  }

  function lerToken() {
    try {
      if (!fs.existsSync(arqTok)) return null;
      const raw = fs.readFileSync(arqTok);
      const txt = safeStorage && safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(raw)
        : raw.toString('utf8');
      return JSON.parse(txt);
    } catch {
      return null;
    }
  }

  function salvarToken(tok) {
    try {
      fs.mkdirSync(pastaDados, { recursive: true });
      if (!tok) {
        if (fs.existsSync(arqTok)) fs.unlinkSync(arqTok);
        return;
      }
      const txt = JSON.stringify(tok);
      const dados = safeStorage && safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(txt)
        : Buffer.from(txt, 'utf8');
      fs.writeFileSync(arqTok, dados);
    } catch (e) {
      log('erro', 'Falha ao salvar token OAuth', e.message);
    }
  }

  function obterStatus() {
    const cfg = lerConfig();
    const tok = lerToken();
    return {
      clientId: cfg.clientId || '',
      conectado: Boolean(tok && tok.access_token),
      expiraEm: tok && tok.expires_at ? tok.expires_at : null,
      redirectUri: REDIRECT_URI,
    };
  }

  function desconectar() {
    salvarToken(null);
    log('info', 'Token OAuth removido');
    return obterStatus();
  }

  async function iniciarLogin() {
    const { clientId } = lerConfig();
    if (!clientId) {
      throw new Error('Informe um client_id aprovado pela GGG antes de conectar via OAuth 2.1.');
    }
    if (!shell || !fetchFn) {
      throw new Error('Ambiente OAuth indisponível.');
    }

    const verifier = base64Url(crypto.randomBytes(32));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64Url(crypto.randomBytes(16));

    const code = await new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        try {
          const u = new URL(req.url, `http://127.0.0.1:${REDIRECT_PORT}`);
          if (u.pathname !== '/oauth/callback') {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          const st = u.searchParams.get('state');
          const cd = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body style="background:#0c0d10;color:#eceef2;font-family:sans-serif;padding:30px"><h2>Olho de Horus</h2><p>Autorização concluída. Você pode fechar esta aba.</p></body></html>');
          server.close();
          if (err) reject(new Error(`OAuth recusado: ${err}`));
          else if (!cd || st !== state) reject(new Error('Resposta OAuth inválida (state/code).'));
          else resolve(cd);
        } catch (e) {
          server.close();
          reject(e);
        }
      });

      const timer = setTimeout(() => {
        try { server.close(); } catch {}
        reject(new Error('Tempo esgotado aguardando retorno OAuth da GGG.'));
      }, 180000);

      server.on('close', () => clearTimeout(timer));
      server.on('error', (e) => reject(new Error(`Falha ao abrir porta local ${REDIRECT_PORT}: ${e.message}`)));
      server.listen(REDIRECT_PORT, '127.0.0.1', () => {
        const params = new URLSearchParams({
          client_id: clientId,
          response_type: 'code',
          scope: SCOPES,
          state,
          redirect_uri: REDIRECT_URI,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        });
        log('info', 'Abrindo autorização OAuth 2.1 oficial da GGG no navegador');
        shell.openExternal(`${AUTH_URL}?${params.toString()}`);
      });
    });

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
      code_verifier: verifier,
    });

    const r = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': `OAuth ${clientId}/0.3.2 (contact: olho-de-horus)`,
      },
      body: body.toString(),
    });
    const json = await r.json();
    if (!r.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || `Erro HTTP ${r.status} no token OAuth.`);
    }
    salvarToken({
      access_token: json.access_token,
      refresh_token: json.refresh_token || null,
      expires_at: Date.now() + (Number(json.expires_in || 3600) * 1000),
    });
    log('info', 'Token OAuth 2.1 oficial obtido com sucesso');
    return obterStatus();
  }

  async function buscarPersonagemPoe2(nomeChar) {
    const { clientId } = lerConfig();
    const tok = lerToken();
    if (!clientId || !tok || !tok.access_token) return null;
    const url = `${API_BASE}/character/poe2/${encodeURIComponent(nomeChar)}`;
    log('info', `Consultando API oficial OAuth: ${url}`);
    const r = await fetchFn(url, {
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        Accept: 'application/json',
        'User-Agent': `OAuth ${clientId}/0.3.2 (contact: olho-de-horus)`,
      },
    });
    if (!r.ok) {
      log('warn', `API oficial OAuth retornou HTTP ${r.status}`);
      return null;
    }
    return r.json();
  }

  async function buscarStashesPoe2(league) {
    const { clientId } = lerConfig();
    const tok = lerToken();
    if (!clientId || !tok || !tok.access_token || !league) return null;
    const url = `${API_BASE}/stash/poe2/${encodeURIComponent(league)}`;
    log('info', `Consultando baús via API oficial OAuth: ${url}`);
    const r = await fetchFn(url, {
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        Accept: 'application/json',
        'User-Agent': `OAuth ${clientId}/1.0.0 (contact: olho-de-horus)`,
      },
    });
    if (!r.ok) {
      log('warn', `API OAuth stashes retornou HTTP ${r.status}`);
      return null;
    }
    return r.json();
  }

  return {
    obterStatus,
    salvarClientId,
    iniciarLogin,
    desconectar,
    buscarPersonagemPoe2,
    buscarStashesPoe2,
  };
}

module.exports = { criar, REDIRECT_URI };
