import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const CNAME_HOST = 'timesoup.brehon.fr';

function copyRecursive(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(full, base));
    } else {
      out.push(path.relative(base, full));
    }
  }
  return out.sort();
}

function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  copyRecursive(SRC, DIST);

  // Syntax check all JS modules in dist/js
  const jsFiles = listFiles(path.join(DIST, 'js')).filter((f) => f.endsWith('.js'));
  for (const rel of jsFiles) {
    execFileSync(process.execPath, ['--check', path.join(DIST, 'js', rel)]);
  }

  // Discover self-hosted font files for SW precache
  const fontFiles = fs.existsSync(path.join(DIST, 'fonts'))
    ? fs.readdirSync(path.join(DIST, 'fonts')).filter((f) => f.endsWith('.woff2')).sort()
    : [];

  // Compute deterministic content hash across all built files (excluding sw.js)
  const hash = crypto.createHash('sha256');
  for (const rel of listFiles(DIST)) {
    if (rel === 'sw.js') continue;
    hash.update(rel);
    hash.update(fs.readFileSync(path.join(DIST, rel)));
  }
  const shortHash = hash.digest('hex').slice(0, 12);
  const cacheVersion = `time-soup-${shortHash}`;
  const buildLabel = `${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z (${shortHash.slice(0, 6)})`;

  // Stamp build label in index.html
  const indexPath = path.join(DIST, 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');
  indexHtml = indexHtml.replaceAll('__BUILD_LABEL__', buildLabel);
  fs.writeFileSync(indexPath, indexHtml, 'utf8');

  // Stamp cache version & font list in sw.js
  const swPath = path.join(DIST, 'sw.js');
  let swCode = fs.readFileSync(swPath, 'utf8');
  const fontPrecache = fontFiles.map((f) => `'./fonts/${f}'`).join(',\n  ');
  swCode = swCode
    .replaceAll('__BUILD_CACHE_VERSION__', cacheVersion)
    .replaceAll('__FONT_PRECACHE_LIST__', fontPrecache);
  fs.writeFileSync(swPath, swCode, 'utf8');
  execFileSync(process.execPath, ['--check', swPath]);

  // Emit GitHub Pages metadata
  fs.writeFileSync(path.join(DIST, 'CNAME'), `${CNAME_HOST}\n`, 'utf8');
  fs.writeFileSync(path.join(DIST, '.nojekyll'), '', 'utf8');

  // Audit 1: Verify zero external http(s) asset URLs in HTML/CSS/manifest
  const auditFiles = [
    path.join(DIST, 'index.html'),
    path.join(DIST, 'css', 'styles.css'),
    path.join(DIST, 'fonts', 'fonts.css'),
    path.join(DIST, 'manifest.webmanifest')
  ].filter((p) => fs.existsSync(p));
  for (const file of auditFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const match = text.match(/https?:\/\/[^\s'")]+/g);
    if (match) {
      throw new Error(`External asset URL found in ${path.relative(DIST, file)}: ${match.join(', ')}`);
    }
  }

  // Audit 2: Verify every file listed in sw.js exists in dist/
  const swUrls = Array.from(swCode.matchAll(/'(\.\/[^']+)'/g), (m) => m[1]);
  for (const url of swUrls) {
    if (url === './') continue;
    const diskPath = path.join(DIST, url.slice(2));
    if (!fs.existsSync(diskPath)) {
      throw new Error(`Missing SW precache target on disk: ${url}`);
    }
  }

  console.log(`Built Time Soup -> dist/ (${cacheVersion}, ${listFiles(DIST).length} files, ${fontFiles.length} fonts)`);
}

main();
