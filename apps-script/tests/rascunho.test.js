'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, payloadValido, anexoPdf, ORIGIN_PADRAO } = require('./harness');

const EMAIL = 'servidor@idr.pr.gov.br';

function rascunhoMinimo(extras) {
  return Object.assign({
    acao: 'rascunho',
    origin: ORIGIN_PADRAO,
    recaptcha_token: 'relatorio_bs',
    email: EMAIL,
    titulo: 'Tecnologia em andamento',
  }, extras || {});
}

function statusDaLinha(env, i) {
  const cols = env.ctx.SCHEMA.relatorios;
  return env.aba('relatorios').linhas[i][cols.indexOf('status')];
}

function carregar(env, protocolo, email) {
  return env.post({
    acao: 'carregar', protocolo, email: email || EMAIL,
    origin: ORIGIN_PADRAO, recaptcha_token: 'carregar_bs',
  });
}

test('rascunho só com e-mail e título é salvo com status rascunho e protocolo', () => {
  const env = criarAmbiente();
  const r = env.post(rascunhoMinimo());
  assert.equal(r._status, 200, JSON.stringify(r));
  assert.equal(r.situacao, 'rascunho');
  assert.equal(r.versao, 1);
  assert.match(r.protocolo, /^BS2025-/);
  assert.equal(statusDaLinha(env, 1), 'rascunho');
});

test('rascunho NÃO conta na contagem pública', () => {
  const env = criarAmbiente();
  env.post(rascunhoMinimo());
  assert.equal(env.get().total, 0);
});

test('rascunho sem título ou com e-mail inválido → 400', () => {
  const env = criarAmbiente();
  assert.equal(env.post(rascunhoMinimo({ titulo: '  ' }))._status, 400);
  assert.equal(env.post(rascunhoMinimo({ email: 'nao-e-email' }))._status, 400);
  assert.ok(!env.aba('relatorios') || env.aba('relatorios').getLastRow() <= 1, 'gravou algo');
});

test('rascunho aceita grade parcial, mas ainda rejeita coeficiente desconhecido/valor fora da escala', () => {
  const env = criarAmbiente();
  const completo = payloadValido(env);
  const parcial = completo.grade_social.slice(0, 3);
  assert.equal(env.post(rascunhoMinimo({ grade_social: parcial, eixos: [] }))._status, 200);

  env.zerarRateLimits();
  const r1 = env.post(rascunhoMinimo({ titulo: 'B', grade_social: [{ aspecto: 'emprego', coeficiente: 'Inventado', valor: '0' }] }));
  assert.equal(r1._status, 400);
  const r2 = env.post(rascunhoMinimo({ titulo: 'C', grade_social: [{ aspecto: parcial[0].aspecto, coeficiente: parcial[0].coeficiente, valor: '7' }] }));
  assert.equal(r2._status, 400);
  const r3 = env.post(rascunhoMinimo({ titulo: 'D', eixos: ['Eixo inventado'] }));
  assert.equal(r3._status, 400);
});

test('rascunho ainda respeita o teto de tamanho por campo', () => {
  const env = criarAmbiente();
  const r = env.post(rascunhoMinimo({ resumo: 'x'.repeat(8001) }));
  assert.equal(r._status, 400);
  assert.equal(r.campo, 'resumo');
});

test('continuar rascunho pelo protocolo cria nova versão ainda rascunho; e-mail errado → 404', () => {
  const env = criarAmbiente();
  const r1 = env.post(rascunhoMinimo());
  const r2 = env.post(rascunhoMinimo({ protocolo: r1.protocolo, resumo: 'Mais texto.' }));
  assert.equal(r2._status, 200, JSON.stringify(r2));
  assert.equal(r2.versao, 2);
  assert.equal(r2.protocolo, r1.protocolo);
  assert.equal(statusDaLinha(env, 2), 'rascunho');

  const r3 = env.post(rascunhoMinimo({ protocolo: r1.protocolo, email: 'outro@x.com' }));
  assert.equal(r3._status, 404);
});

test('carregar devolve o rascunho com status para continuar em outro computador', () => {
  const env = criarAmbiente();
  const r1 = env.post(rascunhoMinimo({ resumo: 'Parcial.' }));
  const c = carregar(env, r1.protocolo);
  assert.equal(c._status, 200, JSON.stringify(c));
  assert.equal(c.status, 'rascunho');
  assert.equal(c.dados.resumo, 'Parcial.');
  assert.deepEqual(c.dados.grade_social, []);
});

test('enviar o rascunho completo (acao editar) finaliza: status pendente e passa a contar', () => {
  const env = criarAmbiente();
  const r1 = env.post(rascunhoMinimo({ titulo: 'Tecnologia X' }));
  const fim = env.post(payloadValido(env, { acao: 'editar', protocolo: r1.protocolo }));
  assert.equal(fim._status, 200, JSON.stringify(fim));
  assert.equal(fim.situacao, 'recebido');
  assert.equal(fim.versao, 2);
  assert.equal(statusDaLinha(env, 2), 'pendente_revisao');
  assert.equal(env.get().total, 1);
  assert.equal(carregar(env, r1.protocolo).status, 'pendente_revisao');
});

test('finalizar rascunho incompleto → 400 e o rascunho continua intacto', () => {
  const env = criarAmbiente();
  const r1 = env.post(rascunhoMinimo());
  const r = env.post(Object.assign(rascunhoMinimo({ protocolo: r1.protocolo }), { acao: 'editar' }));
  assert.equal(r._status, 400);
  assert.equal(env.aba('relatorios').getLastRow(), 2);
});

test('relatório já enviado não pode voltar a rascunho (409)', () => {
  const env = criarAmbiente();
  const envio = env.post(payloadValido(env));
  const r = env.post(rascunhoMinimo({ protocolo: envio.protocolo, titulo: 'Tecnologia X' }));
  assert.equal(r._status, 409);
  assert.equal(env.get().total, 1);
});

test('edição de relatório já enviado continua com situacao "atualizado"', () => {
  const env = criarAmbiente();
  const envio = env.post(payloadValido(env));
  const r = env.post(payloadValido(env, { acao: 'editar', protocolo: envio.protocolo }));
  assert.equal(r.situacao, 'atualizado');
});

test('anexos do rascunho são herdados ao continuar sem novo upload', () => {
  const env = criarAmbiente();
  const r1 = env.post(rascunhoMinimo({ anexos: [anexoPdf('a.pdf')] }));
  assert.equal(r1._status, 200, JSON.stringify(r1));
  const fim = env.post(payloadValido(env, { acao: 'editar', protocolo: r1.protocolo, titulo: 'Tecnologia em andamento' }));
  assert.equal(fim._status, 200);
  const cols = env.ctx.SCHEMA.anexos;
  const v2 = env.aba('anexos').linhas.slice(1).filter((l) => l[cols.indexOf('versao')] === 2);
  assert.equal(v2.length, 1);
  assert.match(v2[0][cols.indexOf('nome_arquivo')], /a\.pdf$/);
});

test('rascunho com o mesmo título de um envio recente é barrado como duplicata', () => {
  const env = criarAmbiente();
  env.post(payloadValido(env, { titulo: 'Tecnologia X' }));
  const r = env.post(rascunhoMinimo({ titulo: 'Tecnologia X' }));
  assert.equal(r._status, 409);
});

test('salvar rascunho não consome o teto global dos envios finais', () => {
  const env = criarAmbiente();
  const h = env.ctx.bucketHora();
  env.cache.put('rl:global:' + h, String(env.ctx.LIMITS.RATE_GLOBAL_HOURLY - 1), 3600);
  assert.equal(env.post(rascunhoMinimo())._status, 200);
  assert.equal(env.cache.get('rl:global:' + h), String(env.ctx.LIMITS.RATE_GLOBAL_HOURLY - 1));
  assert.equal(env.post(payloadValido(env, { titulo: 'Final' }))._status, 200);
});

test('teto global de rascunhos → 429 só para rascunhos', () => {
  const env = criarAmbiente();
  env.cache.put('rl:globalrasc:' + env.ctx.bucketHora(), String(env.ctx.LIMITS.RATE_GLOBAL_RASCUNHO_HOURLY), 3600);
  assert.equal(env.post(rascunhoMinimo())._status, 429);
  assert.equal(env.post(payloadValido(env))._status, 200);
});
