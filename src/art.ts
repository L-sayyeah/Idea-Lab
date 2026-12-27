// Existing projects used 0–5 and picked a composition based on the idea ID.
// Keep those values, including in historical snapshots. 6–17 pin a specific image.
const names = ['落日沙丘','暮色山脊','深空星环','星湖','青山','林间晨雾',
  '粉霞','紫色轨道','雪峰','雾蓝海岸','赤焰日食','蓝色月影']
export const presets = names.map((name,index) => ({name, art:6+index}))
export const presetLimit = 6+presets.length
export const presetArt = (art:number,id:number) => art>=0 && art<6 ? 6+art*2+id%2 : art
export const coverName = (art:number,id:number) => art<0 ? '自定义封面' : names[presetArt(art,id)-6]
export function coverPath(art:number,id:number) {
  if (art<0) return '/api/ideas/'+id+'/covers/'+(-art)
  const index = presetArt(art,id)-6
  return '/art/atlas/'+Math.floor(index/2)+'-'+index%2+'.webp'
}
