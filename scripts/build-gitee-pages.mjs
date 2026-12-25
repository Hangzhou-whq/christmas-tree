import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const repoName = process.env.SITE_REPO_NAME || process.env.GITEE_REPO_NAME || 'christmas-tree';
const base = `/${repoName.replace(/^\/|\/$/g, '')}/`;

process.chdir(root);
console.log(`Building for Gitee Pages, base = ${base}`);

execSync(`npx vite build --base=${base}`, { stdio: 'inherit', shell: true });

const docsDir = path.join(root, 'docs');
rmSync(docsDir, { recursive: true, force: true });
mkdirSync(docsDir, { recursive: true });
cpSync(path.join(root, 'dist'), docsDir, { recursive: true });

// GitHub Pages：未知路径会返回 404.html，复制 index 才能让 /christmas-tree/wang 等 SPA 路由生效
const indexHtml = path.join(docsDir, 'index.html');
cpSync(indexHtml, path.join(docsDir, '404.html'));
writeFileSync(path.join(docsDir, '.nojekyll'), '');

console.log('\nDone. Static files are in /docs (includes 404.html for SPA routes)');
console.log(`After enabling Gitee Pages (branch: main, directory: /docs), visit:`);
console.log(`  https://<你的Gitee用户名>.gitee.io/${repoName}/`);