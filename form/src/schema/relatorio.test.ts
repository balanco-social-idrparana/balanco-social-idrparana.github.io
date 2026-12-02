import { describe, expect, it } from 'vitest';
import { relatorioSchema, rascunhoSchema, semParceriasVazias, MAX_PARCERIAS, ItemGrade, RelatorioInput } from './relatorio';
import { GRADE_SOCIAL, GRADE_AMBIENTAL, GrupoGrade } from '../data/grades';

function gradeCompleta(grupos: GrupoGrade[]): ItemGrade[] {
  return grupos.flatMap((g) =>
    g.coeficientes.map((c) => ({ aspecto: g.aspecto, coeficiente: c, valor: '0' as const }))
  );
}

function relatorioValido() {
  return {
    email: 'servidor@idr.pr.gov.br',
    responsavel: 'Fulano de Tal',
    titulo: 'Tecnologia X',
    diretoria_departamento: 'DEX/DAT',
    programa_projeto: 'Programa Y',
    coordenacao_equipe: 'Coordenador Z e equipe',
    ano_tecnologia: '2020',
    eixos: ['Competitividade e renda'],
    ods: ['1. Erradicação da pobreza'],
    resumo: 'Resumo da ação.',
    abrangencia_geografica: 'Paraná',
    impactos_gerais: 'Impactos gerais.',
    econ_produtividade: 'Texto.',
    econ_reducao_custos: 'Texto.',
    econ_expansao_area: 'Texto.',
    econ_agregacao_valor: 'Texto.',
    econ_memoria_calculo: 'Texto.',
    econ_fontes: 'Texto.',
    parcerias: [],
    econ_detalhe: {
      produtividade: { ano: '2025' },
      reducao_custos: { ano: '2025' },
      expansao: { ano: '2025' },
      agregacao: { ano: '2025' },
    },
    social_emprego_desc: 'Texto.',
    social_renda_desc: 'Texto.',
    social_bemestar_desc: 'Texto.',
    social_gestao_desc: 'Texto.',
    social_conclusao: 'Texto.',
    grade_social: gradeCompleta(GRADE_SOCIAL),
    amb_eficiencia_desc: 'Texto.',
    amb_conservacao_desc: 'Texto.',
    amb_recuperacao_desc: 'Texto.',
    amb_bemestar_animal_desc: 'Texto.',
    amb_qualidade_produto_desc: 'Texto.',
    amb_conclusao: 'Texto.',
    grade_ambiental: gradeCompleta(GRADE_AMBIENTAL),
    publicacoes: '',
  };
}

describe('relatorioSchema', () => {
  it('aceita um relatório completo válido', () => {
    const r = relatorioSchema.safeParse(relatorioValido());
    expect(r.success, JSON.stringify(!r.success ? r.error.issues : null)).toBe(true);
  });

  it('aceita textos entre 3.000 e 8.000 (compatibilidade com relatórios legados)', () => {
    // 3.000 é recomendação de UI; a validação rígida (espelha o backend) é 8.000.
    // Reeditar um relatório antigo com 5.000 chars não pode ser bloqueado.
    const texto = 'x'.repeat(5000);
    const dados = { ...relatorioValido(), resumo: texto, econ_memoria_calculo: texto };
    expect(relatorioSchema.safeParse(dados).success).toBe(true);
  });

  it('rejeita texto acima do teto rígido de 8.000 caracteres', () => {
    const dados = { ...relatorioValido(), resumo: 'x'.repeat(8001) };
    const r = relatorioSchema.safeParse(dados);
    expect(r.success).toBe(false);
    expect(JSON.stringify(!r.success ? r.error.issues : null)).toContain('8.000');
  });

  it(`rejeita mais de ${MAX_PARCERIAS} parcerias (espelha o backend)`, () => {
    const parceria = { instituicao: 'Instituição', funcao: '' };
    const ok = { ...relatorioValido(), parcerias: Array(MAX_PARCERIAS).fill(parceria) };
    expect(relatorioSchema.safeParse(ok).success).toBe(true);
    const demais = { ...relatorioValido(), parcerias: Array(MAX_PARCERIAS + 1).fill(parceria) };
    expect(relatorioSchema.safeParse(demais).success).toBe(false);
  });

  it('rejeita instituição de parceria com mais de 300 caracteres', () => {
    const dados = {
      ...relatorioValido(),
      parcerias: [{ instituicao: 'x'.repeat(301), funcao: '' }],
    };
    expect(relatorioSchema.safeParse(dados).success).toBe(false);
  });

  it('rejeita grade incompleta (coeficiente sem resposta)', () => {
    const dados = { ...relatorioValido(), grade_social: gradeCompleta(GRADE_SOCIAL).slice(1) };
    const r = relatorioSchema.safeParse(dados);
    expect(r.success).toBe(false);
    expect(JSON.stringify(!r.success ? r.error.issues : null)).toContain('sem resposta');
  });

  it('grade incompleta gera UMA mensagem com o total de itens faltantes', () => {
    const dados = { ...relatorioValido(), grade_social: gradeCompleta(GRADE_SOCIAL).slice(3) };
    const r = relatorioSchema.safeParse(dados);
    expect(r.success).toBe(false);
    const daGrade = !r.success ? r.error.issues.filter((i) => i.path[0] === 'grade_social') : [];
    expect(daGrade).toHaveLength(1);
    expect(daGrade[0].message).toMatch(/^3 item/);
  });

  it('rejeita valor fora da escala Ambitec', () => {
    const grade = gradeCompleta(GRADE_SOCIAL);
    (grade[0] as { valor: string }).valor = '2';
    const dados = { ...relatorioValido(), grade_social: grade };
    expect(relatorioSchema.safeParse(dados).success).toBe(false);
  });
});

describe('rascunhoSchema', () => {
  const minimo = { email: 'servidor@idr.pr.gov.br', titulo: 'Tecnologia X', econ_detalhe: relatorioValido().econ_detalhe };

  it('aceita só e-mail e título (resto em branco)', () => {
    const r = rascunhoSchema.safeParse({ ...minimo, resumo: '', eixos: [], grade_social: [] });
    expect(r.success, JSON.stringify(!r.success ? r.error.issues : null)).toBe(true);
  });

  it('aceita grade parcial', () => {
    const r = rascunhoSchema.safeParse({ ...minimo, grade_social: gradeCompleta(GRADE_SOCIAL).slice(0, 2) });
    expect(r.success).toBe(true);
  });

  it('exige título e e-mail válido', () => {
    expect(rascunhoSchema.safeParse({ ...minimo, titulo: '  ' }).success).toBe(false);
    expect(rascunhoSchema.safeParse({ ...minimo, email: 'x' }).success).toBe(false);
  });

  it('mantém tetos de tamanho e conjuntos fechados', () => {
    expect(rascunhoSchema.safeParse({ ...minimo, resumo: 'x'.repeat(8001) }).success).toBe(false);
    expect(rascunhoSchema.safeParse({ ...minimo, eixos: ['inventado'] }).success).toBe(false);
  });

  it('o relatório completo continua exigindo tudo', () => {
    expect(relatorioSchema.safeParse(minimo).success).toBe(false);
  });
});

describe('semParceriasVazias', () => {
  it('remove linhas em branco e mantém as preenchidas', () => {
    const valores = {
      parcerias: [
        { instituicao: '', funcao: ' ', valor_investido: Number.NaN },
        { instituicao: 'Cooperativa', funcao: '' },
        { instituicao: '', funcao: '', participacao_pct: 10 },
      ],
    } as unknown as RelatorioInput;
    const r = semParceriasVazias(valores);
    expect(r.parcerias).toHaveLength(2);
    expect(valores.parcerias).toHaveLength(3); // não muta a entrada
  });
});
