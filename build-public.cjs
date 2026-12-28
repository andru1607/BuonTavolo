'use strict';
const fs = require('node:fs');
const path = require('node:path');
const publicFiles = Object.freeze([
  "index.html",
  "account.html",
  "account.js",
  "auth-feedback.js",
  "business.html",
  "business.css",
  "business.js",
  "cinema.css",
  "cinema.js",
  "client-export.js",
  "config.js",
  "demo.html",
  "demo-design-v2.css",
  "design-v2.css",
  "gd-web-analytics.js",
  "guida-ristoranti.html",
  "install.css",
  "install.js",
  "manifest.webmanifest",
  "official.css",
  "official.js",
  "personalize-v79.css",
  "preview-catalog.json",
  "qr-core.js",
  "robots.txt",
  "scopri.html",
  "signature-refined.css",
  "signature.css",
  "sitemap.xml",
  "sw.js",
  "theme-v77.css",
  "turnstile.js",
  "ux-v78.css",
  "v710-visits.js",
  "v76-onboarding.css",
  "v76-onboarding.js",
  "v79-boot.js",
  "v79-customize.js",
  "visit-core-v710.js",
  "visits-v710.css",
  "welcome-entry.css",
  "icons/cinema-table.jpg",
  "icons/editions/italia-icons-arena-night-minimal.jpg",
  "icons/editions/italia-icons-golden-brew-minimal.jpg",
  "icons/editions/italia-icons-italian-rush-minimal.jpg",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon.svg",
  "icons/mark-light.svg",
  "icons/mark.svg",
  "icons/motion-food.jpg",
  "icons/welcome-restaurant.webp",
  "studio/icon.svg",
  "studio/index.html",
  "studio/manifest.webmanifest",
  "studio/studio.js",
  "studio/style.css"
]);
const allowedApi = ['moderation-guide.js'];
function assertRegular(root, relative) {
  let current = root;
  for (const component of relative.split('/')) {
    if (!component || component === '.' || component === '..') throw new Error('Invalid public path');
    current = path.join(current, component);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error('Unexpected symlink: ' + relative);
  }
  if (!fs.statSync(current).isFile()) throw new Error('Not a regular file: ' + relative);
  return current;
}
function stage(root, output) {
  // A new API file must be reviewed before it can become a Vercel Function.
  const apiEntries = fs.readdirSync(path.join(root, 'api')).sort();
  if (JSON.stringify(apiEntries) !== JSON.stringify(allowedApi)) throw new Error('Unapproved API input');
  for (const file of allowedApi) assertRegular(root, 'api/' + file);
  for (const file of publicFiles) assertRegular(root, file);
  fs.mkdirSync(output, { recursive: false });
  for (const file of publicFiles) {
    const target = path.join(output, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(assertRegular(root, file), target, fs.constants.COPYFILE_EXCL);
  }
}
if (require.main === module) {
  stage(__dirname, path.join(__dirname, 'dist'));
  console.log('GoodDiner public output: ' + publicFiles.length + ' explicit static assets');
}
module.exports = { stage, publicFiles, allowedApi };
