import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {readEpub} from './epub-reader.mjs'
import {entry,evidence,withWeb,startStandaloneHost} from './host/harness.mjs'

const ocr=process.env.WORKBENCH_TEST_ENGINE
const testId='studio-'+randomUUID()
const dir=join(evidence,testId)
mkdirSync(dir,{recursive:true})
console.log('Instance',testId)
const run=script=>execFileSync('python',['-E','-P','-B','-X','utf8','-c',
  'import sys, pathlib\nroot=pathlib.Path(sys.argv[1])\n'+script,dir])
const path=name=>join(dir,name)
const digest=name=>createHash('sha256').update(readFileSync(path(name))).digest('hex')
run(`
from PIL import Image, ImageDraw
sys.path.insert(0,'tests/export')
from test_epub import fixture
import pymupdf as pdf
source=root/'江南札记.pdf'
fixture(source)
with pdf.open(source) as doc:
    p=doc[0]
    for x in [35, 175, 315]:
        p.draw_line((x, 210), (x, 290))
    for y in [210, 250, 290]:
        p.draw_line((35, y), (315, y))
    for n, word in enumerate(['名称', '高度', '石桥', '三米']):
        p.insert_text((45+140*(n%2), 237+40*(n//2)),word,fontsize=13,fontname='china-s')
    pix=pdf.Pixmap(pdf.csRGB,pdf.IRect(0,0,180,75),False)
    pix.clear_with(130)
    p.insert_image(pdf.Rect(35,325,215,400),pixmap=pix)
    doc.saveIncr()
im=Image.new('RGB',(1800,1200))
pen=ImageDraw.Draw(im)
for x in range(0,1800,10):
    for y in range(0,1200,10):
        pen.rectangle((x,y,x+9,y+9),(int(x/8),int(y/5),128))
im.save(root/'取景.png')
`)
if(ocr)run(`
import pymupdf
sys.path.insert(0,'tests/export')
from mixed import make
make(root/'混合.pdf')
with pymupdf.open(root/'江南札记.pdf') as doc,pymupdf.open(root/'混合.pdf') as scans:
    doc.insert_pdf(scans,from_page=1,to_page=1)
    doc.set_toc([[1,'河流',1],[1,'山林',2],[1,'山路',3]])
    doc.saveIncr()
`)
const hashes=['取景.png','江南札记.pdf'].map(digest)
await withWeb({port:17369,testId,startHost:startStandaloneHost},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:true})
  const click=name=>button(name).click({timeout:12000})
  const field=name=>app.getByLabel(name,{exact:true})
  const shot=name=>app.screenshot({path:path(name+'.png')})
  async function ready(name){
    await button(name).or(app.getByRole('alert')).first().waitFor({timeout:120000})
    if(await app.getByRole('alert').count())throw Error(await app.getByRole('alert').first().innerText())
  }
  async function download(name,file) {
    const [data]=await Promise.all([page.waitForEvent('download'),click(name)])
    assert.ok(data.suggestedFilename().endsWith(file.slice(file.lastIndexOf('.'))))
    await data.saveAs(path(file))
    return digest(file)
  }
  try{
    await entry(page).click()
    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await click('规则与排版')
    await field('预设方案').waitFor()
    await shot('narrow')
    await click('宽屏排版')
    await button('退出宽屏').waitFor()
    await shot('spread')
    await field('预览章节').selectOption('1')
    const formula=app.locator('.s-contents .s-equation img')
    await formula.first().waitFor()
    assert.equal(await formula.count(),2)
    await formula.evaluateAll(images=>Promise.all(images.map(img=>img.decode())))
    await shot('formula')
    await field('预览章节').selectOption('0')
    await click('规则')
    await click('半角')
    await field('引号').selectOption('corner')
    await app.locator('details.s-name summary').first().click()
    await field('中文译名 1').fill('牛顿先生')
    await app.getByPlaceholder(/例如，保留人物/).fill('人物对白保留简短句子')
    assert.match(await app.locator('.s-board').innerText(),/牛顿先生/)
    await shot('rules')
    await click('排版')
    await click('楷体')
    await field('EPUB 内嵌 Fandol 中文字体').check()
    await field('成品尺寸').selectOption('pocket')
    await field('正文字号').fill('12.5')
    await field('页眉内容').selectOption('custom')
    await field('自定义页眉').fill('海岸 · 校样')
    await field('页码位置').selectOption('outer')
    await field('页码格式').selectOption('dash')
    await field('起始页码').fill('7')
    await field('引用框').selectOption('frame')
    await shot('layout')
    await click('封面')
    await click('上传图片')
    await field('封面图片').setInputFiles(path('取景.png'))
    await click('旋转 90°')
    await field('封面缩放').fill('1.5')
    await field('水平取景').fill('0.4')
    await field('垂直取景').fill('0.6')
    const art=app.locator('.s-cropper')
    await art.scrollIntoViewIfNeeded()
    const b=await art.boundingBox()
    await page.mouse.move(b.x+b.width*.5,b.y+b.height*.45)
    await page.mouse.down()
    await page.mouse.move(b.x+b.width*.60,b.y+b.height*.35,{steps:6})
    await page.mouse.up()
    const x=Number(await field('水平取景').inputValue()),y=Number(await field('垂直取景').inputValue())
    assert.ok(x<.39 && y>.61, 'drag moves the crop')
    await field('封面分辨率').selectOption('custom')
    await field('封面长边').fill('2040')
    assert.equal(Number(await field('水平取景').inputValue()),x)
    await shot('crop')
    await click('保存预设')
    await field('预设名称').fill('海岸小本')
    await click('确认保存')
    await app.getByText(/已保存 海岸小本/).waitFor()
    await click('生成试样')
    await ready('下载 EPUB')
    await app.locator('img.s-printed').waitFor()
    await click('下一页')
    await app.getByAltText('实际 PDF 第 2 页').waitFor()
    await shot('proof')
    const hash=await download('下载 EPUB','book.epub')
    await download('下载 PDF','book.pdf')
    await download('TeX 源码','source.zip')
    await download('排版记录','report.json')
    const coverHash=await download('下载封面','jacket.jpg')
    await download('导出预设','profile.json')
    const report=JSON.parse(readFileSync(path('report.json')))
    assert.equal(report.reviewed,false)
    assert.deepEqual(JSON.parse(readFileSync(path('profile.json'))),report.settings)
    assert.equal(report.files.cover.sha256,coverHash)
    const {layout,rules}=report.settings
    assert.equal(layout.cover,'photo')
    assert.equal(layout.size,12.5)
    assert.equal(layout.font,'kai')
    assert.equal(layout.start,7)
    assert.equal(layout.quote,'frame')
    assert.equal(rules.punctuation,'half')
    assert.ok(report.stats.replaced>=2)
    await readEpub(page.context().browser(),path('book.epub'),layout,dir,'narrow-epub')
    const cut=report.checks.crop
    assert.deepEqual(cut.target,[1360,2040])
    assert.deepEqual(report.checks.coverPixels,cut.target)
    assert.ok(Math.abs(cut.x-x*400)<3 && Math.abs(cut.y-y*600)<4)
    run(`
import io,json,zipfile,pymupdf
from PIL import Image
crop=json.loads((root/'report.json').read_bytes())['checks']['crop']
with zipfile.ZipFile(root/'book.epub') as z, zipfile.ZipFile(root/'source.zip') as tex:
    jpg=z.read('EPUB/assets/studio-cover.jpg')
    assert jpg==tex.read('cover.jpg')==(root/'jacket.jpg').read_bytes()
    im=Image.open(io.BytesIO(jpg))
    assert im.size==(1360,2040)
    r,g,b=im.getpixel((680,1020))
    assert abs(r-(crop['y']+600)/8)<5 and abs(g-(800-crop['x'])/5)<5
    body=''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xhtml'))
    assert '牛顿先生' in body and '安娜' in body and '「' in body and '3.14' in body
    assert '海岸' in tex.read('main.tex').decode()
    assert 'formula-inline' in body and 'class="formula"' in body
    src=tex.read('main.tex').decode()
    assert 'media/math-' not in src and src.count(chr(92)+'(')+src.count(chr(92)+'[')==6
with pymupdf.open(root/'book.pdf') as doc:
    assert len(doc)>=3
    assert abs(doc[0].rect.width*25.4/72-120)<.12
    assert abs(doc[0].rect.height*25.4/72-180)<.12
    page=''.join(doc[1].get_text().split())
    assert '牛顿先生' in page and '海岸' in page and '7' in page, page
`)
    await click('试排记录')
    await app.locator('.s-row').first().click()
    assert.equal(await download('下载 EPUB','again.epub'),hash)
    await click('再试一版')
    await click('封面')
    assert.equal(await field('水平取景').inputValue(),String(x))
    assert.equal(await field('垂直取景').inputValue(),String(y))
    await click('退出宽屏')
    await click('返回主页')
    console.log('Local studio, crop, matching EPUB/TeX, PDF, history and unchanged sources passed')

    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await click('新建文本项目')
    await field('项目名称').fill('规则预览')
    await field('英文原文').fill('Newton looked at the tide.')
    await click('创建并打开')
    await click('预览初译任务')
    await field('本次翻译规则').selectOption({label:'海岸小本 · v1'})
    await app.getByText('查看完整提示词与输入',{exact:true}).click()
    const prompt=await app.locator('.plan pre').innerText()
    assert.ok(prompt.includes('牛顿先生')&&prompt.includes('人物对白保留简短句子')&&prompt.includes('半角标点'))
    assert.ok(!prompt.includes('夏目漱石')&&!prompt.includes('Анна'))
    assert.ok(await button('仅供预览').isDisabled())
    await shot('prompt')
    await click('取消')
    await click('试排原文')
    await field('试排正文').waitFor()
    assert.equal(await field('试排正文').inputValue(),'Newton looked at the tide.')
    if(!await button('用预设样书看规则').isVisible())await click('看预览')
    await click('用预设样书看规则')
    await field('预览章节').selectOption('1')
    await click('切回当前稿')
    if(await button('继续编辑').isVisible())await click('继续编辑')
    assert.equal(await field('试排正文').inputValue(),'Newton looked at the tide.')
    await click('返回项目')
    await click('返回主页')
    console.log('Saved preset filtered to matching names; custom input preview sent no model request')

    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await click('打开五段样例')
    await click('预览初译任务')
    await field('本次翻译规则').selectOption({label:'海岸小本 · v1'})
    await click('运行演示')
    const adopt=button('采纳为初稿')
    await adopt.nth(4).waitFor()
    const copies=await app.locator('.translation .copy').allTextContents()
    assert.equal(copies.length,5)
    assert.match(copies[0],/交换群\. 1\.25/)
    assert.ok(copies[0].includes('https://example.org/a.b'))
    for(let i=0;i<5;i++)await adopt.first().click()
    await click('试排译稿')
    assert.equal(await field('试排正文').inputValue(),copies.join('\n\n').replace('⟦AT:math:m01⟧','\\(f(x)=x^2+1\\)'))
    await click('返回项目')
    await click('阅读批注')
    await button('整段批注').first().click()
    await field('批注内容').fill('校润时使用全角，并保留数字和网址。')
    await click('提交批注')
    await click('预览校润任务')
    await field('本次翻译规则').selectOption({label:'中文书稿'})
    await app.getByText('查看完整提示词与输入',{exact:true}).click()
    assert.match(await app.locator('.plan pre').innerText(),/中文全角标点/)
    await click('运行演示')
    await button('批准并应用').first().waitFor()
    const draft=await app.locator('.diff p').allTextContents()
    assert.equal(draft[0],copies[0])
    assert.match(draft[1],/交换群。1\.25/)
    assert.equal(await button('应用已批准修改').count(),0)
    await click('阅读批注')
    assert.equal(await app.locator('.target .copy').first().textContent(),copies[0])
    await click('返回主页')
    console.log('Demo selection changed initial candidates and a separate revision; current text stayed unchanged')

    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await click('规则与排版')
    await click('从 PDF 导入 →')
    await field('中文 PDF 文件').setInputFiles(path('江南札记.pdf'))
    if(ocr)await field('本地识别器').selectOption(ocr)
    await click('开始提取')
    await ready('核对书稿')
    assert.equal(await button('下载 EPUB').count(),0)
    await click('核对书稿')
    await app.getByText(/不重复 OCR/).waitFor()
    assert.equal(await field('书名').inputValue(),'江南札记')
    await click('保存预设')
    await app.locator('input[accept*="application/json"]').setInputFiles(path('report.json'))
    await button('保存预设').waitFor()
    assert.equal(await field('预设方案').inputValue(),'local')
    await click('封面')
    assert.equal(await field('封面长边').inputValue(),'2040')
    assert.equal(await app.locator('.s-cropper').count(),0)
    await field('预设方案').selectOption('base-1')
    await click('封面')
    await field('封面分辨率').selectOption('print')
    await click('生成试样')
    await ready('下载 PDF')
    await download('下载 PDF','reflow.pdf')
    await download('下载 EPUB','reflow.epub')
    await download('TeX 源码','reflow.zip')
    run(`
import zipfile,pymupdf
import io
from PIL import Image
with zipfile.ZipFile(root/'reflow.epub') as z:
    assert Image.open(io.BytesIO(z.read('EPUB/assets/studio-cover.jpg'))).size==(1748,2480)
    body=''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xhtml'))
    assert '雾气从水面慢慢升起' in body and '竹叶落在石阶上' in body
    assert '石桥' in body and '三米' in body and '<table' in body
    if (root/'混合.pdf').exists():
        assert '流水' in body and any(n.endswith('/page-3.xhtml') for n in z.namelist())
with zipfile.ZipFile(root/'reflow.zip') as z:
    assert any(n.startswith('media/') and n.endswith('.png') for n in z.namelist())
    assert 'longtable' in z.read('main.tex').decode()
with pymupdf.open(root/'reflow.pdf') as doc:
    body=''.join(''.join(p.get_text().split()) for p in doc)
    assert '雾气从水面慢慢升起' in body and '竹叶落在石阶上' in body
    assert '石桥' in body and '三米' in body and any(p.get_images() for p in list(doc)[1:])
    if (root/'混合.pdf').exists():
        assert '流水' in body
`)
    assert.deepEqual(['取景.png','江南札记.pdf'].map(digest),hashes)
    console.log('DSH PDF → extracted book → restyled EPUB and PDF passed')
  }catch(e){
    await shot('error').catch(()=>{})
    const alerts=await app.getByRole('alert').allTextContents()
    if(alerts.length)console.log(alerts)
    throw e
  }
})
