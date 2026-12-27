"""A sandboxed reading view built from the finished trial EPUB's own spine."""
from base64 import b64encode
from html import escape
from pathlib import PurePosixPath
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile

# The only source here is our own exporter. Still rebuild the small XHTML
# subset so there are no navigations, active content, or remote resources.
TAGS = set('a b blockquote br caption code col colgroup dd div dl dt em figcaption figure '
           'h1 h2 h3 h4 h5 h6 hr i img li ol p pre q rp rt ruby s section small span strong '
           'sub sup table tbody td tfoot th thead tr u ul aside'.split())
VOID = {'br', 'col', 'hr', 'img'}
MIME = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml'}
MAX_BYTES = 20 * 1024 * 1024


def trial_reader(epub, output):
    """Return false for image-heavy books. The EPUB remains downloadable."""
    with ZipFile(epub) as z:
        opf = ET.fromstring(z.read('EPUB/package.opf'))
        hrefs = {e.get('id'): e.get('href') for e in opf.findall('.//{*}item')}
        spine = [hrefs[e.get('idref')] for e in opf.findall('.//{*}itemref')]
        chapters = {name: 'part'+str(i) for i, name in enumerate(spine)
                    if name not in ('cover.xhtml', 'contents.xhtml', 'nav.xhtml')}
        if not chapters:
            return False
        css = z.read('EPUB/book.css').decode('utf8')
        # Keep the book's font stacks. The EPUB itself carries any embedded fonts.
        css = re.sub(r'@font-face\s*\{[^}]*\}', '', css).replace('<', r'\3c ')
        used = 0

        def render(node, chapter):
            nonlocal used
            tag = node.tag.rsplit('}', 1)[-1]
            if tag not in TAGS:
                tag = 'span'
            attrs = {k: v for k, v in node.items() if k in ('class','alt','colspan','rowspan','title','lang','dir')}
            if 'id' in node.attrib:
                attrs['id'] = chapters[chapter]+'-'+node.get('id')
            if tag == 'a':
                path, _, fragment = node.get('href', '').partition('#')
                if (path or chapter) in chapters:
                    attrs['href'] = '#'+chapters[path or chapter]+('-'+fragment if fragment else '')
            if tag == 'img':
                src = node.get('src', '')
                path = PurePosixPath(src)
                mime = MIME.get(path.suffix.lower())
                if not mime or '..' in path.parts or path.is_absolute() or 'EPUB/'+src not in z.namelist():
                    return escape(node.get('alt', ''))
                used += z.getinfo('EPUB/'+src).file_size
                if used > MAX_BYTES:
                    raise OverflowError
                attrs['src'] = 'data:'+mime+';base64,'+b64encode(z.read('EPUB/'+src)).decode('ascii')
                style = node.get('style','')
                if re.fullmatch(r'(?:(?:height|width|vertical-align):\s*-?[\d.]+(?:em|px|%);?\s*)+',style):
                    attrs['style'] = style
            start = '<'+tag+''.join(' '+k+'="'+escape(v, quote=True)+'"' for k,v in attrs.items())+'>'
            if tag in VOID:
                return start
            inner = escape(node.text or '')+''.join(render(child, chapter)+escape(child.tail or '') for child in node)
            return start+inner+'</'+tag+'>'

        parts = ['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
                 '''<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">''',
                 '<meta name="viewport" content="width=device-width, initial-scale=1">',
                 '<style>',css,'\nbody{padding-block:1em 3em}body>section{max-width:42em;margin:auto}html{background:white}</style></head><body>']
        for name, prefix in chapters.items():
            used += z.getinfo('EPUB/'+name).file_size
            if used > MAX_BYTES:
                return False
            body = ET.fromstring(z.read('EPUB/'+name)).find('{*}body')
            parts.append('<section class="chapter" id="'+prefix+'">')
            try:
                parts.extend(render(child,name) for child in body)
            except OverflowError:
                return False
            parts.append('</section>')
        parts.append('</body></html>')
        output.write_text(''.join(parts),encoding='utf8')
        return True
