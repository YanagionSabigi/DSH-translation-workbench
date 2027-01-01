"""The studio consumes a frozen view. No user-supplied TeX or CSS is executed."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw
import pymupdf

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'workers'))
from export.design import crop_picture, stylesheet
from export.typeset import escape, typeset


def settings():
    return {'title': '群与对称', 'subtitle': '数学中的秩序', 'series': '随笔', 'author': '林岚',
            'format': 'all', 'settings': {
                'rules': {'punctuation': 'full'},
                'layout': {'paper': 'a5', 'font': 'song', 'size': 11.5, 'leading': 1.65, 'indent': True,
                           'palette': 'lake', 'cover': 'folio', 'header': 'custom', 'customHeader': '书名与章题',
                           'folio': 'outer', 'number': 'dash', 'start': 11, 'quote': 'frame', 'rule': True}
            }}


class Press(unittest.TestCase):
    def setUp(self):
        parent = ROOT / '.local/tmp'
        parent.mkdir(exist_ok=True, parents=True)
        folder = tempfile.TemporaryDirectory(dir=parent)
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name)

    def test_inline_scripts_survive_in_text_table_and_note_and_escape_their_content(self):
        parts = [{'text': 'H'}, {'text': '2', 'styles': ['sub']}, {'text': 'O, x'},
                 {'text': '2', 'styles': ['sup']}, {'text': 'a%}', 'styles': ['bold', 'sup']}]
        block = {'id': 'p', 'kind': 'paragraph', 'inline': parts}
        grid = {'id': 't', 'kind': 'table', 'inline': [], 'rows': [[{'inline': parts}]]}
        book = {'chapters': [{'id': 'c', 'title': '一', 'blocks': [block, grid]}],
                'notes': [{'chapter': 'c', 'label': '1', 'blocks': [{**block, 'id': 'n'}]}]}
        tex = typeset(book, settings())
        self.assertEqual(tex.count(r'H\textsubscript{2}O, x\textsuperscript{2}'), 3)
        self.assertEqual(tex.count(r'\textsuperscript{\textbf{a\%\}}}'), 3)
        self.assertRegex(tex, r'\\textbf\{1\}[^\n]*H\\textsubscript\{2\}O')

    def test_native_formula_is_a_restricted_language_including_cached_assets(self):
        from export.math_tex import formula
        from document import Problem
        self.assertEqual(formula(r'$x^2$'), r'\(x^2\)')
        self.assertEqual(formula(r'\[\frac{π}{2}\]', True), '\\[\n    \\frac{\\pi }{2}\n\\]')
        matrix=r'\begin{pmatrix}x&y\\z&0\end{pmatrix}'
        self.assertIn(matrix, formula('$$'+matrix+'$$', True))
        for gap in ['2pt', '0.5em', '2ex', '12pt']:
            spaced=r'\begin{matrix}a\\['+gap+r']b\end{matrix}'
            self.assertIn(spaced, formula('$$'+spaced+'$$', True))
        for gap in ['13pt','1.1em','2.01ex','-1pt',r'\input{x}','2pt plus 1pt','9cm','2pt%']:
            with self.subTest(gap=gap),self.assertRaises(Problem):
                formula(r'\[\begin{matrix}a\\ ['+gap+r']b\end{matrix}\]',True)
        for bad in [r'\begin{matrix}a\\*[13pt]b\end{matrix}',r'\begin{matrix}a\\ * [9cm]b\end{matrix}',
                    r'\input{x}',r'\openout1=a',r'\require{html}',r'\immediate\write18{echo}',
                    r'\csname input\endcsname',r'\end{document}',r'\begin{cases}x\end{matrix}',
                    r'^' + '^5cinput',r'\foo',r'x% hi',r'}x{',r'x$\special{evil}$',
                    r'\begin{matrix}1\\[9cm]2\end{matrix}', r'\alpha\catcode',r'x&y']:
            with self.subTest(bad=bad),self.assertRaises(Problem):
                formula(r'\['+bad+r'\]',True)
        block={'id':'f','kind':'formula','asset':{'math_source':r'\[\input{x}\]'},'inline':[]}
        with self.assertRaises(Problem):
            typeset({'chapters':[{'title':'第一章','blocks':[block]}]},settings())

    def test_indented_quotation_keeps_its_two_lines_in_one_block(self):
        from native import read_page
        with pymupdf.open() as doc:
            p = doc.new_page(width=500,height=724)
            for y,s in [(55, '在纸上写着一句话：'), (184, '正文重新开始。')]:
                p.insert_text((45,y),s,fontsize=15.6,fontname='china-s')
            p.draw_line((51,82),(51,132),width=1.6)
            p.insert_text((68,96),'“看海的时候，记下两朵浪花',fontsize=14.3,fontname='china-s')
            p.insert_text((68,124),'之间那片安静的水。”',fontsize=14.3,fontname='china-s')
            result = read_page(p)
            self.assertEqual([i.kind for i in result.blocks], ['paragraph','quote','paragraph'])
            self.assertEqual(result.blocks[1].text, '“看海的时候，记下两朵浪花之间那片安静的水。”')
            self.assertFalse(result.issues)

    def test_page_border_and_table_cell_edges_are_not_quote_markers(self):
        from native import read_page
        with pymupdf.open() as doc:
            p = doc.new_page(width=500,height=724)
            p.draw_line((35,5),(35,720))
            p.draw_line((51,100),(51,155))
            p.draw_line((51,100),(365,100))
            p.draw_line((51,155),(365,155))
            for y,x in [(55,45),(125,68),(188,45)]:
                p.insert_text((x,y),'第一行正文。',fontsize=14,fontname='china-s')
            self.assertFalse(any(b.kind=='quote' for b in read_page(p).blocks))

    def test_crop_keeps_target_pixels_pan_direction_and_aspect(self):
        im = Image.new('RGB', (900, 600), '#db3939')
        ImageDraw.Draw(im).rectangle((450, 0, 899, 599), fill='#0a7755')
        source = self.tmp / 'image.bin'
        im.save(source, format='PNG')
        for x, rotation in [(0, '0'), (1, '0'), (1, '180'), (0, '90')]:
            dest = self.tmp / (rotation + str(x) + '.jpg')
            data = crop_picture(source, dest, 'a5', {'x': x, 'y': 0, 'rotation': rotation, 'zoom': 1.1})
            self.assertLess(data['width'], 1480)
            with Image.open(dest) as preview:
                self.assertEqual(preview.size, (1480, 2100))
                r, g, b = preview.getpixel((640, 200))
                self.assertEqual(r > g, not x or rotation == '180')

    def test_adjust_pixel_size_without_changing_crop_or_physical_size(self):
        from export.design import cover_pixels
        source = self.tmp / 'image.png'
        Image.new('RGB', (900, 600), 'white').save(source)
        rects = []
        for output, expected in [(None, (1480, 2100)), ('print', (1748, 2480)), (900, (634, 900))]:
            self.assertEqual(cover_pixels('a5', output), expected)
            dest = self.tmp / f'{output}.jpg'
            box = crop_picture(source, dest, 'a5', {'x': .2, 'y': .6, 'rotation': '90', 'zoom': 1.75}, output)
            with Image.open(dest) as result:
                self.assertEqual(result.size, expected)
                self.assertLess(abs(result.info['dpi'][1]-expected[1]*25.4/210), 1)
            rects.append([box[k] for k in ('x', 'y', 'width', 'height', 'effectiveDpi')])
        self.assertEqual(rects, [rects[0]]*3)
        for invalid in [120, 4900, '300', False, 1968.65]:
            with self.assertRaises(ValueError):
                cover_pixels('a5', invalid)

    def test_pretend_image_rejected(self):
        source = self.tmp / 'image.bin'
        source.write_bytes(b'%PDF-1.7\n')
        with self.assertRaises(ValueError):
            crop_picture(source, self.tmp / 'test.jpg', 'reader', {'x': 0, 'y': 1, 'rotation': '0', 'zoom': 1})

    def test_untrusted_text_never_reaches_the_tex_scanner_as_commands(self):
        raw = r'\input{test}\end{document} $\write18{whoami}$ %&^# ~ #1'
        safe = escape(raw)
        for macro in [r'\input', r'\end', r'\write18', '^^']:
            self.assertNotIn(macro, safe)
        self.assertIn(r'\%', safe)
        self.assertIn(r'\&', safe)
        self.assertIn(r'\_', escape('a_b'))

    def test_tex_selectors_and_css(self):
        design = settings()
        book = {'chapters': [{'title': '序言', 'blocks': [
            {'id': 't1', 'kind': 'quote', 'inline': [{'text': r'\input{x} 不被执行。'}]},
        ]}]}
        s = typeset(book, design)
        self.assertIn('148mm', s)
        self.assertIn('210mm', s)
        self.assertIn('FandolSong', s)
        self.assertIn('书名与章题', s)
        self.assertIn(r'\setcounter{page}{11}', s)
        self.assertIn(r'\begin{quotationbox}', s)
        self.assertNotIn(r'\input{x}', s)
        self.assertIn('1.65', stylesheet(design, False))
        self.assertIn('border:', stylesheet(design, False))
        design['settings']['layout']['quote'] = 'tint'
        self.assertIn('colback=Wash,frame hidden,boxrule=0pt,boxsep=1.5mm,borderline west={1.5pt}{0pt}{Spot}', typeset(book, design))
        design['settings']['layout']['size'] = r'12}\input{evil}'
        with self.assertRaises(ValueError):
            typeset(book, design)
