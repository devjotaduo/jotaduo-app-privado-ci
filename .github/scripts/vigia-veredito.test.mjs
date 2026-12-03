// Teste da logica do Vigia: o veredito de cada commit e o retry.
//
// Os runs abaixo sao os reais deste espelho (run id, titulo e conclusao como o GitHub showed em
// 03/12/2026). O visto.txt tambem e o recorte real da branch estado.
//
//   node --test .github/scripts/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./vigia-veredito.mjs', import.meta.url));
const AGORA = '2026-12-03T15:30:00Z';

const RUNS = [
  { conclusion: 'success', createdAt: '2026-12-03T15:10:21Z', databaseId: 47135310014, displayTitle: 'Tests  02ed1f9cf29cd856cc8b60c124010c743e2bdb10', status: 'completed' },
  { conclusion: 'success', createdAt: '2026-12-03T15:18:47Z', databaseId: 47137021628, displayTitle: 'Tests refs/heads/main 02ed1f9cf29cd856cc8b60c124010c743e2bdb10', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T06:33:01Z', databaseId: 47050886380, displayTitle: 'Tests refs/pull/319/head 8ce47a1f6cc5abdd93cecfe6b804d2e00975ca73', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T01:36:55Z', databaseId: 47013021595, displayTitle: 'Tests manual 0e566bcfd3d3151a6b150f4555ad863f42239518', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T01:40:31Z', databaseId: 47013519308, displayTitle: 'Tests refs/pull/325/head 0e566bcfd3d3151a6b150f4555ad863f42239518', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T00:01:04Z', databaseId: 46999717345, displayTitle: 'Tests  cb246cacbc2fdd566e5b0f46d190dad21268744e', status: 'completed' },
  { conclusion: 'success', createdAt: '2026-12-03T00:20:57Z', databaseId: 47002526013, displayTitle: 'Tests manual cb246cacbc2fdd566e5b0f46d190dad21268744e', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T00:44:51Z', databaseId: 47005801160, displayTitle: 'Tests refs/pull/322/head cb246cacbc2fdd566e5b0f46d190dad21268744e', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-02T20:46:24Z', databaseId: 46967042931, displayTitle: 'Tests refs/pull/321/head 6c62f41201c34101cbc31179bdda616844ba5e98', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T00:18:56Z', databaseId: 47002239456, displayTitle: 'Tests  6c62f41201c34101cbc31179bdda616844ba5e98', status: 'completed' },
  { conclusion: 'success', createdAt: '2026-12-03T00:22:59Z', databaseId: 47002805997, displayTitle: 'Tests  6c62f41201c34101cbc31179bdda616844ba5e98', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T07:22:03Z', databaseId: 47057339534, displayTitle: 'Tests  084d75ace6312c690ce4c70aac344b6f4fdb1962', status: 'completed' },
  { conclusion: 'success', createdAt: '2026-12-03T07:29:08Z', databaseId: 47058292919, displayTitle: 'Tests refs/pull/283/head 084d75ace6312c690ce4c70aac344b6f4fdb1962', status: 'completed' },
  { conclusion: 'success', createdAt: '2026-12-03T00:51:43Z', databaseId: 47006742133, displayTitle: 'Tests manual 45eef4394509f1ace368308eadd690e0968f1c29', status: 'completed' },
  { conclusion: 'failure', createdAt: '2026-12-03T01:13:12Z', databaseId: 47009712424, displayTitle: 'Tests refs/heads/main 45eef4394509f1ace368308eadd690e0968f1c29', status: 'completed' }
];

const VISTOS = [
  '0655111efdd8c872513ab3ba859598e66042b894',
  '2d9a7b2a5b72f471b0fd75a2b8f2147d69a94d5c',
  '457eabafcd42df8ff10b3d219b8c340b5d859471',
  '186b1d9d706fec65035ef51b22eaf71e501806ac',
  'efa149f5fc7040a256b36c65044b7253a4087cd8',
  '02ed1f9cf29cd856cc8b60c124010c743e2bdb10'
];

const MAIN = '02ed1f9cf29cd856cc8b60c124010c743e2bdb10';
const VERMELHO = '8ce47a1f6cc5abdd93cecfe6b804d2e00975ca73';
const SEM_VEREDITO = '1111111111111111111111111111111111111111';
const HISTORICO = '0655111efdd8c872513ab3ba859598e66042b894';
const TRES_TENTATIVAS = 'cb246cacbc2fdd566e5b0f46d190dad21268744e';
const FICOU_VERDE = '6c62f41201c34101cbc31179bdda616844ba5e98';

function prepara(opcoes) {
  const dir = mkdtempSync(join(tmpdir(), 'vigia-teste-'));
  const c = {
    runs: join(dir, 'runs.json'),
    refs: join(dir, 'refs.txt'),
    vistos: join(dir, 'vistos.txt'),
    pendentes: join(dir, 'pendentes.txt'),
    plano: join(dir, 'plano.txt'),
    despachados: join(dir, 'despachados.txt'),
    vistosOut: join(dir, 'vistos-out.txt'),
    pendentesOut: join(dir, 'pendentes-out.txt')
  };
  writeFileSync(c.runs, JSON.stringify(RUNS));
  writeFileSync(c.refs, (opcoes.refs || []).map((r) => r.join('\t')).join('\n') + '\n');
  writeFileSync(c.vistos, VISTOS.join('\n') + '\n');
  const pendentes = opcoes.pendentes || [];
  writeFileSync(c.pendentes, pendentes.length ? pendentes.join('\n') + '\n' : '');
  return c;
}

function lePlano(c) {
  const bruto = readFileSync(c.plano, 'utf8');
  const linhas = bruto.split('\n').filter((l) => l !== '');
  const por = new Map();
  for (const l of linhas) {
    const p = l.split('|');
    por.set(p[0], { classe: p[1], decisao: p[2], ref: p[3], motivo: p[4], tentativas: p[5] });
  }
  return { ordem: linhas.map((l) => l.split('|')[0]), por };
}

function rodaPlano(opcoes) {
  const c = prepara(opcoes);
  execFileSync(
    process.execPath,
    [SCRIPT, 'plano', '--runs', c.runs, '--refs', c.refs, '--vistos', c.vistos, '--pendentes', c.pendentes,
     '--plano', c.plano, '--vistos-out', c.vistosOut, '--pendentes-out', c.pendentesOut,
     '--agora', opcoes.agora || AGORA],
    { encoding: 'utf8' }
  );
  const plano = lePlano(c);
  return {
    c,
    plano,
    vistos: readFileSync(c.vistosOut, 'utf8').split('\n').filter((l) => l !== ''),
    pendentes: readFileSync(c.pendentesOut, 'utf8').split('\n').filter((l) => l !== '').map((l) => l.split('|'))
  };
}

test('o commit com run verde e classificado como verde e nao e disparado de novo', () => {
  const r = rodaPlano({ refs: [[MAIN, 'refs/heads/main']] });
  assert.equal(r.plano.por.get(MAIN).classe, 'verde');
  assert.equal(r.plano.por.get(MAIN).decisao, 'pular');
  assert.match(r.plano.por.get(MAIN).motivo, /47137021628/);
});

test('o commit com run vermelho e repetido, contando a tentativa', () => {
  const r = rodaPlano({ refs: [[VERMELHO, 'refs/pull/319/head']] });
  assert.equal(r.plano.por.get(VERMELHO).classe, 'vermelho');
  assert.equal(r.plano.por.get(VERMELHO).decisao, 'disparar');
  assert.equal(r.plano.por.get(VERMELHO).tentativas, '2');
});

test('o commit sem run nenhum e novo e entra na cota da rodada', () => {
  const r = rodaPlano({ refs: [[SEM_VEREDITO, 'refs/pull/999/head']] });
  assert.equal(r.plano.por.get(SEM_VEREDITO).classe, 'novo');
  assert.equal(r.plano.por.get(SEM_VEREDITO).decisao, 'disparar');
  assert.equal(r.plano.por.get(SEM_VEREDITO).tentativas, '1');
});

test('o commit sem run que ja estava no vistos.txt e historico e nao e disparado', () => {
  const r = rodaPlano({ refs: [[HISTORICO, 'refs/pull/998/head']] });
  assert.equal(r.plano.por.get(HISTORICO).classe, 'historico');
  assert.equal(r.plano.por.get(HISTORICO).decisao, 'pular');
});

test('o orcamento de tentativas para no terceiro disparo', () => {
  const r = rodaPlano({ refs: [[TRES_TENTATIVAS, 'refs/pull/322/head']] });
  assert.equal(r.plano.por.get(TRES_TENTATIVAS).classe, 'vermelho');
  assert.equal(r.plano.por.get(TRES_TENTATIVAS).decisao, 'pular');
  assert.match(r.plano.por.get(TRES_TENTATIVAS).motivo, /orcamento/);
});

test('o cooldown segura o retry antes das seis horas', () => {
  const r = rodaPlano({ refs: [[VERMELHO, 'refs/pull/319/head']], agora: '2026-12-03T08:00:00Z' });
  assert.equal(r.plano.por.get(VERMELHO).classe, 'vermelho');
  assert.equal(r.plano.por.get(VERMELHO).decisao, 'pular');
  assert.match(r.plano.por.get(VERMELHO).motivo, /cooldown/);
});

test('o commit que ficou verde depois de vermelho entra no vistos.txt', () => {
  const r = rodaPlano({ refs: [[FICOU_VERDE, 'refs/pull/321/head']] });
  assert.equal(r.plano.por.get(FICOU_VERDE).classe, 'verde');
  assert.equal(r.plano.por.get(FICOU_VERDE).decisao, 'pular');
  assert.ok(r.vistos.includes(FICOU_VERDE));
});

test('o pull request novo vem antes do pull request antigo', () => {
  const r = rodaPlano({
    refs: [[VERMELHO, 'refs/pull/319/head'], [SEM_VEREDITO, 'refs/pull/999/head']]
  });
  assert.deepEqual(r.plano.ordem, [SEM_VEREDITO, VERMELHO]);
});

test('a cota da rodada para em oito pull requests, e a main tem cota propria', () => {
  // A main deste recorte ja tem run verde, entao o que ela prova aqui e a cota propria: ela
  // entra como commit novo, com a cota da main, e nao come a cota dos pull requests.
  const refs = [['3333333333333333333333333333333333333333', 'refs/heads/main']];
  for (let i = 1; i <= 10; i++) {
    refs.push([('a'.repeat(38) + String(i).padStart(2, '0')), 'refs/pull/' + (900 + i) + '/head']);
  }
  const r = rodaPlano({ refs });
  const disparados = r.plano.ordem.filter((sha) => r.plano.por.get(sha).decisao === 'disparar');
  assert.equal(disparados.length, 9);
  assert.equal(disparados[0], '3333333333333333333333333333333333333333');
  const fora = r.plano.ordem.filter((sha) => r.plano.por.get(sha).decisao === 'pular');
  assert.equal(fora.length, 2);
  assert.ok(fora.every((sha) => /cota/.test(r.plano.por.get(sha).motivo)));
});

test('pendentes.txt guarda o que ainda nao ficou verde, com as tentativas', () => {
  const r = rodaPlano({ refs: [[VERMELHO, 'refs/pull/319/head'], [FICOU_VERDE, 'refs/pull/321/head']] });
  const vermelho = r.pendentes.find((p) => p[0] === VERMELHO);
  assert.ok(vermelho);
  assert.equal(vermelho[1], '1');
  assert.equal(vermelho[2], '2026-12-03T06:33:01Z');
  assert.equal(r.pendentes.find((p) => p[0] === FICOU_VERDE), undefined);
});

test('um commit novo e um historico nao entram no pendentes.txt', () => {
  const r = rodaPlano({ refs: [[SEM_VEREDITO, 'refs/pull/999/head'], [HISTORICO, 'refs/pull/998/head']] });
  assert.equal(r.pendentes.length, 0);
});

test('confere so marca como visto o dispatch que deu certo', () => {
  const r = rodaPlano({ refs: [[SEM_VEREDITO, 'refs/pull/999/head'], [VERMELHO, 'refs/pull/319/head']] });
  writeFileSync(r.c.despachados, SEM_VEREDITO + '\n');
  execFileSync(
    process.execPath,
    [SCRIPT, 'confere', '--plano', r.c.plano, '--despachados', r.c.despachados,
     '--vistos', r.c.vistosOut, '--pendentes', r.c.pendentesOut,
     '--vistos-out', r.c.vistosOut, '--pendentes-out', r.c.pendentesOut, '--agora', AGORA],
    { encoding: 'utf8' }
  );
  const vistos = readFileSync(r.c.vistosOut, 'utf8').split('\n').filter((l) => l !== '');
  const pendentes = readFileSync(r.c.pendentesOut, 'utf8').split('\n').filter((l) => l !== '').map((l) => l.split('|'));
  assert.ok(vistos.includes(SEM_VEREDITO));
  assert.ok(!vistos.includes(VERMELHO));
  const novo = pendentes.find((p) => p[0] === SEM_VEREDITO);
  assert.equal(novo[1], '1');
  assert.equal(novo[2], AGORA);
});
