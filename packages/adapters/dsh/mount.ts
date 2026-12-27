import type {ReactNode} from 'react'

export type TabProps = {scope: {sessionId: string}, visible: boolean}
export interface Tab {
  id: string
  title: string
  description: string
  icon?: (size: number) => ReactNode
  single: true
  order: number
  component: (props: TabProps) => ReactNode
}

export function mountTab(sidebar: {registerTab(tab: Tab): () => void}, component: Tab['component'], icon?: Tab['icon']) {
  return sidebar.registerTab({
    id: 'dsh-translation-workbench',
    title: '翻译工作台',
    description: '对照源文与译稿，批注并审核修订',
    icon,
    order: 42,
    single: true,
    component,
  })
}
