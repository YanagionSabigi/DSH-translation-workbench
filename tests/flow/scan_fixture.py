"""Generate three fictional, image-only pages for an optional manual OCR trial."""
import sys
from pathlib import Path

import pymupdf as pdf

PAGES = [
    ('天平归零', [
        '清晨，周宁把一只空玻璃瓶放到天平中央。她带着瓶塞一起称量，在记录本上写下三十克。[1]',
        '她又在空瓶里加了一点清水，塞好瓶塞再称。天平显示五十克。两次称量只有瓶里的水不同。',
        '一旁的同学伸手去拿量杯。周宁却指着两次读数说，先做一次减法，就能知道水的质量。'],
     '50 g − 30 g = 20 g',
     '她在第一栏末尾画了一条横线，准备写下第二次观察。', '[1]  空瓶的质量包括瓶塞，两次称量用的是同一只瓶塞。'),
    ('瓶壁上的水珠', [
        '午后，阳光慢慢移到瓶口。瓶壁上先出现一层薄雾，过了一会儿，雾气聚成细小的水珠。[1]',
        '周宁没有拔下瓶塞。她把整只瓶子重新放上天平，等待读数稳定。天平依然显示五十克。',
        '水从瓶底移到了瓶壁，总质量却没有改变。她把水的分子式写在记录本空白处。'],
     'H₂O',
     '一个水分子含有两个氢原子和一个氧原子。', '[1]  这些水珠附着在玻璃瓶的内壁上。'),
    ('方格纸上的记号', [
        '记录本的末页是一张方格纸。周宁把一格的边长记作 x，在格子中间画了一条对角线。[2]',
        '同桌把纸转了半圈，沿着另一条对角线又画了一道。他把这幅小图抄到了黑板上。[2]',
        '无论沿哪条对角线剪开，两个三角形都能重新拼成原来的正方形。正方形的面积写在下面。'],
     'S = x²',
     '周宁翻回草稿，发现两个相同的注号，只找到一条注释。', '[2]  记录本上的图按原尺寸绘制。'),
]


def make(path):
    font = pdf.Font('cjk')
    if path.exists():
        raise FileExistsError(path)
    with pdf.open() as src, pdf.open() as out:
        for n, (title, paragraphs, expression, tail, footnote) in enumerate(PAGES, 1):
            page = src.new_page(width=420, height=595)

            def write(x, y, text, size, face=font):
                assert all(face.has_glyph(ord(c)) for c in text), text
                assert x+face.text_length(text, fontsize=size) <= 386, text
                run = pdf.TextWriter(page.rect)
                run.append((x, y), text, font=face, fontsize=size)
                run.write_text(page)

            write(43, 36, '实验室笔记', 9.5)
            page.draw_line((43, 45), (377, 45), width=.5)
            write(43, 85, title, 19)
            y = 128
            for paragraph in paragraphs:
                line = '　　'
                for char in paragraph:
                    if font.text_length(line+char, fontsize=12) > 326 and char not in '。！？：，、]':
                        write(43, y, line, 12)
                        y += 21
                        line = ''
                    line += char
                write(43, y, line, 12)
                y += 33
            face = font if '₂' in expression else pdf.Font('tiro')
            write(210-face.text_length(expression, fontsize=16)/2, y+13, expression, 16, face)
            assert y+57 < 480
            write(43, y+57, tail, 11.8)
            page.draw_line((43, 505), (164, 505), width=.7)
            write(43, 525, footnote, 9.4)
            write(206, 563, str(n), 10)
            dest = out.new_page(width=420, height=595)
            pix = page.get_pixmap(dpi=280, colorspace=pdf.csGRAY, alpha=False)
            dest.insert_image(dest.rect, pixmap=pix)
        out.set_metadata(dict(title='实验室笔记 · 三页合成扫描件',author='FLOW-01'))
        out.save(path,deflate=True,garbage=4)
    with pdf.open(path) as doc:
        assert len(doc) == 3
        for p in doc:
            assert not p.get_text().strip() and len(p.get_images()) == 1
    print('Three pages, one grayscale image each, no text layer', path.stat().st_size)


if __name__ == '__main__':
    make(Path(sys.argv[1]))
