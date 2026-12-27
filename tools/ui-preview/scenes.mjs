import {prepareQuestions,publish,scanTitle,cacheTitle} from './workbench.mjs'
import {illustrations} from './illustrations.mjs'

// Scenarios use normal navigation and component state. Do not reproduce the UI here.
export const scenes={
  home:'主页与项目',guide:'使用引导',import:'导入书籍',pdf:'选择 PDF',trial:'选页试译',
  ocr:'导入后选择 OCR 工具','rescan-start':'规格检查中的重扫',rescan:'重扫指定页',handoff:'复制给其他 Agent',
  translation:'整书翻译',resume:'指定修订词表',polish:'润色校对',draft:'草稿回执',
  layout:'排版',epub:'EPUB 模板预览',print:'PDF 模板预览',tex:'LaTeX 模板预览',cover:'封面图库',
  checks:'规格检查',rules:'展开标点细项',specs:'EPUB 格式与注释',mathbook:'数译书籍模板',matharticle:'数译文章模板',
  reflow:'独立排版','reflow-checks':'排版规格检查','local-font':'本机字体',
  marxism:'马克思主义一级领域',
  'name-help':'人名写法说明','pronoun-help':'代词写法说明','marks-help':'标点模式说明',
  history:'历史版本',terms:'术语表',edit:'未保存的手改',
  waiting:'等待答复',partial:'答复待补齐',ready:'答复可载入','term-diff':'译名第二轮对照',
  review:'批注 PDF',weread:'微信读书',zotero:'Zotero 本机文库',feedback:'审校列表','review-diff':'译文第二轮对照',
  visuals:'图片与公式',issues:'可疑内容',formula:'手改公式',redraw:'选图重绘与改写',contrast:'前后对比',redo:'打回重做',
}
export function setup(scene,b){
  if(scene==='resume')publish(b)
  if(['waiting','partial','ready','term-diff','review-diff'].includes(scene)){
    prepareQuestions(b,scene!=='review-diff')
    if(scene!=='waiting')b.reply(scene==='partial'?1:2)
  }
  if(scene==='trial')return {pdfState:'ready'}
  if(['ocr','rescan-start','rescan'].includes(scene))return {pdfState:'ready',after(q,job){
    if(q.type==='publication.v1'&&job.inspection){
      job.inspection.engines=[{id:'paddleocr',label:'PaddleOCR · 中文'},{id:'tesseract',label:'Tesseract · 简体中文＋英文'}]
      job.inspection.ocrAvailable=true
    }
  }}
  if(scene==='home'||scene==='guide')return {pdfState:'running',indexed:true}
  return {}
}

export async function navigate(scene,u,book){
  const {page,button,label,click,openBook}=u
  const find=selector=>page.locator(selector).first()
  const project=text=>page.locator('.q-projects button').filter({hasText:text}).first()
  await button('初始化').waitFor()
  if(scene==='home'||scene==='guide'){
    await project(cacheTitle).waitFor()
    if(scene==='guide')await click('使用引导')
    return
  }
  if(scene==='import'||scene==='pdf'){
    await click('翻译')
    await button('导入 PDF').waitFor()
    if(scene==='pdf'){await click('导入 PDF');await button('选择 PDF').waitFor()}
    return
  }
  if(['ocr','rescan-start','rescan'].includes(scene)){
    await project(scanTitle).click()
    await label('本地识别器').waitFor()
    if(scene==='ocr')return
    await click('规格检查')
    if(scene==='rescan-start')return
    await click('重新扫描')
    await label('本地识别器').selectOption('tesseract')
    await label('页码范围').fill('2, 5–7')
    await button('开始重扫 · 4 页').waitFor()
    return
  }
  if(scene==='trial'){
    await project(scanTitle).click()
    await label('翻译任务').selectOption('trial')
    await button('试译并排版').waitFor()
    return
  }
  await openBook()
  if(scene==='marxism'){
    await click('术语表')
    await label('词表来源').selectOption('marxism')
    await label('一级领域').selectOption('marxism.politics')
    await label('搜索术语').fill('Aufhebung')
    await page.locator('.q-row-toggle').filter({hasText:'废除'}).first().waitFor()
    return '.q-tools-row'
  }
  if(scene==='reflow'){
    await button('输出为 EPUB').waitFor()
    return
  }
  if(scene==='reflow-checks'||scene.endsWith('-help')){
    await click('规格检查')
    const names=scene==='name-help'||scene==='pronoun-help'
    await label(names?'展开人名与术语':'展开标点与空格').click()
    if(scene!=='reflow-checks'){
      await click((names?(scene==='name-help'?'人名写法':'代词写法'):'标点模式')+'说明')
      await page.locator('.q-check-info').waitFor()
    }
    return '.q-rule details[open]'
  }
  if(scene==='translation')return
  if(scene==='resume'||scene==='polish'){
    await label('翻译任务').selectOption(scene)
    if(scene==='resume')await page.getByText('已绑定人工修订词表',{exact:true}).waitFor()
    return
  }
  if(scene==='handoff'){
    await u.chat.fill('已保留的草稿')
    await click('生成翻译提示词')
    await button('复制给其他 Agent').waitFor()
    return '.q-draft-result'
  }
  if(scene==='draft'){
    await click('生成翻译提示词')
    await page.getByText(/已填入当前会话/).waitFor()
    return '.q-expectation'
  }
  if(scene==='history'){
    await click('历史版本')
    await label('搜索历史版本').waitFor()
    await button('刷新').waitFor()
    return
  }
  if(['layout','local-font','epub','print','tex','cover','mathbook','matharticle'].includes(scene)){
    await click('排版')
    await button('选用此稿').waitFor()
    if(scene==='layout')return
    if(scene==='cover'){
      await find('summary:has-text("封面")').click()
      await find('.q-covers img').waitFor()
      await button('刷新封面').waitFor()
      return '.q-gallery'
    }
    if(scene!=='epub')await click(scene==='tex'?'LaTeX':'PDF')
    if(scene==='mathbook'||scene==='matharticle'){
      await label('排版模板').selectOption('mathtranslations')
      await label('文档类型').selectOption(scene==='matharticle'?'article':'book')
      await page.getByAltText('数译 MathTranslations').evaluate(img=>img.decode())
    }
    await find('summary:has-text("模板预览与微调")').click()
    await label('正文字体').waitFor()
    if(scene==='local-font'){
      await label('正文字体').selectOption('local')
      await label('手动填写字体族名').fill('思源宋体 CN')
      await click('使用')
    }
    return '.q-preview'
  }
  if(scene==='checks'||scene==='rules'||scene==='specs'){
    await click('规格检查')
    await label('展开标点与空格').waitFor()
    if(scene==='rules'){
      await label('展开标点与空格').click()
      return '.q-rule details[open]'
    }
    if(scene==='specs'){
      await click('清空选择')
      await label('展开注释与回链').click()
      await label('检查注释位置').check()
      await label('注释位置').selectOption('chapter')
      await label('检查注号样式').check()
      await label('注号样式').selectOption('bracket')
      await label('展开EPUB 格式').click()
      await label('EPUB 格式').check()
      await label('公式格式').selectOption('png')
      await label('目录格式').selectOption('ncx')
      return '.q-rules'
    }
    return
  }
  if(['visuals','issues','formula','redraw','contrast','redo'].includes(scene)){
    const sample=await illustrations(book,page)
    await click('图片与公式')
    await label('图文底稿').selectOption(sample.key)
    await page.locator('[data-visual-id="img-0001"]').waitFor()
    if(scene==='issues')await click('可疑内容')
    if(scene==='formula'){
      await page.locator('[data-visual-id="eq-0002"]').getByRole('button',{name:'编辑公式'}).click()
      await label('公式语法').selectOption('typst')
      await label('公式源码').fill('T = 2 pi sqrt(frac(l,g))')
      await page.getByRole('img',{name:'编辑效果'}).waitFor()
    }
    if(['redraw','contrast','redo'].includes(scene)){
      await label('选择 img-0001').check()
      await label('修改要求 img-0001').fill('保留曲线和刻度，将坐标轴与图注译为中文。')
      await label('选择 eq-0002').check()
      if(scene!=='redraw'){
        await click('生成重绘与改写提示词')
        await button('读取本轮结果').waitFor()
        await sample.reply()
        await click('读取本轮结果')
        await page.locator('.v-compare').first().waitFor()
        if(scene==='redo'){
          await button('打回重做').first().click()
          await label('打回意见 img-0001').fill('横轴仍是英文，请将 Time (h) 改成「时间（时）」。')
        }
      }
    }
    if(!['formula','issues'].includes(scene))await page.locator('.q-visual .q-thumb img').first().waitFor()
    return
  }
  const review=['review','feedback','review-diff','weread','zotero'].includes(scene)
  if(review){
    await click('审校')
    await label('审校来源').waitFor()
    if(scene==='review'){
      await button('查看审校建议').getByText(/份/).waitFor()
      return
    }
    if(scene==='weread'||scene==='zotero'){
      await label('审校来源').selectOption(scene)
      if(scene==='weread')await click('让会话读取')
      return '.q-review-panel'
    }
    await click('查看审校建议')
  }else await click('术语表')
  await label(review?'搜索审校建议':'搜索术语').waitFor()
  await find('.q-round-tools:enabled').waitFor()
  if(scene==='terms'||scene==='feedback')return
  if(scene==='waiting'){await page.getByText(/等待会话写入/).waitFor();return}
  if(scene==='partial'){await button('生成差量补全提示词').waitFor();return}
  if(scene==='ready'){await button('载入第 2 轮答复').waitFor();return}
  if(scene.endsWith('-diff')){
    await click('载入第 2 轮答复')
    await page.getByText('第 2 轮',{exact:true}).waitFor()
  }
  await find('button.q-row-toggle').click()
  if(scene==='edit'){
    await click('手动改译名')
    await label('我的译名').fill('灰岬')
    await click('采用译名')
    await button('保存当前手改').waitFor()
    return '.q-dirty-guard'
  }
  await find('.q-reply').waitFor()
  return '.q-reply'
}
