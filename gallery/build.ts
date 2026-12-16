import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Stage only the explicit public snapshot. The site never reads the private store.
type Work = {slug:string;title:string;intro:string;body:string;cover:string;demo:string;source:string;publishedAt:string}
function publicWork(item:Work) {
  const { slug, title, intro, body, cover, demo, source, publishedAt } = item
  if (typeof slug !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/.test(slug)) {
    throw new Error('作品网址标识无效')
  }
  if (typeof cover !== 'string' || !/^\/(art\/[0-5]\.svg|art\/atlas\/[0-5]-[01]\.webp|media\/[a-zA-Z0-9_-]+\.(webp|avif|jpe?g|png))$/.test(cover)) {
    throw new Error('封面必须是选定的公开图片')
  }
  if (typeof title !== 'string' || typeof intro !== 'string' || (body && typeof body !== 'string')) {
    throw new Error('作品内容格式无效')
  }
  for (const link of [demo, source]) {
    if (!link) continue
    const url = new URL(link)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('请检查作品外链')
    }
  }
  return { slug, title, intro, body: body || '', cover, demo: demo || '', source: source || '',
    publishedAt: new Date(publishedAt).toISOString() }
}

if (!process.argv[2]) throw new Error('请指定发布暂存目录')
const stage = resolve(process.argv[2])
const snapshot = (JSON.parse(await readFile(join(stage, 'works.json'), 'utf8')) as Work[]).map(publicWork)
if (new Set(snapshot.map(work => work.slug.toLowerCase())).size !== snapshot.length) {
  throw new Error('作品网址重复，请更换网址标识')
}

// An independent Astro project keeps caches out of the app image and old releases.
const scratch = await mkdtemp(join(stage, '.site-'))
const modules = fileURLToPath(new URL('../node_modules/', import.meta.url))
const outDir = join(scratch, 'dist')
const originalCwd = process.cwd()
try {
  await mkdir(join(scratch, 'src'))
  await cp(fileURLToPath(new URL('./src/', import.meta.url)), join(scratch, 'src'), { recursive: true })
  await writeFile(join(scratch, 'src', 'works.json'), JSON.stringify(snapshot))
  await symlink(modules, join(scratch, 'node_modules'), 'junction')
  // Astro prerendering can use a CWD-relative .astro directory. Keep that under
  // the disposable project too, even when the application root is read-only.
  process.chdir(scratch)
  process.env.ASTRO_TELEMETRY_DISABLED = '1'
  const { build } = await import('astro')
  await build({
    root: scratch,
    output: 'static',
    outDir,
    trailingSlash: 'always',
    cacheDir: join(scratch, '.cache'),
    build: { format: 'directory', inlineStylesheets: 'always' },
    vite: { cacheDir: join(scratch, '.vite'), build: { sourcemap: false } },
    devToolbar: { enabled: false },
    compressHTML: false,
    logLevel: 'error',
  })
  await Promise.all(['index.html', ...snapshot.map(work => 'works/' + work.slug + '/index.html')].map(async file => {
    const html = await readFile(join(outDir, file), 'utf8')
    if (!html.includes('</html>')) throw new Error('作品页面构建不完整')
  }))
  await rename(outDir, join(stage, 'dist'))
} finally {
  process.chdir(originalCwd)
  // On Windows esbuild may keep its working directory open until process exit.
  // The caller also removes the entire temporary stage after the CLI exits.
  await rm(scratch, { recursive: true, force: true }).catch(error => {
    if (error.code !== 'EBUSY') throw error
  })
}
