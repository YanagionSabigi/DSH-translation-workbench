"""Exercise the delivery boundary with fictional PDF pages, never a real OCR service."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "workers"))
from ocr.middle import read_bundle
from pipeline import convert


class Delivery:
    def __init__(self, archive):
        self.archive = archive

    def recognize(self, source, pages, work):
        return read_bundle(self.archive, pages, source)


class ExtractedContent(unittest.TestCase):
    def publish(self, pages, *, extract=False):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        source, archive, output = root/'sample.pdf', root/'bundle.zip', root/'sample.epub'
        entries = []
        with pdf.open() as doc:
            for i, rows in enumerate(pages):
                page = doc.new_page(width=400, height=600)
                blocks = []
                for j, (kind, text) in enumerate(rows):
                    y = .05 + j*.10
                    page.insert_text((30, 600*y+12), text)
                    blocks.append(dict(type=kind, content=[dict(type='text', content=text)],
                                       bbox=[.05, y, .95, y+.06]))
                entries.append(dict(page_idx=i, blocks=blocks))
            doc.save(source)
        with ZipFile(archive, 'w') as z:
            z.writestr('middle_json.json', json.dumps(dict(schema='docvortex.middle', schema_version='2.0',
                                                         pages=entries)))
        job = convert(source, output, root/'run', title='样章', author='', spec='all', mode='ocr',
                      recognizer=Delivery(archive), notify=lambda *a: None, extract_only=extract)
        book = json.loads((root/'run/book.json').read_text('utf-8'))
        raw = json.loads((root/'run/raw.json').read_text('utf-8'))
        return book, raw, output, job

    def test_simple_math_and_chemistry_are_text_in_epub_and_native_math_in_tex(self):
        from export.typeset import inline
        text = r'Power $x^2$ and $\ce{SO4^2-}$, CO2 2026.'
        book, _, output, _ = self.publish([[('text', text), ('equation', r'\ce{2H2 + O2 -> 2H2O}'),
                                          ('code', '$x^2$'), ('text', r'See[1]'), ('footnote', r'[1] Mass $E=mc^2$.')]])
        chapter = book['chapters'][0]
        self.assertEqual(book['extraction']['formulas'], 4)
        body, reaction = chapter['blocks'][:2]
        self.assertEqual(body['inline'][3]['asset']['math_source'], r'$\ce{SO4^2-}$')
        self.assertEqual(reaction['asset']['math_source'], r'\[\ce{2H2 + O2 -> 2H2O}\]')
        native = inline(body['inline'], False)
        self.assertIn(r'\(x^2\)', native)
        self.assertIn(r'\mathrm{S}\mathrm{O}_{4}^{2-}', native)
        self.assertNotIn(r'\ce', native)
        self.assertFalse(list((output.parent/'run').rglob('math-*.png')))
        with ZipFile(output) as z:
            self.assertFalse(any('assets/math-' in name or name.endswith('.svg') for name in z.namelist()))
            tree = ET.fromstring(z.read('EPUB/'+chapter['id']+'.xhtml'))
            text = ''.join(tree.itertext())
            self.assertIn('Power x² and SO₄²⁻, CO2 2026.', text)
            self.assertIn('Mass E=mc².', text)
            self.assertIn('$x^2$', text)  # literal code
            self.assertNotIn(r'\ce', text)
            self.assertFalse(tree.findall('.//{*}img'))
            self.assertEqual([n.text for n in tree.iter() if 'chemistry' in n.get('class', '').split()],
                             ['SO₄²⁻', '2H₂ + O₂ → 2H₂O'])
            self.assertEqual([n.text for n in tree.iter() if 'math-text' in n.get('class', '').split()],
                             ['x²', 'E=mc²'])

    def test_display_labels_survive_as_text_without_executing_tag_arguments(self):
        from export.math_tex import formula
        from document import Problem
        book, _, output, _ = self.publish([[('equation', r'\frac{3}{4}\tag{倍}'),
                                            ('equation', r'x^2\tag{2.3a}'),
                                            ('equation', r'x^2\tag*{A}'),
                                            ('equation', r'x^2')]])
        chapter = book['chapters'][0]
        blocks = chapter['blocks']
        self.assertEqual([b.get('equation_label') for b in blocks], ['(倍)', '(2.3a)', 'A', None])
        self.assertEqual(blocks[0]['asset']['math_source'], r'\[\frac{3}{4}\tag{倍}\]')
        self.assertEqual(blocks[3]['asset']['math_source'], r'\[x^2\]')
        for b in blocks[:3]:
            tex = formula(b['asset']['tex_source'], True, b['equation_label'])
            self.assertEqual(tex.count(r'\tag'), 1)
            self.assertIn(r'\tag*{' + b['equation_label'] + '}', tex)
        with ZipFile(output) as z:
            root = ET.fromstring(z.read('EPUB/'+chapter['id']+'.xhtml'))
            self.assertEqual([e.text for e in root.iter() if e.get('class') == 'equation-label'],
                             ['(倍)', '(2.3a)', 'A'])
            self.assertEqual(''.join(root.itertext()).count('x²'), 3)
        for label in [r'\input{x}', r'a}\write18{x}', '^^5c', 'x%a', 'A'*35]:
            with self.subTest(label=label), self.assertRaises(Problem):
                formula(r'\[x\]', True, label)

    def test_unrenderable_formula_reports_chapter_page_and_block(self):
        from export.math_assets import prepare_math
        from document import Problem
        bad = {'kind':'formula','page':19,'inline':[{'text':r'\[x\tag{\input{x}}\]'}]}
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(
                Problem, r'第 2 章，第 19 页，第 1 个正文块'):
            prepare_math(Path(folder),{'chapters':[{'title':'a','blocks':[]},{'title':'b','blocks':[bad]}]})

    def test_complex_fraction_keeps_its_image_but_plain_terms_on_either_side_do_not(self):
        book, _, output, _ = self.publish([[('text', r'$a^2$ and $\frac{a}{b}$ and $t$')]])
        with ZipFile(output) as z:
            tree = ET.fromstring(z.read('EPUB/'+book['chapters'][0]['id']+'.xhtml'))
            images = tree.findall('.//{*}img')
            self.assertEqual(len(images), 1)
            self.assertIn('assets/math-', images[0].get('src'))
            self.assertTrue(images[0].get('alt'))
            self.assertIn('a² and ', ''.join(tree.itertext()))

    def test_explicit_page_notes_are_reversible_and_preserve_originals(self):
        book, raw, output, _ = self.publish([
            [('text', 'One[1] and two②.'), ('footnote', '[1] First.'), ('page_footnote', '② Second.')],
            [('text', 'Third［１］.'), ('footnote', '1. Third note.')]])
        self.assertEqual(len(book['notes']), 3)
        self.assertEqual([n['blocks'][0]['inline'][0]['text'] for n in book['notes']],
                         ['First.', 'Second.', 'Third note.'])
        self.assertEqual([n['blocks'][0]['page'] for n in book['notes']], [1, 1, 2])
        self.assertEqual(raw['pages'][0]['blocks'][1]['text'], '[1] First.')
        self.assertEqual(raw['pages'][0]['blocks'][0]['text'], 'One[1] and two②.')
        self.assertEqual(book['notes'][0]['blocks'][0]['id'], raw['pages'][0]['blocks'][1]['source_id'])
        chapter = book['chapters'][0]
        self.assertEqual(len(chapter['blocks']), 2)
        self.assertEqual(len(book['page_proofs']), 2)
        with ZipFile(output) as z:
            tree = ET.fromstring(z.read('EPUB/'+chapter['id']+'.xhtml'))
            refs = tree.findall(".//*[@role='doc-noteref']")
            self.assertEqual(len(refs), 3)
            for ref in refs:
                target = tree.find(".//*[@id='"+ref.get('href').split('#')[-1]+"']")
                self.assertEqual(target.get('role'), 'note')
                self.assertTrue(target.find(".//*[@role='doc-backlink']").get('href').endswith('#'+ref.get('id')))

    def test_extraction_rejects_ambiguous_or_protected_markers_without_losing_text(self):
        pages = [
            [('text', r'A[1] B[1] C[2] and $a[3]$ or \(\mathrm{C}[4]\).'),
             ('footnote', '[1] Repeated.'), ('footnote', '[2] A.'), ('footnote', '[2] B.'),
             ('footnote', '[3] Equation.'), ('footnote', '[4] Formula.'), ('footnote', 'No label.')],
            [('text', 'Water H₂O. x². https://example.test/[5]'), ('code', 'a[6]'),
             ('footnote', '[5] URL.'), ('footnote', '[6] Code.'), ('footnote', '[2] Other page.')]]
        book, _, _, job = self.publish(pages, extract=True)
        self.assertEqual(book['notes'], [])
        self.assertEqual([b['inline'][0]['text'] for b in book['chapters'][0]['blocks']],
                         [text for rows in pages for _, text in rows])
        for number in (1, 2):
            self.assertTrue(any('脚注' in v and f'第 {number} 页' in v for v in book['issues']))
        self.assertIn('脚注', ''.join(job['issues']))

    def test_extraction_links_only_matching_chapter_and_page(self):
        book, _, _, _ = self.publish([[('text', 'Read[1] only.'), ('footnote', '[1] Keep me.'),
            ('text', 'Former[2]'), ('title', '第二章'), ('footnote', '[2] Other chapter.')]], extract=True)
        self.assertEqual(len(book['notes']), 1)
        self.assertEqual(book['notes'][0]['chapter'], book['chapters'][0]['id'])
        self.assertEqual(book['chapters'][1]['blocks'][0]['inline'][0]['text'], '[2] Other chapter.')
        self.assertEqual(book['chapters'][0]['blocks'][0]['inline'][1]['note'], book['notes'][0]['id'])
