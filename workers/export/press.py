"""Publish an immutable layout job. Only completed hashes are returned to DSH."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
from types import SimpleNamespace
from zipfile import ZipFile, ZIP_DEFLATED

from document import Problem, record, sha256
from owned import run_owned_process, ProcessError
from .design import (check_layout, crop_picture, cover_pixels, cover_dpi,
                     fallback_cover, find_font, PAPERS, stylesheet)
from .skill.epub_build import build, iter_assets
from .skill.support import load, save
from .typeset import asset, typeset
from .math_assets import prepare_math
from .reader import trial_reader

INSTRUCTIONS = """# 重排书稿

在安装 TeX Live 的目录环境中打开本文件所在目录，编译 main.tex 两到三次。
模板使用 XeLaTeX、xeCJK、Fandol、Libertinus、TikZ、tcolorbox 和 fancyhdr。

    xelatex -no-shell-escape -halt-on-error main.tex
    xelatex -no-shell-escape -halt-on-error main.tex

本包保留排版用的正文和图片。手工调整请在副本上进行。原始识别记录保留在工作台作业目录。
有公式源码的数学式使用 XeLaTeX 数学模式。无法识别源码的原页区域作为插图保留。普通文本中的反斜线和特殊字符按字面量处理。
"""


def _portable(work, book, design):
    folder = work/'tex'
    folder.mkdir()
    paths = []
    for chapter in book['chapters']+book.get('notes',[]):
        for block in (chapter.get('title_inline',[]),chapter['blocks']):
            for spec in iter_assets(block):
                if 'math_source' in spec:
                    continue
                name = asset(spec)
                if name not in paths:
                    path = work/name
                    if path.is_symlink() or path.parent.is_symlink() or sha256(path)!=spec['sha256']:
                        raise Problem('IMAGE', '插图已经变化，请重新导入 PDF。')
                    (folder/'media').mkdir(exist_ok=True)
                    shutil.copyfile(path,folder/name)
                    paths.append(name)
    if design['settings']['layout']['cover']=='photo':
        shutil.copyfile(work/'cover.jpg',folder/'cover.jpg')
        paths.append('cover.jpg')
    (folder/'main.tex').write_text(typeset(book,design),encoding='utf8',newline='\n')
    (folder/'README.md').write_text(INSTRUCTIONS,encoding='utf8',newline='\n')
    with ZipFile(work/'source.zip','x',compression=ZIP_DEFLATED) as package:
        for path in ['main.tex','README.md',*paths]:
            package.write(folder/path,path)
    return folder


def _compile(work, folder, stop, issues, checks):
    exe = shutil.which('xelatex')
    if not exe:
        issues.append('本机未找到 XeLaTeX，已保留可编辑源码包。')
        return False
    env = {k:v for k,v in os.environ.items() if k.upper() in {
        'WINDIR','SYSTEMROOT','SYSTEMDRIVE','PATH','PATHEXT','USERPROFILE','PROGRAMFILES',
        'PROGRAMFILES(X86)','APPDATA','LOCALAPPDATA','COMSPEC','TEMP','TMP','HOME','LANG'}}
    for key in ('TEXMFVAR','TEXMFCONFIG','TEXMFHOME'):
        place = work/key.lower()
        place.mkdir()
        env[key] = str(place)
    env.update(openin_any='p',openout_any='p',shell_escape='f')
    cmd = [exe, '-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode',
           '-file-line-error', 'main.tex']
    log_path = work/'xelatex.log'
    for step in range(3):
        try:
            result = run_owned_process(cmd,cwd=folder,env=env,log_path=log_path,
                                       timeout=150,cancel_event=stop)
        except ProcessError:
            issues.append('无法启动本机 XeLaTeX，源码包可单独编译。')
            return False
        checks['passes'] = step+1
        if stop.is_set():
            raise Problem('CANCEL', '已取消排版。')
        if result['status']!='done' or not result['cleanup_verified']:
            issues.append('XeLaTeX 编译未完成，已保留源码包。请检查宏包和字体，详细记录在本地 xelatex.log。')
            return False
        log = (folder/'main.log').read_text('utf8',errors='replace')
        if step and 'Rerun to get' not in log and 'Label(s) may have changed' not in log:
            break
    checks['missing'] = len(re.findall('Missing character:',log))
    checks['overflow'] = len(re.findall(r'Overfull \\[hv]box',log))
    if checks['missing']:
        issues.append(f"编译记录有 {checks['missing']} 处缺字，请切换字体并对照正文。")
    if checks['overflow']:
        issues.append(f"有 {checks['overflow']} 条排版溢出提示，请检查长行、图表及窄纸型。")
    if 'undefined references' in log:
        issues.append('有未解析的页码或引用，请检查 TeX 日志。')
    if not (folder/'main.pdf').is_file():
        raise Problem('COMPILE', '编译结束但未得到完整 PDF。')
    shutil.copyfile(folder/'main.pdf',work/'book.pdf')
    return True


def _inspect(work, layout, files):
    import pymupdf as pdf
    from PIL import Image
    w,h = PAPERS[layout['paper']]
    with pdf.open(work/'book.pdf') as doc:
        if not len(doc) or doc.needs_pass:
            raise Problem('PDF','无法读取排版后的 PDF。')
        for n, page in enumerate(doc):
            if (abs(page.rect.width*25.4/72-w)>.2 or abs(page.rect.height*25.4/72-h)>.2):
                raise Problem('PAPER','成品纸型与预览不一致。')
            if n>=6:
                continue
            scale = 980 / page.rect.width
            pic = page.get_pixmap(matrix=pdf.Matrix(scale,scale),alpha=False)
            name = f'preview{n+1}'
            (work/(name+'.jpg')).write_bytes(pic.tobytes('jpeg',jpg_quality=89))
            files[name] = name+'.jpg'
            if n==0 and layout['cover'] not in ('photo','none'):
                target = cover_pixels(layout['paper'],layout.get('coverOutput'))
                scale = target[0]/page.rect.width
                image=page.get_pixmap(matrix=pdf.Matrix(scale,scale),alpha=False)
                pixels=Image.frombytes('RGB',(image.width,image.height),image.samples)
                pixels.resize(target, Image.Resampling.LANCZOS).save(
                    work/'cover.jpg','JPEG',quality=95,dpi=cover_dpi(layout['paper'],target[1]))
        return len(doc)


def _epub(work, book, design, layout, issues, checks):
    if layout['cover']!='none':
        cover = work/'cover.jpg'
        if not cover.is_file():
            fallback_cover(design,cover)
        book['studio_cover']={
            'file':'cover.xhtml','role':'cover',
            'asset':{'path':'cover.jpg','sha256':sha256(cover),'id':'studio-cover','alt':design['title']+' · 封面'}}
        save(work/'book.json',book)
    font = find_font(layout['font']) if layout.get('embed') else None
    if layout.get('embed') and font is None:
        issues.append('未找到所选 Fandol 字体文件，EPUB 使用字体名称与系统回退。')
    checks['font'] = font.name if font else None
    build(SimpleNamespace(work=work,output=work/'book.epub',formula_renderer=None,allow_unreviewed=True,
                          studio_css=stylesheet(design,bool(font)),studio_font=font))
    checks['epub'] = load(work/'conversion-report.json')['checks']


def produce(work, notify, stop):
    notify('prepare')
    design = load(work/'design.json')
    book = load(work/'book.json')
    layout = check_layout(design)
    files, issues, checks = {}, [], {}
    output = design['format']
    if output not in ('epub','pdf','tex','all'):
        raise Problem('FORMAT','未选择支持的输出格式。')
    raw_sha = sha256(work/'raw.json')
    source = Path(load(work/'state.json')['source_path'])
    if raw_sha!=book['raw_sha256'] or sha256(source)!=book['source_sha256']:
        raise Problem('SOURCE','原始材料已变化，请重新选取。')
    for_epub = output in ('epub','all')
    checks['formulas'] = prepare_math(work, book, stop, images=for_epub,
                                      breakdown=checks.setdefault('epubFormulas',{}) if for_epub else None)
    if output!='epub':
        checks['nativeMath'] = checks['formulas']
        scans = [b.get('page') for c in book['chapters'] for b in c['blocks']
                 if (b['kind']=='formula' and 'math_source' not in b.get('asset',{}))
                 or b.get('asset',{}).get('alt')=='原页含公式的段落']
        checks['mathRegions'] = scans
        if scans:
            pages_text = '、'.join(map(str,dict.fromkeys(scans)))[:160]
            issues.append(f'第 {pages_text} 页有 {len(scans)} 处公式缺少可用源码，保留原图，请对照原页。')
    if checks['formulas']:
        save(work/'book.json',book)
    if layout['cover']!='none':
        checks['coverPixels']=cover_pixels(layout['paper'],layout.get('coverOutput'))
    if layout['cover']=='photo':
        if sha256(work/'image.bin')!=design['cover']['sha256']:
            raise Problem('IMAGE','封面图与选择时不一致。')
        try:
            checks['crop'] = crop_picture(work/'image.bin',work/'cover.jpg',layout['paper'],
                                          design['cover']['crop'],layout.get('coverOutput'))
        except ValueError as exc:
            raise Problem('IMAGE','图片损坏、超过 4000 万像素或为动图，请选择静态 JPG、PNG 或 WebP。') from exc
        if min(checks['crop']['effectiveDpi'],cover_dpi(layout['paper'],checks['coverPixels'][1])[0])<150:
            issues.append('封面有效分辨率低于 150 dpi，放大或印刷可能模糊。')
        elif checks['crop']['height'] + 1 < checks['coverPixels'][1]:
            issues.append('原图取景像素少于封面输出尺寸，已按比例放大。')
    pages = 0
    if output in ('all','pdf','tex'):
        notify('typeset')
        folder = _portable(work,book,design)
        files['tex']='source.zip'
        if output!='tex':
            notify('compile')
            if _compile(work,folder,stop,issues,checks):
                pages=_inspect(work,layout,files)
                files['pdf']='book.pdf'
    if output in ('all','epub'):
        notify('package')
        _epub(work,book,design,layout,issues,checks)
        files['epub']='book.epub'
        if book.get('structure_rules',{}).get('purpose') == 'trial':
            if trial_reader(work/'book.epub', work/'reader.html'):
                files['reader']='reader.html'
    notify('verify')
    if layout['cover']!='none' and (work/'cover.jpg').is_file():
        from PIL import Image
        with Image.open(work/'cover.jpg') as img:
            if img.size!=checks['coverPixels']:
                raise Problem('CROP','封面图片的像素尺寸与选定纸型不一致。')
        files['cover']='cover.jpg'
    if sha256(source)!=book['source_sha256'] or sha256(work/'raw.json')!=raw_sha:
        raise Problem('SOURCE','排版期间源文已变化，已停止输出。')
    # Extraction notices have page and unit links in the manuscript.
    # Keep their evidence in the local report, not as generic build failures.
    checks['sourceNotices'] = book.get('issues', [])
    if design['stats']['missing']:
        issues.append('部分人名资料不全，已保留原名。详见规则记录。')
    if design['stats']['unpaired']:
        issues.append('有未配对的引号，保留了无法确定的符号。')
    def reference(path):
        return {'size':path.stat().st_size,'sha256':sha256(path)}
    refs={key:reference(work/name) for key,name in files.items()}
    record(work/'report.json',{'version':'studio.v1','reviewed':False,'source':book['source_sha256'],
                               'raw':raw_sha,'snapshot':design['snapshot'],'format':output,
                               'settings':design['settings'],'stats':design['stats'],
                               'checks':checks,'pages':pages,'issues':issues,
                               'files':{k:v for k,v in refs.items() if not k.startswith('preview')}})
    refs['report']=reference(work/'report.json')
    notify('verify')
    return {'status':'done','files':refs,'issues':issues,'pages':pages}
