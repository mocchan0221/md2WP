const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const pictlabStyle = path.join(rootDir, 'media', 'themes', 'pictlab', 'style.css');
const pictlabTemplate = path.join(rootDir, 'media', 'themes', 'pictlab', 'template.html');

if (!fs.existsSync(pictlabStyle) || !fs.existsSync(pictlabTemplate)) {
  console.error('Error: media/themes/pictlab/{style.css,template.html} must exist to build the PictLab VSIX.');
  process.exit(1);
}

const ignorePath = path.join(rootDir, '.vscodeignore');
const originalIgnore = fs.readFileSync(ignorePath, 'utf8');
const outFile = `md2wp-pictlab-${pkg.version}.vsix`;

try {
  // Temporarily allow media/themes/pictlab/** in the packaged VSIX
  const adjustedIgnore = originalIgnore
    .split(/\r?\n/)
    .filter((line) => line.trim() !== 'media/themes/pictlab/**')
    .join('\n');
  fs.writeFileSync(ignorePath, adjustedIgnore, 'utf8');

  const vsceBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vsce.cmd' : 'vsce'
  );

  execFileSync(
    vsceBin,
    ['package', '--no-dependencies', '--allow-missing-repository', '-o', outFile],
    {
      cwd: rootDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    }
  );
} finally {
  fs.writeFileSync(ignorePath, originalIgnore, 'utf8');
}
