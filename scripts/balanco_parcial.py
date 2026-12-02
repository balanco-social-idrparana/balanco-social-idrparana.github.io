# -*- coding: utf-8 -*-
"""Balanço parcial BS 2025 nos moldes do relatório final de 2024.

Entrada: export (.xlsx) da planilha-banco (abas relatorios, econ_detalhe,
grade_social, grade_ambiental) e, opcionalmente, a lista de indicações
(csv/xlsx com colunas `titulo` e `responsavel`).
Saída: balanco_parcial.md + balanco_parcial.xlsx (tabelas do relatório) e
pendencias.csv (indicações sem relatório).

Uso: python scripts/balanco_parcial.py --banco banco.xlsx [--indicacoes ind.xlsx] [--out saida]
     python scripts/balanco_parcial.py --selftest
"""
import argparse
import re
import unicodedata
from pathlib import Path

import pandas as pd

TIPOS = [('produtividade', 'Incremento de produtividade'), ('reducao_custos', 'Redução de custos'),
         ('expansao', 'Expansão de novas áreas'), ('agregacao', 'Agregação de valor')]
COLS_TIPO = [t for t, _ in TIPOS]
ASPECTO = {'emprego': 'Emprego', 'renda': 'Renda', 'bemestar': 'Bem-estar e saúde humana',
           'gestao': 'Gestão e administração', 'eficiencia': 'Eficiência tecnológica',
           'conservacao': 'Conservação ambiental', 'recuperacao': 'Recuperação ambiental',
           'bemestar_animal': 'Bem-estar e saúde animal', 'qualidade_produto': 'Qualidade do produto'}
STOP = {'para', 'com', 'dos', 'das', 'nas', 'nos', 'uma', 'regiao', 'projeto', 'programa', 'producao', 'apoio', 'parana'}
NOMES_COMUNS = {'jose', 'maria', 'silva', 'santos', 'souza', 'lima', 'oliveira', 'junior', 'paulo', 'carlos',
                'antonio', 'pedro', 'luis', 'luiz', 'marcos', 'andre', 'ana', 'joao', 'alves', 'pereira', 'ferreira'}


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    return {t for t in re.findall(r'[a-z0-9]{3,}', s) if t not in STOP}


def com_versao(df):
    df = df.copy()
    df['versao'] = pd.to_numeric(df.get('versao'), errors='coerce').fillna(1).astype(int)
    return df


def ultima_versao(df):
    df = com_versao(df)
    return df[df.groupby('protocolo')['versao'].transform('max') == df['versao']]


def carregar_txt(caminho):
    """Formato compacto extraído via navegador: seções '#### nome', campos separados por ' ¦ ';
    grades como 'protocolo ¦ v1,v2,...' na ordem de grade_ordem. Devolve dict nome->DataFrame."""
    secoes, atual = {}, None
    for linha in Path(caminho).read_text(encoding='utf-8').splitlines():
        if linha.startswith('#### '):
            atual = linha[5:].strip()
            secoes[atual] = []
        elif atual and linha.strip():
            secoes[atual].append(linha)
    tab = lambda nome: [[c.strip() for c in l.split('¦')] for l in secoes[nome]]
    abas = {}
    for nome in ('relatorios', 'econ_detalhe'):
        linhas = tab(nome)
        abas[nome] = pd.DataFrame([r + [''] * (len(linhas[0]) - len(r)) for r in linhas[1:]], columns=linhas[0])
    ordem = [k.split('|') for k in secoes['grade_ordem'][0].split(';')]
    gs, ga = [], []
    for prot, vals in tab('grades'):
        for (aspecto, coef), v in zip(ordem, vals.split(',')):
            if v in ('', '?'):
                continue  # coeficiente sem resposta (importado de 2024) fica fora da contagem
            (gs if aspecto in ('emprego', 'renda', 'bemestar', 'gestao') else ga).append(
                dict(protocolo=prot, aspecto=aspecto, coeficiente=coef, valor=v, versao=''))
    abas['grade_social'] = pd.DataFrame(gs)
    abas['grade_ambiental'] = pd.DataFrame(ga)
    return abas


def deduplicar(rel):
    """Mesmo e-mail + mesmo título em protocolos distintos = reenvio acidental; fica o mais recente
    (regra de removerDuplicatasSugeridas no backend). Devolve (rel_limpo, removidos)."""
    r = rel.copy()
    chave = lambda t: ' '.join(sorted(norm(t)))
    r['_k'] = r['email'].str.strip().str.lower() + '|' + r['titulo'].map(chave) + '|' + r['responsavel'].map(chave)
    r['_t'] = pd.to_datetime(r['criado_em'], errors='coerce')
    r = r.sort_values('_t')
    dup = r.duplicated('_k', keep='last')
    removidos = r[dup][['protocolo', 'titulo', 'beneficio_economico_total']]
    return r[~dup].drop(columns=['_k', '_t']), removidos


def carregar(banco):
    abas = carregar_txt(banco) if str(banco).endswith('.txt') else pd.read_excel(banco, sheet_name=None, dtype=str)
    rel = ultima_versao(abas['relatorios'])
    chave = rel[['protocolo', 'versao']]
    filhas = {}
    for nome in ('econ_detalhe', 'grade_social', 'grade_ambiental'):
        f = abas.get(nome, pd.DataFrame(columns=['protocolo', 'versao', 'tipo', 'beneficio', 'aspecto', 'coeficiente', 'valor']))
        filhas[nome] = com_versao(f).merge(chave, on=['protocolo', 'versao'])
    return rel, filhas


def tabela_economica(rel, econ):
    econ = econ.copy()
    for c in ('beneficio', 'area', 'participacao_idr'):
        econ[c] = pd.to_numeric(econ.get(c), errors='coerce')
    piv = econ.pivot_table(index='protocolo', columns='tipo', values='beneficio', aggfunc='sum').reindex(columns=COLS_TIPO).fillna(0)
    piv['total'] = piv.sum(axis=1)
    adocao = econ.groupby('protocolo').agg(area=('area', 'max'), participacao_idr=('participacao_idr', 'max'))
    t = rel[['protocolo', 'programa_projeto', 'diretoria_departamento', 'titulo', 'responsavel', 'status']].set_index('protocolo').join(piv).join(adocao)
    t[COLS_TIPO + ['total']] = t[COLS_TIPO + ['total']].fillna(0)
    return t.sort_values(['programa_projeto', 'titulo']).reset_index()


def tipo_frequencia(econ, n):
    econ = econ[pd.to_numeric(econ['beneficio'], errors='coerce').fillna(0) > 0]
    f = econ.groupby('tipo')['protocolo'].nunique()
    return pd.DataFrame({'tipo': [r for _, r in TIPOS], 'relatorios': [int(f.get(t, 0)) for t in COLS_TIPO],
                         'pct': [round(100 * f.get(t, 0) / n, 1) if n else 0 for t in COLS_TIPO]})


def quadro_indicadores(grade):
    g = grade.copy()
    g['v'] = pd.to_numeric(g['valor'], errors='coerce')  # NA -> NaN
    q = g.groupby(['aspecto', 'coeficiente']).agg(
        respostas=('valor', 'size'), na=('v', lambda s: int(s.isna().sum())),
        positivos=('v', lambda s: int((s > 0).sum())), negativos=('v', lambda s: int((s < 0).sum())),
        neutros=('v', lambda s: int((s == 0).sum())), indice_ponderado=('v', lambda s: int(s.fillna(0).sum()))).reset_index()
    q['aspecto'] = q['aspecto'].map(ASPECTO).fillna(q['aspecto'])
    return q.sort_values(['aspecto', 'indice_ponderado'], ascending=[True, False])


def indice_por_aspecto(quadro):
    return quadro.groupby('aspecto', as_index=False)['indice_ponderado'].sum().sort_values('indice_ponderado', ascending=False)


def pendencias(indicacoes, rel):
    rel_tok = [(r.titulo, norm(r.titulo), norm(r.responsavel)) for r in rel.itertuples()]
    linhas = []
    for i in indicacoes.itertuples():
        it, ir = norm(i.titulo), norm(getattr(i, 'responsavel', ''))
        melhor, score = None, 0.0
        for titulo, tt, tr in rel_tok:
            j = len(it & tt) / len(it | tt) if it | tt else 0
            if j > 0 and (ir & tr) - NOMES_COMUNS:
                j += 0.3  # mesmo responsável (sobrenome) reforça um título que já bate em algo
            if j > score:
                melhor, score = titulo, j
        status = 'preenchida' if score >= 0.5 else ('conferir' if score >= 0.25 else 'PENDENTE')
        linhas.append({'indicacao': i.titulo, 'responsavel': getattr(i, 'responsavel', ''), 'status': status,
                       'relatorio_provavel': melhor if score >= 0.25 else '', 'score': round(score, 2)})
    return pd.DataFrame(linhas)


def brl(v):
    return f'{v:,.2f}'.replace(',', 'X').replace('.', ',').replace('X', '.')


def num(v):
    if pd.isna(v):
        return ''
    return f'{v:,.0f}'.replace(',', '.') if abs(v) >= 1000 else f'{v:g}'


def alertas(tab, removidos):
    zero = tab[tab['total'] <= 0]
    altos = tab[tab['total'] >= 100_000_000]
    linhas = ['', '## Alertas de consistência (revisar antes do fechamento)', '']
    linhas += [f'- Sem benefício econômico informado ({len(zero)}): ' + '; '.join(zero['titulo'])]
    linhas += [f'- Benefício acima de R$ 100 milhões ({len(altos)}), conferir memória de cálculo: '
               + '; '.join(f'{r.titulo} (R$ {brl(r.total)})' for r in altos.itertuples())]
    linhas += [f'- Reenvios duplicados descartados ({len(removidos)}, ficou o protocolo mais recente): '
               + '; '.join(f'{r.protocolo} {r.titulo}' for r in removidos.itertuples())]
    return linhas


def md(rel, tab, freq, quadro, aspectos, pend, total_publico=None, removidos=None):
    n = len(rel)
    tot = tab['total'].sum()
    linhas = ['# Balanço Social 2025 – balanço parcial', '',
              f'Relatórios enviados (protocolos distintos, última versão): **{n}**'
              + (f' (contador público do formulário: {total_publico})' if total_publico else ''),
              f'Benefício econômico estimado (soma das 4 categorias): **R$ {brl(tot)}**', '',
              '## Impactos econômicos por área/programa', '',
              '| Área/Programa | Ação ou tecnologia | Adoção | Part. IDR (%) | Incremento produtividade | Redução custos | Expansão áreas | Agregação valor | Total |',
              '|---|---|---:|---:|---:|---:|---:|---:|---:|']
    for r in tab.itertuples():
        linhas.append(f'| {r.programa_projeto} | {r.titulo} | {num(r.area)} | {num(r.participacao_idr)} | {brl(r.produtividade)} | {brl(r.reducao_custos)} | {brl(r.expansao)} | {brl(r.agregacao)} | {brl(r.total)} |')
    s = tab[COLS_TIPO + ['total']].sum()
    linhas.append(f'| **TOTAL** | | | | {brl(s.produtividade)} | {brl(s.reducao_custos)} | {brl(s.expansao)} | {brl(s.agregacao)} | {brl(s.total)} |')
    linhas += ['', '## Tipo de impacto econômico (percentual de relatórios que informaram cada tipo)', '',
               '| Tipo | Relatórios | % |', '|---|---:|---:|']
    linhas += [f'| {r.tipo} | {r.relatorios} | {r.pct} |' for r in freq.itertuples()]
    linhas += ['', '## Índice de impacto ponderado por aspecto (soma de frequência × coeficiente)', '',
               '| Aspecto | Índice |', '|---|---:|']
    linhas += [f'| {r.aspecto} | {r.indice_ponderado} |' for r in aspectos.itertuples()]
    linhas += ['', '## Quadro de indicadores sociais e ambientais', '',
               '| Aspecto | Indicador | Positivos | Neutros | Negativos | Não se aplica | Índice ponderado |',
               '|---|---|---:|---:|---:|---:|---:|']
    linhas += [f'| {r.aspecto} | {r.coeficiente} | {r.positivos} | {r.neutros} | {r.negativos} | {r.na} | {r.indice_ponderado} |' for r in quadro.itertuples()]
    if removidos is not None:
        linhas += alertas(tab, removidos)
    if pend is not None:
        p = pend[pend.status != 'preenchida']
        linhas += ['', f'## Indicações ainda sem relatório ({(pend.status == "PENDENTE").sum()} pendentes, '
                   f'{(pend.status == "conferir").sum()} a conferir, de {len(pend)} indicadas)', '',
                   '| Indicação | Responsável | Situação | Relatório provável |', '|---|---|---|---|']
        linhas += [f'| {r.indicacao} | {r.responsavel} | {r.status} | {r.relatorio_provavel} |' for r in p.itertuples()]
    return '\n'.join(linhas) + '\n'


def gerar(banco, indicacoes, out, total_publico=None):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    rel, f = carregar(banco)
    rel, removidos = deduplicar(rel)
    f = {k: v[v['protocolo'].isin(rel['protocolo'])] for k, v in f.items()}
    removidos.to_csv(out / 'duplicatas_removidas.csv', index=False, encoding='utf-8-sig')
    tab = tabela_economica(rel, f['econ_detalhe'])
    freq = tipo_frequencia(f['econ_detalhe'], len(rel))
    quadro = quadro_indicadores(pd.concat([f['grade_social'], f['grade_ambiental']]))
    aspectos = indice_por_aspecto(quadro)
    pend = None
    if indicacoes:
        ind = pd.read_csv(indicacoes, dtype=str) if str(indicacoes).endswith('.csv') else pd.read_excel(indicacoes, dtype=str)
        ind.columns = [c.strip().lower() for c in ind.columns]
        pend = pendencias(ind.fillna(''), rel)
        pend.to_csv(out / 'pendencias.csv', index=False, encoding='utf-8-sig')
    (out / 'balanco_parcial.md').write_text(md(rel, tab, freq, quadro, aspectos, pend, total_publico, removidos), encoding='utf-8')
    with pd.ExcelWriter(out / 'balanco_parcial.xlsx') as w:
        tab.to_excel(w, sheet_name='impactos_economicos', index=False)
        freq.to_excel(w, sheet_name='tipo_impacto', index=False)
        quadro.to_excel(w, sheet_name='indicadores', index=False)
        aspectos.to_excel(w, sheet_name='indice_aspectos', index=False)
        if pend is not None:
            pend.to_excel(w, sheet_name='pendencias', index=False)
    return rel, tab, quadro, pend


def selftest(tmp):
    tmp = Path(tmp)
    tmp.mkdir(parents=True, exist_ok=True)
    base = dict(diretoria_departamento='DEX', status='pendente_revisao', email='a@b.c', criado_em='7/1/2026 10:00:00',
                beneficio_economico_total='0')
    rel = pd.DataFrame([
        dict(base, protocolo='P1', versao='1', titulo='IPR Sabiá: cultivar de feijão carioca', responsavel='José Neto', programa_projeto='Grãos'),
        dict(base, protocolo='P1', versao='2', titulo='IPR Sabiá: cultivar de feijão carioca (rev)', responsavel='José Neto', programa_projeto='Grãos'),
        dict(base, protocolo='P2', versao='', titulo='Leite Mais: assistência técnica em sistemas leiteiros', responsavel='Simony Lugão', programa_projeto='Leite'),
        dict(base, protocolo='P3', versao='', titulo='Leite Mais: assistência técnica em sistemas leiteiros', responsavel='Simony Lugão', programa_projeto='Leite', criado_em='6/1/2026 10:00:00')])
    econ = pd.DataFrame([dict(protocolo='P1', versao='1', tipo='produtividade', beneficio='999', area='1', participacao_idr='70'),
                         dict(protocolo='P1', versao='2', tipo='produtividade', beneficio='100', area='10', participacao_idr='70'),
                         dict(protocolo='P2', versao='', tipo='agregacao', beneficio='50', area='5', participacao_idr='50')])
    gs = pd.DataFrame([dict(protocolo='P1', versao='2', aspecto='renda', coeficiente='Geração de renda', valor='3'),
                       dict(protocolo='P2', versao='', aspecto='renda', coeficiente='Geração de renda', valor='NA'),
                       dict(protocolo='P1', versao='2', aspecto='emprego', coeficiente='Oferta de emprego', valor='-1')])
    ga = pd.DataFrame(columns=['protocolo', 'versao', 'aspecto', 'coeficiente', 'valor'])
    with pd.ExcelWriter(tmp / 'banco.xlsx') as w:
        for n, d in [('relatorios', rel), ('econ_detalhe', econ), ('grade_social', gs), ('grade_ambiental', ga)]:
            d.to_excel(w, sheet_name=n, index=False)
    pd.DataFrame([dict(titulo='Feijão Carioca IPR Sabiá', responsavel='José dos Santos Neto'),
                  dict(titulo='Rota das Lavandas', responsavel='Terezinha Freire')]).to_csv(tmp / 'ind.csv', index=False)
    r, tab, quadro, pend = gerar(tmp / 'banco.xlsx', tmp / 'ind.csv', tmp / 'out')
    assert len(r) == 2, 'uma linha por protocolo (última versão) e reenvio duplicado (P3, mais antigo) descartado'
    assert tab['total'].sum() == 150, tab  # v2 de P1 (100) + P2 (50); v1 descartada
    q = quadro.set_index('coeficiente')
    assert q.loc['Geração de renda', 'na'] == 1 and q.loc['Geração de renda', 'indice_ponderado'] == 3
    assert list(pend.status) == ['preenchida', 'PENDENTE'], pend
    print('selftest OK ->', tmp / 'out')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--banco')
    ap.add_argument('--indicacoes')
    ap.add_argument('--out', default='saida_balanco')
    ap.add_argument('--total-publico', type=int)
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        selftest(Path(a.out) / '_selftest')
    else:
        gerar(a.banco, a.indicacoes, a.out, a.total_publico)
        print('ok ->', a.out)
