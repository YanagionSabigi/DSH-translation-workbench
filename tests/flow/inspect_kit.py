"""Inspect actual serialized XHTML, editable TeX, and PDF baselines rather than just job status."""
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pymupdf


def verify(root):
    with ZipFile(root/'book.epub') as archive:
        chapters = [ET.fromstring(archive.read(n)) for n in archive.namelist()
                    if n.endswith('.xhtml') and b'class="chapter"' in archive.read(n)]
        assert len(chapters) == 1
        body = chapters[0]
        text = ''.join(body.itertext())
        assert all(v in text for v in ['H₂O', '2H₂O', '2H₂ + O₂ → 2H₂O', 'SO₄²⁻', 'x²', 'CO2', '2026'])
        assert all(v not in text for v in [r'\ce', r'\frac', '$', r'\['])
        assert body.find('.//{*}sup').text == body.find('.//{*}sub').text == '2'
        assert len(body.findall('.//{*}img')) == 1
        assert len([n for n in archive.namelist() if n.startswith('EPUB/assets/math-')]) == 1
        ref = body.find(".//*[@role='doc-noteref']")
        note = body.find(".//*[@id='"+ref.get('href').split('#')[-1]+"']")
        assert note.find(".//*[@role='doc-backlink']").get('href').endswith('#'+ref.get('id'))
    with ZipFile(root/'source.zip') as archive:
        tex = archive.read('main.tex').decode()
        assert r'H\textsubscript{2}O' in tex and r'x\textsuperscript{2}' in tex
        assert r'\frac{x^2}{2}' in tex and r'\mathrm{S}\mathrm{O}_{4}^{2-}' in tex
        assert r'\ce{' not in tex and r'\includegraphics' not in tex
    with pymupdf.open(root/'book.pdf') as doc:
        assert not any(page.get_images() for page in doc)
        notes = [''.join(p.get_text().split()) for p in doc if '注释' in p.get_text()]
        assert len(notes) == 1 and '注释1右下角' in notes[0], 'stranded endnote marker'
        chars = [c for p in doc for b in p.get_text('rawdict')['blocks'] for line in b.get('lines', [])
                 for span in line['spans'] for c in span['chars'] if not c['c'].isspace()]
        text = ''.join(c['c'] for c in chars)
        at = text.index('旧稿排印对照') + len('旧稿排印对照')
        assert text[at:at+6] == 'H2O与x2', text[at:at+12]
        y = [round(c['origin'][1], 2) for c in chars[at:at+6]]
        assert y[1] > y[0] and y[5] < y[4], y
        print('PDF baseline y coordinates for H2O and x2', y[:3], y[4:], 'pages', len(doc))


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
