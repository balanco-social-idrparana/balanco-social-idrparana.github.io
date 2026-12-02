'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, payloadValido } = require('./harness');

// Objetos/arrays nascem no contexto vm (outro realm): JSON round-trip para o deepStrictEqual.
const j = (x) => JSON.parse(JSON.stringify(x));

function linhasDe(env, aba, protocolo) {
  return j(env.ctx.linhasComoObjetos(env.planilha, aba)
    .filter((r) => String(r.protocolo) === protocolo)
    .map((r) => ({ versao: env.ctx.versaoEfetiva(r.versao), titulo: r.titulo })));
}

test('desdobrar: cada título vira protocolo próprio; grupo da última versão fica; filhas acompanham', () => {
  const env = criarAmbiente();
  const envio = env.post(payloadValido(env, { titulo: 'Custeio agrícola' }));
  assert.equal(envio._status, 200, JSON.stringify(envio));
  const prot = envio.protocolo;
  for (const titulo of ['Custeio pecuário', 'Custeio pecuário (revisado)', 'Investimento pecuário']) {
    env.zerarRateLimits();
    const r = env.post(payloadValido(env, { acao: 'editar', protocolo: prot, titulo }));
    assert.equal(r._status, 200, JSON.stringify(r));
  }
  // v1 A, v2 B, v3 B', v4 C — títulos B e B' são distintos (o agrupamento é por título exato)
  assert.equal(linhasDe(env, 'relatorios', prot).length, 4);
  const socialAntes = env.aba('grade_social').getLastRow() - 1;

  const plano = env.ctx.planejarDesdobramento_(env.planilha, prot);
  assert.equal(plano.fica.titulo, 'Investimento pecuário');
  assert.deepEqual(j(plano.novos.map((g) => g.titulo)), ['Custeio agrícola', 'Custeio pecuário', 'Custeio pecuário (revisado)']);

  const msg = env.ctx.desdobrarVersoesEmProtocolos(prot);
  assert.match(msg, /3 relatório\(s\) novo\(s\)/);

  // protocolo original só com a última versão (mantém numeração 4)
  assert.deepEqual(linhasDe(env, 'relatorios', prot), [{ versao: 4, titulo: 'Investimento pecuário' }]);
  // três protocolos novos, cada um v1, títulos preservados
  const todos = env.ctx.linhasComoObjetos(env.planilha, 'relatorios');
  const novos = todos.filter((r) => String(r.protocolo) !== prot);
  assert.equal(novos.length, 3);
  assert.ok(novos.every((r) => env.ctx.versaoEfetiva(r.versao) === 1));
  assert.deepEqual(j(novos.map((r) => r.titulo).sort()), ['Custeio agrícola', 'Custeio pecuário', 'Custeio pecuário (revisado)']);
  // nenhuma linha filha perdida nem duplicada; cada protocolo novo tem sua grade
  assert.equal(env.aba('grade_social').getLastRow() - 1, socialAntes);
  for (const r of novos) {
    assert.ok(linhasDe(env, 'grade_social', String(r.protocolo)).length > 0, 'grade_social sem linhas para ' + r.protocolo);
    assert.ok(linhasDe(env, 'eixos', String(r.protocolo)).length > 0);
  }
  assert.equal(env.get().total, 4); // contador público: 4 protocolos distintos
  const log = env.ctx.linhasComoObjetos(env.planilha, '_log').filter((l) => l.acao === 'desdobrar');
  assert.equal(log.length, 1);
});

test('desdobrar: mesmo título em versões seguidas fica junto e renumera 1..n', () => {
  const env = criarAmbiente();
  const prot = env.post(payloadValido(env, { titulo: 'A' })).protocolo;
  for (const titulo of ['A', 'B']) {
    env.zerarRateLimits();
    env.post(payloadValido(env, { acao: 'editar', protocolo: prot, titulo }));
  }
  env.ctx.desdobrarVersoesEmProtocolos(prot);
  const novos = env.ctx.linhasComoObjetos(env.planilha, 'relatorios').filter((r) => String(r.protocolo) !== prot);
  assert.deepEqual(j(novos.map((r) => env.ctx.versaoEfetiva(r.versao)).sort()), [1, 2]);
  assert.ok(novos.every((r) => r.titulo === 'A'));
  assert.deepEqual(linhasDe(env, 'relatorios', prot), [{ versao: 3, titulo: 'B' }]);
});

test('desdobrar: protocolo com um único título não muda nada', () => {
  const env = criarAmbiente();
  const prot = env.post(payloadValido(env, { titulo: 'A' })).protocolo;
  const antes = env.aba('relatorios').getLastRow();
  env.ctx.desdobrarVersoesEmProtocolos(prot);
  assert.equal(env.aba('relatorios').getLastRow(), antes);
  assert.equal(env.get().total, 1);
});
