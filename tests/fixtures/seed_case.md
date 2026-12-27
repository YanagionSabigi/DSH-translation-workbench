# G1短样例原料（合成，非真实OCR）

用途：供FIXTURE-01转为已冻结契约的样例。下面的P1等是阅读标签，正式永久ID由fixture构造时分配并固定，不从文字或位置计算。

## P1

A group need not be abelian. The value 1.25 is a decimal. For a syntax example, keep https://example.org/a.b unchanged.

## P2

The protected expression is ⟦AT:math:m01⟧. This formula marker is followed by a footnote marker ⟦AT:footnote:n01⟧.

## P3

First occurrence: This sentence occurs twice. The symbols α and 🙂 test character offsets.

## P4

Second occurrence: This sentence occurs twice. An annotation on this occurrence must not move to P3.

## P5

This paragraph starts before a figure marker ⟦AT:figure:f01⟧ and continues after it. The whole paragraph must remain one paragraph when the figure is placed after it.

## 结构资源与小词表

- m01：独立数学节点，示例表达式 `f(x)=x^2+1`。
- n01：脚注内容 `A note whose source and backlink must remain traceable.`
- f01：合成图与题注 `Figure 1. Synthetic fixture.`，由FIXTURE-01制作并固定asset ID。
- 小词表候选：group→群、abelian→交换的；用于术语提案演示，明确领域与状态，未批准不进入正式词表。
- demo-v1：人名保留源文；只对已标为普通中文正文的文字演示明确标点映射；公式、引用、URL、小数和代码保持。此规则不等于附件D/full。

## 需要生成的反例

缺一个segment ID；同ID重复但内容不同；未知ID；丢m01标记；重复apply；批准后改稿；取消后旧epoch晚到；两个相同句子的锚点；两个合作者同目标不同决定。

合成样例只验证机制。G2需要另选10–20页真实扫描章，含公式、脚注、图注和跨页段；不得把本文件导出成PDF后就声称真实OCR质量已验证。
