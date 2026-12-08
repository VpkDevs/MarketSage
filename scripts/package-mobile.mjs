#!/usr/bin/env node
/**
 * Builds and packages the standalone Mobile Web App (PWA) bundle in `mobile-dist/`
 * into `release/marketsage-mobile-app-v<version>.zip` + `.sha256`, plus a
 * self-contained offline-openable Android preview HTML at
 * `release/marketsage-mobile-preview.html`.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildDeterministicZip } from './package-extension.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const MOBILE_DIST = path.join(ROOT_DIR, 'mobile-dist');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');

function walkFiles(dir, baseDir = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

function main() {
  const skipBuild = process.argv.includes('--skip-build');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));

  if (!skipBuild) {
    console.log('Running production mobile PWA build (npm run build:mobile)...');
    execSync('npm run build:mobile', { cwd: ROOT_DIR, stdio: 'inherit' });
  }

  const requiredFiles = [
    'index.html',
    'mobile.js',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon128.png',
    'icons/icon192.png',
    'icons/icon512.png'
  ];

  for (const rel of requiredFiles) {
    const full = path.join(MOBILE_DIST, rel);
    if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
      throw new Error(`Missing or empty required mobile bundle file: ${rel}`);
    }
  }

  const entries = walkFiles(MOBILE_DIST).filter(f => !f.endsWith('.map') && !f.endsWith('.LICENSE.txt'));
  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  const zipName = `marketsage-mobile-app-v${pkg.version}.zip`;
  const zipPath = path.join(RELEASE_DIR, zipName);
  const zipBuf = buildDeterministicZip(MOBILE_DIST, entries);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

  fs.writeFileSync(zipPath, zipBuf);
  fs.writeFileSync(path.join(RELEASE_DIR, `${zipName}.sha256`), `${sha256}  ${zipName}\n`, 'utf8');

  // Also emit a self-contained single-file mobile preview HTML for instant phone opening
  const bundleJs = fs
    .readFileSync(path.join(MOBILE_DIST, 'mobile.js'), 'utf8')
    .replace(/<\/script>/gi, '<\\/script>');
  const standaloneHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#143628">
  <meta name="color-scheme" content="light">
  <title>MarketSage Mobile App v${pkg.version}</title>
</head>
<body style="margin:0;padding:0;background:#f7f5f0;">
  <div id="root"></div>
  <script>${bundleJs}</script>
</body>
</html>
`;
  const previewPath = path.join(RELEASE_DIR, 'marketsage-mobile-preview.html');
  fs.writeFileSync(previewPath, standaloneHtml, 'utf8');

  console.log(`Packaged ${zipName}:`);
  console.log(`  Files:   ${entries.length}`);
  console.log(`  Size:    ${zipBuf.length} bytes (${(zipBuf.length / 1024).toFixed(2)} KiB)`);
  console.log(`  SHA-256: ${sha256}`);
  console.log(`  Preview: ${previewPath} (${(Buffer.byteLength(standaloneHtml) / 1024).toFixed(2)} KiB)`);
}

main();
