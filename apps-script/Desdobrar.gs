/**
 * Desdobrar.gs — manutenção (executar NO EDITOR; não é exposto na web).
 *
 * Caso: um autor usou "editar pelo protocolo" para enviar ações DIFERENTES, que
 * ficaram gravadas como versões sucessivas de um único protocolo. Só a última
 * versão conta no Balanço; as anteriores viram "histórico" e somem do total.
 *
 * desdobrarVersoesEmProtocolos(protocolo) separa as versões por TÍTULO: cada
 * título distinto vira um relatório próprio (protocolo novo, versões
 * renumeradas a partir de 1), preservando o histórico de edições de um mesmo
 * título. O grupo que contém a versão mais recente permanece no protocolo
 * original. Linhas filhas (eixos, ods, grades, parcerias, econ_detalhe, anexos)
 * acompanham; arquivos no Drive não são movidos (o drive_file_id é preservado).
 *
 * simularDesdobramento(protocolo) só imprime o plano, sem gravar.
 */

var ABAS_DESDOBRAR_ = ['eixos', 'ods', 'grade_social', 'grade_ambiental', 'parcerias', 'econ_detalhe', 'anexos'];

function tituloChave_(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Plano: grupos de versões por título; o grupo da última versão fica no protocolo. */
function planejarDesdobramento_(ss, protocolo) {
  var linhas = linhasComoObjetos(ss, 'relatorios').filter(function (r) {
    return String(r.protocolo) === String(protocolo);
  });
  if (!linhas.length) throw new Error('protocolo não encontrado: ' + protocolo);
  linhas.sort(function (a, b) { return versaoEfetiva(a.versao) - versaoEfetiva(b.versao); });
  var maxVer = versaoEfetiva(linhas[linhas.length - 1].versao);

  var grupos = {}, ordem = [];
  linhas.forEach(function (r) {
    var k = tituloChave_(r.titulo);
    if (!grupos[k]) { grupos[k] = { titulo: String(r.titulo), versoes: [] }; ordem.push(k); }
    grupos[k].versoes.push(versaoEfetiva(r.versao));
  });
  var fica = null, novos = [];
  ordem.forEach(function (k) {
    var g = grupos[k];
    if (g.versoes.indexOf(maxVer) >= 0) fica = g; else novos.push(g);
  });
  return { protocolo: String(protocolo), fica: fica, novos: novos };
}

// O editor do Apps Script executa funções sem argumentos: o protocolo a desdobrar
// vem da Script Property DESDOBRAR_PROTOCOLO (definir em Configurações do projeto).
function simularDesdobramentoConfigurado() {
  return simularDesdobramento(cfg('DESDOBRAR_PROTOCOLO'));
}
function desdobrarProtocoloConfigurado() {
  return desdobrarVersoesEmProtocolos(cfg('DESDOBRAR_PROTOCOLO'));
}

function simularDesdobramento(protocolo) {
  var plano = planejarDesdobramento_(abrirPlanilha(), protocolo);
  Logger.log(JSON.stringify(plano, null, 2));
  return plano;
}

/** Copia as linhas de (protocolo, versao) de uma aba para (novoProt, novaVersao) e apaga as originais. */
function moverVersao_(ss, nomeAba, protocolo, versao, novoProt, novaVersao) {
  var aba = abaPorNome(ss, nomeAba);
  var dados = aba.getDataRange().getValues();
  var cols = SCHEMA[nomeAba];
  var protCol = cols.indexOf('protocolo');
  var verCol = cols.indexOf('versao');
  var copias = [];
  for (var i = dados.length - 1; i >= 1; i--) {
    if (String(dados[i][protCol]) === String(protocolo) && versaoEfetiva(dados[i][verCol]) === versao) {
      var linha = dados[i].slice(0, cols.length);
      while (linha.length < cols.length) linha.push(''); // linha legada mais curta que o SCHEMA
      linha[protCol] = novoProt;
      linha[verCol] = novaVersao;
      copias.unshift(linha);
      aba.deleteRow(i + 1);
    }
  }
  if (copias.length) {
    aba.getRange(aba.getLastRow() + 1, 1, copias.length, cols.length).setValues(copias);
  }
  return copias.length;
}

function desdobrarVersoesEmProtocolos(protocolo) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = abrirPlanilha();
    try { backupSemanal(); } catch (e) { Logger.log('backup antes do desdobramento falhou: ' + e); }
    var plano = planejarDesdobramento_(ss, protocolo);
    var resultado = [];
    plano.novos.forEach(function (g) {
      var novoProt = gerarProtocoloUnico(ss);
      var linhas = 0;
      g.versoes.sort(function (a, b) { return a - b; }).forEach(function (v, idx) {
        ['relatorios'].concat(ABAS_DESDOBRAR_).forEach(function (nome) {
          linhas += moverVersao_(ss, nome, protocolo, v, novoProt, idx + 1);
        });
      });
      resultado.push({ titulo: g.titulo, versoes_origem: g.versoes, protocolo_novo: novoProt, linhas: linhas });
    });
    registrarLog(ss, {
      ip_hash: 'manutencao', origin: 'editor', acao: 'desdobrar', ref: String(protocolo),
      detalhe: JSON.stringify(resultado)
    });
    try { CacheService.getScriptCache().remove('publico:resumo'); } catch (e) {}
    var msg = 'Protocolo ' + protocolo + ' mantém "' + (plano.fica && plano.fica.titulo) + '"; ' +
      resultado.length + ' relatório(s) novo(s):\n' +
      resultado.map(function (r) { return r.protocolo_novo + '  ' + r.titulo + '  (versões ' + r.versoes_origem.join(',') + ', ' + r.linhas + ' linhas)'; }).join('\n');
    Logger.log(msg);
    return msg;
  } finally {
    lock.releaseLock();
  }
}
