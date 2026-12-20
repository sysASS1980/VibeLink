'use strict';

// Сборка статического демо для GitHub Pages.
// Берёт public/index.html, public/styles.css, public/app.js и demo/demo-api.js, вшивает всё в один HTML
// (аватар владельца — data URL), чтобы страница работала на GitHub Pages без настроек и без сервера.
//
// Запуск:  node vibelink-app/demo/build-demo.cjs [папка-для-вывода]
// Без аргумента результат кладётся рядом: vibelink-app/demo/index.html.

const fs = require('node:fs');
const path = require('node:path');

const DEMO_DIR = __dirname;
const APP_DIR = path.join(DEMO_DIR, '..');
const PUB = path.join(APP_DIR, 'public');
const OUT_DIR = path.resolve(process.cwd(), process.argv[2] || DEMO_DIR);
const OUT = path.join(OUT_DIR, 'index.html');

function readPub(name) { return fs.readFileSync(path.join(PUB, name), 'utf8'); }
function dataUrl(file, mime) { return 'data:' + mime + ';base64,' + fs.readFileSync(path.join(PUB, file)).toString('base64'); }
function safeScript(js) { return js.replace(/<\/script/gi, '<\\/script'); }

const css = readPub('styles.css');
const appJs = readPub('app.js');
const demoJs = fs.readFileSync(path.join(DEMO_DIR, 'demo-api.js'), 'utf8');
const avatar = dataUrl('owner-avatar.jpg', 'image/jpeg');
const favicon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%232b5fa5'/%3E%3Cpath d='M14 16L32 48L50 16' fill='none' stroke='%23fff' stroke-width='9' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

let html = readPub('index.html');
html = html.replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="' + favicon + '">');
html = html.replace('<title>VibeLink — соцсеть · создатель Егор Лебедев</title>', '<title>VibeLink — демо · создатель Егор Лебедев</title>');
html = html.replace(/<link rel="stylesheet" href="styles\.css">/, function () { return '<style>\n' + css.replace(/<\/style/gi, '<\\/style') + '\n</style>'; });
html = html.replace(/<script src="app\.js"><\/script>\s*/, function () { return ''; });

const demoInline = safeScript(demoJs.replace('"owner-avatar.jpg"', function () { return JSON.stringify(avatar); }));
const appInline = safeScript(appJs);
const inject = '<script>\n' + demoInline + '\n</script>\n<script>\n' + appInline + '\n</script>\n</body>';
if (!html.includes('</body>')) throw new Error('index.html: не найден </body>');
html = html.replace('</body>', function () { return inject; });

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');
console.log('demo built: ' + OUT + ' (' + Buffer.byteLength(html, 'utf8') + ' bytes)');
