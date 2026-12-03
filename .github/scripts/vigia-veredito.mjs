#!/usr/bin/env node
// Vigia: o veredito de cada commit, e a espera que ele precisa de retry.
//
// O Vigia marcava o commit como visto logo depois do dispatch, sem olhar o resultado. Um commit
// que reprovava ficava sem check verde para sempre: a volta seguinte pulava ele como "ja visto" e
// nunca mais testava. Aqui dispatch e veredito sao coisas separadas.
//
// Quem diz se um commit passou, reprovou ou ainda esta em andamento sao os proprios runs deste
// espelho: o run-name do tests.yaml poe o commit no titulo, entao cada run diz a que commit ele
// pertence e como ele terminou.
//
// O que fica em pendentes.txt, na branch estado, e o ledger do que ainda nao ficou verde: commit,
// quantas vezes ele ja foi disparado e quando foi a ultima vez. O cooldown e o orcamento de
// tentativas saem dali.
//
// Uso:
//   node vigia-veredito.mjs plano   --runs runs.json --refs refs.txt --vistos vistos.txt
//                                    --pendentes pendentes.txt --plano plano.txt
//                                    --vistos-out vistos.txt --pendentes-out pendentes.txt
//                                    [--agora 2026-12-03T15:30:00Z]
//   node vigia-veredito.mjs confere --plano plano.txt --despachados despachados.txt
//                                    --vistos vistos.txt --pendentes pendentes.txt
//                                    --vistos-out vistos.txt --pendentes-out pendentes.txt
//                                    [--agora 2026-12-03T15:30:00Z]

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const COOLDOWN_HORAS = 6;
const COOLDOWN_MS = COOLDOWN_HORAS * 60 * 60 * 1000;
const TENTATIVAS_MAX = 3;
const COTA_MAIN = 2;
const COTA_PR = 8;
const SEP = '|';
const HEX40 = new RegExp('(^|[^0-9a-f])([0-9a-f]{40})(?![0-9a-f])');
const REF_PR = new RegExp('^refs/pull/([0-9]+)/head$');

function opcoes(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const nome = argv[i].slice(2);
    const valor = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '';
    out[nome] = valor;
    i++;
  }
  return out;
}

function linhas(caminho) {
  if (!existsSync(caminho)) return [];
  return readFileSync(caminho, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

function leVistos(caminho) {
  const set = new Set();
  for (const l of linhas(caminho)) {
    const sha = l.split(SEP)[0].trim();
    if (sha) set.add(sha);
  }
  return set;
}

function lePendentes(caminho) {
  const mapa = new Map();
  for (const l of linhas(caminho)) {
    const p = l.split(SEP);
    if (!p[0]) continue;
    mapa.set(p[0], { tentativas: Number(p[1]) || 0, quando: (p[2] || '').trim() });
  }
  return mapa;
}

function leRuns(caminho) {
  const dados = JSON.parse(readFileSync(caminho, 'utf8'));
  const porSha = new Map();
  for (const run of dados) {
    const m = HEX40.exec(run.displayTitle || '');
    if (!m) continue;
    const sha = m[2];
    if (!porSha.has(sha)) porSha.set(sha, []);
    porSha.get(sha).push({
      status: run.status,
      conclusion: run.conclusion,
      quando: run.createdAt,
      id: run.databaseId || 0
    });
  }
  for (const lista of porSha.values()) {
    lista.sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : a.id - b.id));
  }
  return porSha;
}

function leRefs(caminho) {
  const out = [];
  for (const l of linhas(caminho)) {
    const partes = l.split(/\s+/);
    const sha = (partes[0] || '').trim();
    const ref = (partes[1] || '').trim();
    if (!new RegExp('^[0-9a-f]{40}$').test(sha) || !ref) continue;
    const m = REF_PR.exec(ref);
    out.push({ sha, ref, numero: m ? Number(m[1]) : 0 });
  }
  return out;
}

function dataMs(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function isoMax(a, b) {
  const ta = dataMs(a);
  const tb = dataMs(b);
  if (ta === null) return b || '';
  if (tb === null) return a || '';
  return ta >= tb ? a : b;
}

function ultimoRun(porSha, sha) {
  const runs = porSha.get(sha) || [];
  return runs.length ? runs[runs.length - 1] : null;
}

function classifica(sha, porSha, vistos, pendentes) {
  const runs = porSha.get(sha) || [];
  if (!runs.length) {
    if (pendentes.has(sha)) {
      return { classe: 'vermelho', motivo: 'sem run visivel, mas ainda marcado em pendentes.txt: o retry continua' };
    }
    if (vistos.has(sha)) {
      return { classe: 'historico', motivo: 'sem run visivel e ja visto: historico antigo, preservado' };
    }
    return { classe: 'novo', motivo: 'sem run visivel e fora do vistos.txt: commit novo' };
  }
  const ultimo = runs[runs.length - 1];
  if (ultimo.status !== 'completed') {
    return { classe: 'andamento', motivo: 'run ' + ultimo.id + ' ainda em andamento (' + ultimo.status + ')' };
  }
  if (ultimo.conclusion === 'success') {
    return { classe: 'verde', motivo: 'run ' + ultimo.id + ' terminou em success' };
  }
  return { classe: 'vermelho', motivo: 'run ' + ultimo.id + ' terminou em ' + ultimo.conclusion };
}

function podeRepetir(sha, porSha, pendentes) {
  const runs = porSha.get(sha) || [];
  const entrada = pendentes.get(sha);
  const ultimo = ultimoRun(porSha, sha);
  const tentativas = Math.max(entrada ? entrada.tentativas : 0, runs.length);
  const quando = isoMax(entrada ? entrada.quando : '', ultimo ? ultimo.quando : '');
  return { tentativas, quando };
}

function montaPlano(candidatos, porSha, vistos, pendentes, agora) {
  const avaliados = candidatos.map((c) => {
    const cl = classifica(c.sha, porSha, vistos, pendentes);
    return { sha: c.sha, ref: c.ref, numero: c.numero, classe: cl.classe, motivo: cl.motivo };
  });
  // A main vem primeiro. Depois, os pull requests novos antes dos pull requests que vao repetir:
  // um pull request novo nao pode ficar atras de um pull request antigo so porque o antigo esta
  // na fila. Dentro de cada grupo, o pull request de numero maior vem antes (numero cresce com o
  // tempo, entao o de numero maior e o mais recente).
  avaliados.sort((a, b) => {
    const aMain = a.ref === 'refs/heads/main';
    const bMain = b.ref === 'refs/heads/main';
    if (aMain !== bMain) return aMain ? -1 : 1;
    const aNovo = a.classe === 'novo';
    const bNovo = b.classe === 'novo';
    if (aNovo !== bNovo) return aNovo ? -1 : 1;
    return b.numero - a.numero;
  });

  let cotaMain = 0;
  let cotaPr = 0;
  const saida = [];
  for (const a of avaliados) {
    const ehMain = a.ref === 'refs/heads/main';
    const cota = ehMain ? COTA_MAIN : COTA_PR;
    let decisao = 'pular';
    let motivo = a.motivo;
    let tentativas = '-';
    if (a.classe === 'novo') {
      if ((ehMain ? cotaMain : cotaPr) < cota) {
        decisao = 'disparar';
        tentativas = '1';
        if (ehMain) cotaMain++;
        else cotaPr++;
        motivo = a.motivo + '; entra na cota desta volta';
      } else {
        motivo = 'cota da rodada cheia (' + cota + '): fica para a proxima volta';
      }
    } else if (a.classe === 'vermelho') {
      const r = podeRepetir(a.sha, porSha, pendentes);
      const t = dataMs(r.quando);
      if (r.tentativas >= TENTATIVAS_MAX) {
        motivo = 'orcamento de ' + TENTATIVAS_MAX + ' tentativas esgotado (' + r.tentativas + ')';
      } else if (t !== null && agora - t < COOLDOWN_MS) {
        const faltan = ((COOLDOWN_MS - (agora - t)) / 3600000).toFixed(1);
        motivo = 'cooldown de ' + COOLDOWN_HORAS + 'h desde o ultimo dispatch (faltam ' + faltan + 'h)';
      } else if ((ehMain ? cotaMain : cotaPr) < cota) {
        decisao = 'disparar';
        tentativas = String(r.tentativas + 1);
        if (ehMain) cotaMain++;
        else cotaPr++;
        motivo = a.motivo + '; repete, tentativa ' + tentativas + ' de ' + TENTATIVAS_MAX;
      } else {
        motivo = 'cota da rodada cheia (' + cota + '): fica para a proxima volta';
      }
    }
    saida.push([a.sha, a.classe, decisao, a.ref, motivo, tentativas].join(SEP));
  }
  return { linhas: saida, avaliados };
}

// pendentes.txt e o ledger do que ainda nao ficou verde. Entra quem foi disparado e continua sem
// veredito verde: os vermelhos. Um commit novo so entra depois do dispatch, em confere. Um commit
// historico (sem run visivel e ja visto) nao entra: nao ha o que esperar dele.
function pendentesBase(avaliados, porSha, pendentes) {
  const base = new Map();
  const semeia = (sha) => {
    const runs = porSha.get(sha) || [];
    const ultimo = ultimoRun(porSha, sha);
    if (ultimo && ultimo.status === 'completed' && ultimo.conclusion === 'success') return; // ficou verde: limpa
    const entrada = pendentes.get(sha) || { tentativas: 0, quando: '' };
    base.set(sha, {
      tentativas: Math.max(entrada.tentativas, runs.length),
      quando: isoMax(entrada.quando, ultimo ? ultimo.quando : '')
    });
  };
  for (const sha of pendentes.keys()) semeia(sha);
  for (const a of avaliados) {
    if (a.classe !== 'vermelho') continue;
    semeia(a.sha);
  }
  return base;
}

function escrevePendentes(caminho, mapa) {
  const texto = [...mapa.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([sha, e]) => [sha, e.tentativas, e.quando || '-'].join(SEP))
    .join('\n');
  writeFileSync(caminho, texto ? texto + '\n' : '');
}

function cmdPlano(o) {
  const porSha = leRuns(o.runs);
  const vistos = leVistos(o.vistos);
  const pendentes = lePendentes(o.pendentes);
  const agora = dataMs(o.agora) === null ? Date.now() : dataMs(o.agora);
  const candidatos = leRefs(o.refs);

  const { linhas: plano, avaliados } = montaPlano(candidatos, porSha, vistos, pendentes, agora);

  // O SHA que ficou verde entra no vistos.txt mesmo que ainda nao estivesse la.
  const vistosFinais = new Set(vistos);
  for (const c of candidatos) {
    const ultimo = ultimoRun(porSha, c.sha);
    if (ultimo && ultimo.status === 'completed' && ultimo.conclusion === 'success') vistosFinais.add(c.sha);
  }
  const textoVistos = [...vistosFinais].sort().join('\n');
  writeFileSync(o['vistos-out'], textoVistos ? textoVistos + '\n' : '');

  // pendentes.txt: o que ainda nao ficou verde, com as tentativas e o ultimo dispatch.
  const base = pendentesBase(avaliados, porSha, pendentes);
  escrevePendentes(o['pendentes-out'], base);

  writeFileSync(o.plano, plano.length ? plano.join('\n') + '\n' : '');
}

function cmdConfere(o) {
  const agora = o.agora || new Date().toISOString();
  const plano = linhas(o.plano).map((l) => l.split(SEP));
  const despachados = new Set(linhas(o.despachados));
  const vistos = leVistos(o.vistos);
  const pendentes = lePendentes(o.pendentes);
  for (const sha of despachados) vistos.add(sha);
  for (const p of plano) {
    const sha = p[0];
    const decisao = p[2];
    const tentativas = p[5];
    if (decisao !== 'disparar') continue;
    if (!despachados.has(sha)) continue;
    pendentes.set(sha, { tentativas: Number(tentativas) || 1, quando: agora });
  }
  const textoVistos = [...vistos].sort().join('\n');
  writeFileSync(o['vistos-out'], textoVistos ? textoVistos + '\n' : '');
  escrevePendentes(o['pendentes-out'], pendentes);
  console.log('vistos: ' + vistos.size + ', pendentes: ' + pendentes.size);
}

const opc = opcoes(process.argv);
if (process.argv[2] === 'plano') cmdPlano(opc);
else if (process.argv[2] === 'confere') cmdConfere(opc);
else {
  console.error('Uso: vigia-veredito.mjs plano|confere [--opcoes]');
  process.exit(2);
}
