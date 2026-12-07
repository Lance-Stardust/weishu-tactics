import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const source = join(root, 'src');
const pages = join(root, 'dist', 'pages');
const read = file => readFileSync(join(source, file), 'utf8');
const template = read('index.html');
const scriptPattern = /  <script defer src="([\w-]+\.js)"><\/script>\r?\n/g;
const stylePattern = /  <link rel="stylesheet" href="([\w-]+\.css)">/g;
const styles = [...template.matchAll(stylePattern)].map(([, file]) => file);
const scripts = [...template.matchAll(scriptPattern)].map(([, file]) => file);
const solver = ['demo-data.js', 'pool.js', 'rules.js', 'engine.js', 'routes.js'];
const privateSolver = new Set(['engine.js', 'routes.js']);

mkdirSync(pages, { recursive: true });
const offline = template.replace(stylePattern, (_, file) => `<style>\n${read(file)}\n</style>`)
  .replace(scriptPattern, '')
  .replace('</body>', () => `${scripts.map(file => `<script>\n${read(file).replace(/<\/script/gi, '<\\/script')}\n</script>`).join('\n')}\n</body>`);
writeFileSync(join(root, 'dist', 'offline.html'), offline);

for (const file of [...styles, ...scripts.filter(file => !privateSolver.has(file))]) {
  copyFileSync(join(source, file), join(pages, file));
}
const worker = readFileSync(join(root, 'server', 'worker.mjs'), 'utf8');
writeFileSync(join(pages, '_worker.js'), ['const window = Object.create(null);', ...solver.map(read), worker].join('\n'));
copyFileSync(join(root, 'server', 'cloud.js'), join(pages, 'cloud.js'));
writeFileSync(join(pages, 'index.html'), template.replace(scriptPattern, (line, file) => {
  if (privateSolver.has(file)) return '';
  if (file === 'app.js') return `  <script defer src="cloud.js"></script>\n${line}`;
  return line;
}));
writeFileSync(join(pages, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/solve', '/_worker.js', '/_worker.js/*'], exclude: [] }, null, 2) + '\n');
console.log('dist/offline.html · dist/pages/');
