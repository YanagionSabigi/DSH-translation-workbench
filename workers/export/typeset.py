"""Produce portable, editable TeX from a typeset view. Never execute source text."""
from __future__ import annotations

import re

from .design import COLORS, FONTS, PAPERS, check_layout
from .math_tex import formula
from .plate import cover_page, escape, running
from .skill.epub_build import introduced_quote_ids


def preamble(design, layout, width, height):
    ink, accent, wash, paper, _ = COLORS[layout['palette']]
    size = layout['size']
    gap = size * layout['leading']
    font = FONTS[layout['font']][0]
    bold = 'FandolHei-Bold.otf' if layout['font'] == 'hei' else 'FandolSong-Bold.otf'
    ind = '2em' if layout['indent'] else '0pt'
    lines = [
        r'\documentclass[11pt,twoside]{article}',
        r'\usepackage{geometry}',
        rf'\geometry{{paperwidth={width}mm,paperheight={height}mm,',
        rf'    inner={width*.14:.2f}mm,outer={width*.12:.2f}mm,',
        rf'    top={height*.105:.2f}mm,bottom={height*.113:.2f}mm,',
        r'    headheight=16pt,headsep=7pt,footskip=28pt}',
        r'\usepackage{mathtools,amssymb}',
        r'\usepackage{fontspec,xeCJK,graphicx,xcolor,tikz,adjustbox}',
        r'\usepackage{fancyhdr,lastpage,longtable,array,booktabs,ragged2e}',
        r'\usepackage{tcolorbox}',
        r'\tcbuselibrary{breakable,skins}',
        r'\usepackage[unicode,hidelinks,hypertexnames=false]{hyperref}',
        r'\setmainfont{LibertinusSerif-Regular.otf}[',
        r'    BoldFont=LibertinusSerif-Bold.otf,',
        r'    ItalicFont=LibertinusSerif-Italic.otf,',
        r'    BoldItalicFont=LibertinusSerif-BoldItalic.otf]',
        r'\setsansfont{LibertinusSans-Regular.otf}[BoldFont=LibertinusSans-Bold.otf]',
        r'\setmonofont{lmmono10-regular.otf}',
        rf'\setCJKmainfont{{{font}}}[BoldFont={bold},ItalicFont=FandolKai-Regular.otf]',
        r'\setCJKsansfont{FandolHei-Regular.otf}[BoldFont=FandolHei-Bold.otf]',
        r'\setCJKmonofont{FandolFang-Regular.otf}',
        rf'\definecolor{{Ink}}{{HTML}}{{{ink}}}',
        rf'\definecolor{{Spot}}{{HTML}}{{{accent}}}',
        rf'\definecolor{{Wash}}{{HTML}}{{{wash}}}',
        rf'\definecolor{{Paper}}{{HTML}}{{{paper}}}',
        r'\setlength{\parskip}{.36em plus .1em minus .05em}',
        r'\setlength{\emergencystretch}{3em}',
        r'\setlength{\LTpre}{.55em}\setlength{\LTpost}{.55em}',
        r'\renewcommand{\arraystretch}{1.25}',
        r'\newcommand{\bodytype}{',
        rf'    \fontsize{{{size:g}}}{{{gap:.2f}}}\selectfont\setlength{{\parindent}}{{{ind}}}}}',
        r'\newtcolorbox{quotationbox}{enhanced,breakable,sharp corners,',
        r'    coltext=Ink,left=3.5mm,right=3mm,top=2mm,bottom=2mm,',
        r'    before skip=1em,after skip=1em,',
        rf'    fontupper=\fontsize{{{size*.93:.2f}}}{{{gap*.93:.2f}}}\selectfont,',
        '    '+{
            'rule': r'colback=Paper,frame hidden,borderline west={1.5pt}{0pt}{Spot}}',
            'frame': r'colback=Paper,colframe=Spot,boxrule=.6pt,arc=1mm}',
            'tint': r'colback=Wash,frame hidden,boxrule=0pt,boxsep=1.5mm,borderline west={1.5pt}{0pt}{Spot}}',
            'plain': r'colback=Paper,frame hidden,boxrule=0pt,left=5mm,right=5mm}',
        }[layout['quote']],
        r'\raggedbottom',
        r'\tracinglostchars=2',
        r'\begin{document}',
        r'\pagecolor{Paper}\color{Ink}',
        r'\pagestyle{empty}',
        cover_page(design,width,height),
        rf"\setcounter{{page}}{{{layout['start']}}}",
        running(design, layout),
        r'\bodytype',
    ]
    return lines


def asset(spec):
    path = spec['path']
    if not re.fullmatch(r'media/[a-zA-Z0-9-]+\.(?:png|jpe?g)', path):
        raise ValueError('Unsupported picture file')
    return path


def inline(parts, half, code=False):
    result = []
    for item in parts:
        if 'note' in item:
            result.append(r'\textsuperscript{'+escape(str(item.get('label','*')))+'}')
            continue
        if 'asset' in item:
            spec = item['asset']
            if 'math_source' in spec:
                src = spec.get('tex_source', spec['math_source'])
                display = (not code and item.get('display') is True)
                result.append(formula(src, display))
                continue
            height = float(spec.get('height_em', .95))
            baseline = float(spec.get('baseline_em', -.1))
            if not 0 < height <= 18 or not -18 <= baseline <= 18:
                raise ValueError('Invalid formula dimensions')
            result.append(r'\raisebox{'+f'{baseline:.5f}em'+r'}{\adjustbox{max width=\linewidth}{'
                          +r'\includegraphics[height='+f'{height:.5f}em'+']{'+asset(spec)+'}}}')
            continue
        styles = item.get('styles') or []
        literal = code or 'code' in styles
        s = escape(item.get('text', ''), half=half, wrap=True, code=literal)
        if 'bold' in styles:
            s = r'\textbf{'+s+'}'
        if 'italic' in styles:
            s = r'\textit{'+s+'}'
        if 'code' in styles:
            s = r'\texttt{'+s+'}'
        if 'sub' in styles:
            s = r'\textsubscript{'+s+'}'
        if 'sup' in styles:
            s = r'\textsuperscript{'+s+'}'
        result.append(s)
    return ''.join(result)


def table(rows, half, width):
    """Keep wide & merged tables readable by rendering one labelled row at a time."""
    def cell(c):
        return escape(c,half=half,wrap=True) if isinstance(c,str) else inline(c['inline'], half)
    data = [[cell(c) for c in row] for row in rows]
    cols = len(rows[0]) if rows else 0
    grid = (1 <= cols <= (3 if width > 130 else 2) and
            all(len(r)==cols for r in rows) and
            all(isinstance(c,str) or (c.get('colspan',1)==1 and c.get('rowspan',1)==1)
                for r in rows for c in r) and
            all(len(s)<100 for row in data for s in row))
    yield r'\begingroup\small\setlength{\parindent}{0pt}'
    if grid:
        yield r'\setlength{\tabcolsep}{3pt}'
        yield r'\begin{longtable}{@{}*{'+str(cols)+r'}{>{\RaggedRight\arraybackslash}p{'
        yield '    '+f'{.925/cols:.5f}'+r'\linewidth}}@{}}'
        yield r'    \toprule'
        for n, row in enumerate(data):
            yield '    '+' & '.join('{'+s+'}' for s in row)+r' \tabularnewline'
            if n==0:
                yield r'    \midrule'
        yield r'    \bottomrule'
        yield r'\end{longtable}'
    else:
        for n, row in enumerate(data):
            yield r'\par\noindent{\color{Spot}\rule{\linewidth}{.4pt}}\par\nobreak'
            for i, value in enumerate(row):
                if value.strip():
                    yield r'\noindent{\color{Spot}\scriptsize '+f'{n+1}.{i+1}'+r'}\enspace '+value+r'\par'
    yield r'\endgroup'


def typeset(book, design):
    layout = check_layout(design)
    width, height = PAPERS[layout['paper']]
    half = design['settings']['rules']['punctuation']=='half'
    lines = preamble(design, layout, width, height)
    for ci, chapter in enumerate(book['chapters'],1):
        title = inline(chapter.get('title_inline') or [{'text':chapter['title']}], half)
        label = escape(chapter['title'],half=half)
        if ci>1:
            lines.append(r'\clearpage')
        lines += [
            r'\markright{'+label+'}',
            r'\pdfbookmark[0]{'+label+'}{chapter'+str(ci)+'}',
            r'\noindent{\color{Spot}\sffamily\small '+f'{ci:02d}'+r'\quad\rule[.3em]{2em}{.5pt}}\par\nobreak',
            r'\noindent{\color{Ink}\bfseries\fontsize{'+str(min(30,layout['size']*1.9))+
            r'}{'+str(min(40,layout['size']*2.6))+r'}\selectfont '+title+r'\par}',
            r'\nobreak\vspace{.6em}',
        ]
        blocks = list(chapter['blocks'])
        notes = [n for n in book.get('notes',[]) if n.get('chapter') == chapter.get('id')]
        if notes:
            blocks.append({'kind':'heading','id':'notes-heading','inline':[{'text':'注释'}]})
        for n, note in enumerate(notes):
            body = note['blocks']
            label = {'text':str(note.get('label',n+1)), 'styles':['bold']}
            if body and body[0]['kind']=='paragraph' and body[0]['inline']:
                # An isolated label could stay at the foot of the preceding page.
                blocks.append({**body[0], 'inline':[label, {'text':'　'}, *body[0]['inline']]})
                blocks.extend(body[1:])
            else:
                blocks.append({'kind':'note-marker','id':'note-marker-'+str(n),'inline':[label]})
                blocks.extend(body)
        quotes = introduced_quote_ids(blocks)
        for b in blocks:
            kind = 'quote' if b['id'] in quotes else b['kind']
            segments = b['inline']
            text = inline(segments, half)
            if kind == 'heading':
                lines.extend([r'\par\addvspace{1em}\noindent{\large\bfseries\color{Spot} '+text+r'\par}',
                              r'\nobreak\smallskip'])
            elif kind == 'note-marker':
                lines.append(r'\noindent '+text+r'\par\nobreak')
            elif kind == 'verse':
                lines.append(r'\par\begingroup\small\ttfamily\raggedright')
                for item in segments:
                    for row in item.get('text','').split('\n'):
                        lines.append(r'    \noindent\strut '+escape(row,code=True,wrap=True)+r'\par')
                lines.append(r'\endgroup')
            elif kind == 'quote':
                lines.extend([r'\begin{quotationbox}', '    '+text, r'\end{quotationbox}'])
            elif kind == 'paragraph':
                lines.append(text+r'\par')
            elif kind == 'table':
                if text:
                    lines.append(r'\par\noindent{\small\bfseries '+text+r'}\par\nobreak')
                lines.extend(table(b['rows'],half,width))
            elif kind in ('image','formula','table-image'):
                spec = b['asset']
                if kind == 'formula' and 'math_source' in spec:
                    lines.append(formula(spec.get('tex_source', spec['math_source']), True, b.get('equation_label')))
                else:
                    picture = (r'\includegraphics[width=.96\linewidth,height=.76\textheight,keepaspectratio]{'
                               +asset(spec)+'}')
                    lines.extend([r'\begin{center}', picture, r'\end{center}'])
                if text:
                    lines.append(r'\noindent{\small '+text+r'}\par')
            else:
                raise ValueError('Unsupported block')
            lines.append('')
    lines.append(r'\end{document}')
    return '\n'.join(lines)+'\n'
