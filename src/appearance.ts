export const styles = {
  studio: {name:'原色', art:6},
  mono: {name:'黑白', art:7},
  forest: {name:'青瓷', art:10},
  blue: {name:'蓝图', art:9}
}
export type PageStyle = keyof typeof styles
export function isPageStyle(value:unknown):value is PageStyle {
  return typeof value==='string' && Object.hasOwn(styles,value)
}
