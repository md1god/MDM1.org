#!/usr/bin/env node
// Rebuilds pages/index.html from pages-registry.json without creating a new page.
// Used after registry repairs; the daily generator keeps the same source of truth.
const fs = require('fs');
const path = require('path');
const { generateIndexHTML } = require('./page-index');

const root = path.resolve(__dirname, '..');
process.chdir(root);

const excluded = new Set(
  fs.existsSync('data/excluded-pages.json')
    ? JSON.parse(fs.readFileSync('data/excluded-pages.json', 'utf8')).excluded.map(e => path.basename(e.path, '.html'))
    : []
);

const registry = JSON.parse(fs.readFileSync('pages-registry.json', 'utf8'));
const pages = registry.filter(e => !excluded.has(String(e.slug)));
fs.writeFileSync('pages/index.html', generateIndexHTML(pages), 'utf8');
console.log(`pages/index.html rebuilt: ${pages.length} entries`);
