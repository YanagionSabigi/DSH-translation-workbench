"""Declarative page settings, image staging and reflowable styles."""
from __future__ import annotations

import io
import math
import os
from pathlib import Path
import shutil
import subprocess

PAPERS = {'a5': (148, 210), 'b5': (176, 250), 'a4': (210, 297),
          'pocket': (120, 180), 'reader': (160, 256)}
# ink / spot / quotation tint / paper / foil
COLORS = {'lake': ('183F3D', '14685D', 'EBF2EE', 'FFFFFF', 'D5B274'),
          'earth': ('492E26', 'A43F2B', 'F7EDE2', 'FFFBF4', 'C7734B'),
          'ocean': ('172D50', '28559C', 'E9F0FB', 'FFFFFF', '91BCE8')}
FONTS = {
    'song': ('FandolSong-Regular.otf', '"Songti SC","SimSun","Noto Serif CJK SC",serif', 'simsun.ttc'),
    'hei': ('FandolHei-Regular.otf', '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif', 'simhei.ttf'),
    'kai': ('FandolKai-Regular.otf', '"KaiTi","STKaiti","Kaiti SC",serif', 'simkai.ttf'),
    'fang': ('FandolFang-Regular.otf', '"FangSong","STFangsong",serif', 'simfang.ttf'),
}


def cover_pixels(paper, resolution=None):
    w, h = PAPERS[paper]
    if resolution is None:
        return w*10, h*10
    if resolution == 'print':
        return math.floor(w*300/25.4+.5), math.floor(h*300/25.4+.5)
    if type(resolution) is not int or not 640 <= resolution <= 4800:
        raise ValueError('Invalid cover resolution')
    return math.floor(resolution*w/h+.5), resolution


def cover_dpi(paper, height):
    dpi = round(height*25.4/PAPERS[paper][1])
    return dpi, dpi


def check_layout(design):
    layout = design['settings']['layout']
    for name, choices in (
        ('paper', PAPERS), ('palette', COLORS), ('font', FONTS),
        ('cover', ('folio', 'seal', 'orbit', 'none', 'photo')),
        ('header', ('pair', 'title', 'chapter', 'custom', 'none')),
        ('folio', ('center', 'outer', 'top', 'none')),
        ('number', ('arabic', 'dash', 'total')),
        ('quote', ('rule', 'tint', 'frame', 'plain')),
    ):
        if layout[name] not in choices:
            raise ValueError('Unknown design option')
    for key, low, high in [('size', 9, 18), ('leading', 1.25, 2.2), ('start', 1, 9999)]:
        n = layout[key]
        if type(n) not in (int, float) or not math.isfinite(n) or not low <= n <= high:
            raise ValueError('Invalid design measurement')
    if not isinstance(layout['start'], int):
        raise ValueError('Page number must be integral')
    cover_pixels(layout['paper'],layout.get('coverOutput'))
    return layout


def crop_picture(source: Path, dest: Path, paper: str, crop: dict, resolution=None):
    """Crop in EXIF-corrected image coordinates; browser uses the same formula."""
    from PIL import Image, ImageOps, UnidentifiedImageError
    width, height = cover_pixels(paper,resolution)
    trim_w, trim_h = PAPERS[paper]
    x, y, zoom = (crop[k] for k in ('x', 'y', 'zoom'))
    if not (0 <= x <= 1 and 0 <= y <= 1 and 1 <= zoom <= 4):
        raise ValueError('Invalid crop')
    try:
        with Image.open(source, formats=('JPEG', 'PNG', 'WEBP')) as im:
            if im.width * im.height > 40_000_000 or getattr(im, 'is_animated', False):
                raise ValueError('Invalid cover dimensions or animated image')
            rotated = ImageOps.exif_transpose(im)
            angle = int(crop['rotation'])
            if angle not in (0, 90, 180, 270):
                raise ValueError('Invalid rotation')
            if angle:
                rotated = rotated.rotate(-angle, expand=True)
            w, h = rotated.size
            scale = min(w/trim_w, h/trim_h) / zoom
            cw, ch = min(w, trim_w*scale), min(h, trim_h*scale)
            left, top = (w-cw)*x, (h-ch)*y
            box = (left, top, min(w, left+cw), min(h, top+ch))
            pixels = rotated.convert('RGBA').resize((width, height), Image.Resampling.LANCZOS, box=box)
            page = Image.new('RGB', (width, height), 'white')
            page.paste(pixels, mask=pixels.getchannel('A'))
            page.save(dest, 'JPEG', quality=95, subsampling=0, dpi=cover_dpi(paper, height))
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as error:
        raise ValueError('Unsupported or damaged image') from error
    return {'x': left, 'y': top, 'width': cw, 'height': ch, 'target': [width, height],
            'rotation': angle, 'zoom': zoom, 'effectiveDpi': round(25.4*scale)}


def find_font(key):
    """Only the four predefined Fandol files in the local TeX distribution."""
    executable = shutil.which('kpsewhich')
    if not executable:
        return None
    name = FONTS[key][0]
    try:
        result = subprocess.run([executable, name], capture_output=True, timeout=12,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        path = Path(os.fsdecode(result.stdout.strip()))
        if (not result.returncode and path.is_absolute() and path.name == name and
                path.parent.name == 'fandol' and path.is_file() and path.stat().st_size < 16_000_000):
            return path
    except (OSError, subprocess.TimeoutExpired):
        pass
    return None


def stylesheet(design, embedded):
    l = check_layout(design)
    ink, accent, wash, paper, _ = COLORS[l['palette']]
    family = FONTS[l['font']][1]
    face = ''
    if embedded:
        family = '"Fandol Studio",' + family
        face = '@font-face { font-family:"Fandol Studio"; src:url("Fandol.otf") format("opentype"); }'
    border = {
        'rule': f'border-left:.18em solid #{accent};',
        'frame': f'border:1px solid #{accent}; border-radius:.35em;',
        'tint': f'background-color:#{wash}; border-left:.18em solid #{accent};',
        'plain': '',
    }[l['quote']]
    return f"""{face}
body {{ font-family:{family}; font-size:{l['size']/12:.4f}em; line-height:{l['leading']};
       color:#{ink}; background-color:#{paper}; }}
h1,h2,h3 {{ color:#{accent}; font-weight:bold; }}
h1 {{ border-bottom:1px solid #{accent}; padding-bottom:.6em; }}
p {{ text-indent:{'2em' if l['indent'] else '0'}; }}
blockquote {{ font-family:inherit; color:inherit; font-size:.94em; line-height:inherit;
  margin:1.2em .5em; padding:.65em 1em; border:0; {border} }}
.verse {{ font-family:monospace; font-size:.9em; text-indent:0; }}
body.packaging-image {{ margin:0; padding:0; background-color:transparent; }}
body.packaging-image img {{ display:block; width:100%; height:auto; object-fit:contain; }}
"""


def fallback_cover(design, dest: Path):
    """Cover for an EPUB-only run. It has no TeX runtime dependency."""
    from PIL import Image, ImageDraw, ImageFont
    import pymupdf as pdf
    l = check_layout(design)
    w, h = cover_pixels(l['paper'],l.get('coverOutput'))
    look = l['cover']
    bg, fg, trim = {
        'folio': ('#183F3D', '#FFFDF5', '#D5B274'),
        'seal': ('#FFF9EE', '#472B21', '#A43F2B'),
        'orbit': ('#162D55', '#F5F9FF', '#94BEEB'),
    }[look]
    image = Image.new('RGB', (w, h), bg)
    pen = ImageDraw.Draw(image)
    path = Path(os.getenv('WINDIR', ''))/'Fonts'/FONTS[l['font']][2]
    fontdata = path.read_bytes() if path.is_file() else pdf.Font('china-s').buffer

    def label(text, x, y, size, color, lines=1):
        if not text:
            return
        for pt in range(int(w*size), 3, -2):
            font = ImageFont.truetype(io.BytesIO(fontdata), size=pt)
            rows, row = [], ''
            for char in text:
                if row and font.getlength(row+char) > .72*w:
                    rows.append(row)
                    row = ''
                row += char
            rows.append(row)
            if len(rows) <= lines:
                break
        pen.multiline_text((x*w, y*h), '\n'.join(rows), font=font, fill=color, anchor='mm',
                           align='center', spacing=int(.28*pt))
    if look == 'folio':
        for step in (.052, .063):
            pen.rectangle((step*w, step*w, w-step*w, h-step*w), outline=trim, width=2)
        for i in range(9):
            pen.arc((.15*w, (.51+i*.008)*h, .85*w, (.84+i*.008)*h), 207, 333, trim, width=2)
    elif look == 'seal':
        pen.rectangle((.07*w, .04*h, .09*w, .96*h), fill=trim)
        pen.rectangle((.455*w, .68*h, .545*w, .68*h+.09*w), outline=trim, width=6)
        label('文', .5, .68+.045*w/h, .055, trim)
    else:
        for i in range(12):
            s = w*(.17+.027*i)
            pen.ellipse((.72*w-s, .92*h-s, .72*w+s, .92*h+s), outline='#456993', width=2)
        pen.ellipse((.21*w,.74*h,.24*w,.74*h+.03*w),fill=trim)
    label(design['series'], .5, .16, .034, trim)
    label(design['title'], .5, .36, .1, fg, 3)
    label(design['subtitle'], .5, .54, .043, trim, 2)
    label(design['author'], .5, .82, .041, fg, 2)
    image.save(dest, 'JPEG', quality=94, subsampling=0, dpi=cover_dpi(l['paper'],h))
