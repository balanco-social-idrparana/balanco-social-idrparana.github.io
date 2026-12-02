# -*- coding: utf-8 -*-
"""Renderiza o balanço parcial (Markdown gerado por balanco_parcial.py) no papel timbrado do IDR
e converte para PDF com o Word instalado (docx2pdf).

Uso: python scripts/md_para_docx_idr.py <entrada.md> <timbrado.docx> <saida.docx>
Suporta o subconjunto de Markdown usado no relatório: #/##/###, tabelas |, listas -, **negrito**.
"""
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Cm, RGBColor

VERDE_IDR = RGBColor(0x1B, 0x5E, 0x20)


def bordas(tabela):
    tbl_pr = tabela._tbl.tblPr
    b = OxmlElement('w:tblBorders')
    for lado in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        e = OxmlElement(f'w:{lado}')
        e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), '4'); e.set(qn('w:color'), '999999')
        b.append(e)
    tbl_pr.append(b)


def sombreado(celula, cor='E8F0E9'):
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear'); shd.set(qn('w:fill'), cor)
    celula._tc.get_or_add_tcPr().append(shd)


def repetir_cabecalho(linha):
    tr_pr = linha._tr.get_or_add_trPr()
    e = OxmlElement('w:tblHeader'); e.set(qn('w:val'), 'true'); tr_pr.append(e)


def runs_md(par, texto, tamanho=None):
    """**negrito** dentro do texto."""
    for i, parte in enumerate(re.split(r'\*\*', texto)):
        if not parte:
            continue
        r = par.add_run(parte)
        r.bold = (i % 2 == 1)
        if tamanho:
            r.font.size = Pt(tamanho)


LARGURAS = {  # cm; tabela econômica (paisagem, 24,7 cm úteis) e quadro de indicadores (retrato, 16 cm)
    9: [3.0, 7.0, 2.0, 1.3, 2.3, 2.1, 2.3, 2.2, 2.4],
    7: [2.8, 6.2, 1.4, 1.4, 1.4, 1.4, 1.4],
    4: [5.5, 4.5, 2.2, 3.8],
    3: [7.0, 6.0, 3.0],
}


def secao(doc, paisagem):
    from docx.enum.section import WD_ORIENT, WD_SECTION
    s = doc.add_section(WD_SECTION.NEW_PAGE)
    w, h = (Cm(29.7), Cm(21.0)) if paisagem else (Cm(21.0), Cm(29.7))
    s.orientation = WD_ORIENT.LANDSCAPE if paisagem else WD_ORIENT.PORTRAIT
    s.page_width, s.page_height = w, h
    return s


def tabela_md(doc, linhas):
    celulas = [[c.strip() for c in l.strip().strip('|').split('|')] for l in linhas if not re.match(r'^\|?\s*:?-{2,}', l)]
    ncol = max(len(r) for r in celulas)
    t = doc.add_table(rows=len(celulas), cols=ncol)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    bordas(t)
    fonte = 8 if ncol >= 7 else 9
    if ncol in LARGURAS:
        t.autofit = False
        for linha in t.rows:
            for cel, larg in zip(linha.cells, LARGURAS[ncol]):
                cel.width = Cm(larg)
    for i, linha in enumerate(celulas):
        for j in range(ncol):
            cel = t.cell(i, j)
            cel.text = ''
            p = cel.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            txt = linha[j] if j < len(linha) else ''
            runs_md(p, txt, fonte)
            if i == 0:
                for r in p.runs:
                    r.bold = True
                sombreado(cel)
            elif re.fullmatch(r'-?[\d.,]+', txt or 'x'):
                p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    repetir_cabecalho(t.rows[0])
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def render(md_path, timbrado, saida):
    doc = Document(timbrado)
    body = doc.element.body
    for el in list(body):
        if el.tag != qn('w:sectPr'):
            body.remove(el)
    estilo = doc.styles['Normal']
    estilo.font.name = 'Calibri'; estilo.font.size = Pt(10.5)
    estilo.paragraph_format.space_after = Pt(4)
    for nome, tam in (('Heading 1', 15), ('Heading 2', 12.5), ('Heading 3', 11)):
        s = doc.styles[nome]
        s.font.name = 'Calibri'; s.font.size = Pt(tam); s.font.bold = True; s.font.color.rgb = VERDE_IDR
        s.paragraph_format.space_before = Pt(10); s.paragraph_format.space_after = Pt(4)

    linhas = Path(md_path).read_text(encoding='utf-8').splitlines()
    i = 0
    while i < len(linhas):
        l = linhas[i]
        if l.startswith('|'):
            bloco = []
            while i < len(linhas) and linhas[i].startswith('|'):
                bloco.append(linhas[i]); i += 1
            tabela_md(doc, bloco)
            continue
        if l.startswith('# '):
            p = doc.add_paragraph(l[2:], style='Heading 1'); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        elif l.startswith('## '):
            if 'Impactos econômicos por' in l:
                secao(doc, paisagem=True)   # tabela de 9 colunas cabe melhor em paisagem
            elif doc.sections[-1].page_width > doc.sections[-1].page_height:
                secao(doc, paisagem=False)
            doc.add_paragraph(l[3:], style='Heading 2')
        elif l.startswith('### '):
            doc.add_paragraph(l[4:], style='Heading 3')
        elif l.startswith('- '):
            p = doc.add_paragraph(style='List Bullet')
            p.paragraph_format.space_after = Pt(2)
            runs_md(p, l[2:])
        elif l.strip():
            p = doc.add_paragraph()
            p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            runs_md(p, l.strip())
        i += 1
    doc.save(saida)
    return saida


if __name__ == '__main__':
    md, tpl, out = sys.argv[1:4]
    render(md, tpl, out)
    from docx2pdf import convert
    convert(out, str(Path(out).with_suffix('.pdf')))
    print('ok ->', Path(out).with_suffix('.pdf'))
