"""A small XeLaTeX document generator. All user material is literal text."""
from __future__ import annotations

import re
import unicodedata

_ESCAPE = {
    '\\': r'\textbackslash{}', '{': r'\{', '}': r'\}', '^': r'\textasciicircum{}',
    '~': r'\textasciitilde{}', '%': r'\%', '$': r'\$', '#': r'\#', '&': r'\&',
    '_': r'\_', '<': r'\textless{}', '>': r'\textgreater{}',
    # A fixed vector glyph covers the offset fixture even with Latin fonts that lack U+1F642.
    '🙂': (r'\tikz[baseline=.08em,x=1em,y=1em]{\draw[line width=.045em] (.43,.42) circle (.38);'
           r'\fill (.30,.50) circle (.035) (.56,.50) circle (.035);'
           r'\draw[line width=.035em] (.25,.34) .. controls (.34,.19) and (.52,.19) .. (.61,.34);}' ),
}
_LONG = re.compile(r'[\x21-\x7e]{18,}')
_QUOTE = re.compile(r'''"([^"\n]+)"|(?<!\w)'([^'\n]+)'(?!\w)''')


def escape(value: str, *, half=False, wrap=False, code=False):
    """Escaping is done on characters, never on already generated commands."""
    breaks = set()
    if wrap and len(value) > 17:
        for match in _LONG.finditer(value):
            for pos in range(match.start()+1, match.end()):
                if value[pos-1] in '/-_.?&:' or (pos-match.start()) % 10 == 0:
                    breaks.add(pos)
    quotes = {}
    if half and not code:
        for match in _QUOTE.finditer(value):
            count = 2 if match[1] is not None else 1
            quotes[match.start()] = chr(96)*count
            quotes[match.end()-1] = "'"*count
    pieces = []
    for pos, char in enumerate(value):
        if pos in breaks:
            pieces.append(r'\allowbreak{}')
        if pos in quotes:
            pieces.append(quotes[pos])
        elif char in _ESCAPE:
            pieces.append(_ESCAPE[char])
        elif code and char == ' ':
            pieces.append(r'\space{}')
        elif char in '\t\n\r':
            pieces.append(' ')
        elif unicodedata.category(char) not in ('Cc', 'Cs'):
            pieces.append(char)
    return ''.join(pieces)


def dimension(text, large, width, rows):
    units = sum(1 if unicodedata.east_asian_width(c) in ('W', 'F') else .61 for c in text)
    return round(min(large, width*rows/max(1, units+rows)), 2)


def cover_page(design, width, height):
    kind = design['settings']['layout']['cover']
    if kind == 'none':
        return ''
    lines = [r'\thispagestyle{empty}', r'\begingroup', r'\noindent\null',
             r'\begin{tikzpicture}[remember picture,overlay]',
             r'    \begin{scope}[shift={(current page.south west)},'
             + f'x={width/100:g}mm,y={height/100:g}mm]']
    def add(s):
        lines.append('        '+s)
    def field(key, x, y, size, color, lines=1, style=''):
        text = design.get(key, '').strip()
        if not text:
            return
        pt = dimension(text, size*width, width*2.08, lines)
        add(r'\node[align=center,text width=.76\paperwidth,inner sep=0pt,')
        add('    text='+color+',font={'+style+rf'\fontsize{{{pt:g}}}{{{pt*1.32:.2f}}}\selectfont}}]')
        add(f'    at ({x},{y}) {{'+escape(text, wrap=True)+'};')
    def colors(background, title, mark):
        for name, value in [('Ground', background), ('Letter', title), ('Foil', mark)]:
            add(r'\definecolor{'+name+'}{HTML}{'+value+'}')
        add(r'\fill[Ground] (0,0) rectangle (100,100);')
    if kind == 'photo':
        add(r'\node[anchor=south west,inner sep=0pt] at (0,0) {')
        add(r'    \includegraphics[width=\paperwidth,height=\paperheight]{cover.jpg}};')
    elif kind == 'folio':
        colors('183F3D', 'FFFDF5', 'D5B274')
        add(r'\draw[Foil,line width=.55pt] (5,3.5) rectangle (95,96.5);')
        add(r'\draw[Foil,line width=.2pt] (6.15,4.33) rectangle (93.85,95.67);')
        add(r'\draw[Foil] (44,78) -- (56,78);')
        add(r'\fill[Foil] (62,35) circle [radius=4mm];')
        for i in range(13):
            add(rf'\draw[Ground!{10+i*4}!Foil,line width=.28pt] (12,{27-.54*i:.2f})')
            add(rf'    .. controls (32,{27-i*.43:.2f}) and (39,{41-i*.85:.2f}) .. (54,{30-.35*i:.2f})')
            add(rf'    .. controls (68,{22-.23*i:.2f}) and (78,{33-.63*i:.2f}) .. (88,{29-.48*i:.2f});')
        field('series', 50, 83, .083, 'Foil', 2)
        field('title', 50, 63, .236, 'Letter', 3, r'\bfseries')
        field('subtitle', 50, 45, .099, 'Foil', 2)
        field('author', 50, 13, .09, 'Letter', 2)
    elif kind == 'seal':
        colors('FFF9EE', '442A20', 'A43F2B')
        add(r'\fill[Foil] (7,4) rectangle (8.4,96);')
        add(r'\draw[Foil,line width=.35pt] (9.6,4) -- (9.6,96);')
        add(r'\draw[Foil,line width=.5pt] (18,76) -- (88,76);')
        add(r'\draw[Letter!28!Ground,line width=.3pt] (18,39) -- (88,39);')
        add(r'\node[draw=Foil,double=Ground,double distance=1pt,line width=.7pt,')
        add(r'    text=Foil,inner sep=5pt,font=\Large\bfseries] at (53,28) {文};')
        field('series', 53, 83, .08, 'Foil', 2)
        field('title', 53, 61, .22, 'Letter', 3, r'\bfseries')
        field('subtitle', 53, 46, .093, 'Foil', 2)
        field('author', 53, 14, .093, 'Letter', 2)
    else:
        colors('162D55', 'F6FAFF', '94BEEB')
        add(r'\clip (0,0) rectangle (100,100);')
        for i in range(12):
            add(rf'\draw[Foil!{30+i*3}!Ground,line width=.35pt] (76,3) circle [radius={width*(.16+.027*i):.3f}mm];')
        add(r'\fill[Foil] (42,15) circle [radius=2mm];')
        add(r'\fill[Letter] (63,29) circle [radius=1.1mm];')
        add(r'\draw[Foil] (14,88) -- (86,88);')
        add(r'\draw[Foil,line width=1.3pt] (14,88) -- (33,88);')
        field('series', 50, 81, .084, 'Foil', 2)
        field('title', 50, 64, .23, 'Letter', 3, r'\sffamily\bfseries')
        field('subtitle', 50, 48, .1, 'Foil', 2)
        field('author', 50, 37, .092, 'Letter', 2)
    lines.extend([r'    \end{scope}', r'\end{tikzpicture}', r'\par\endgroup', r'\clearpage'])
    return '\n'.join(lines)


def running(design, l):
    page = {'arabic': r'\thepage', 'dash': r'\textendash\enspace\thepage\enspace\textendash',
            'total': r'\thepage\,/\,\pageref*{LastPage}'}[l['number']]
    result = [r'\pagestyle{fancy}', r'\fancyhf{}']
    header = l['header']
    top = l['folio'] == 'top'
    show = header != 'none'
    result.append(r'\renewcommand{\headrulewidth}{'+('.4pt' if l['rule'] and (show or top) else '0pt')+'}')
    def place(macro, side, value, max_width='.88'):
        result.append('\\fancy'+macro+'['+side+r']{\color{Spot}\small')
        result.append(r'    \adjustbox{max width='+max_width+r'\textwidth}{\strut '+value+'}}')
    title = escape(design['title'])
    if header == 'pair' and not top:
        place('head', 'L', title, '.46')
        place('head', 'R', r'\nouppercase{\rightmark}', '.46')
    elif show:
        value = {'title': title, 'custom': escape(l['customHeader']), 'chapter': r'\nouppercase{\rightmark}',
                 'pair': title+r'\quad\textperiodcentered\quad\nouppercase{\rightmark}'}[header]
        place('head', 'LO,RE' if top else 'C', value, '.72' if top else '.94')
    if l['folio'] != 'none':
        place('head' if top else 'foot', 'C' if l['folio']=='center' else 'LE,RO', page, '.23')
    return '\n'.join(result)
