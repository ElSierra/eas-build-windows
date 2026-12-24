// Windows version of the `set-env NAME VALUE` helper that EAS gives to build hooks.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const [name, value] = process.argv.slice(2);
const directory = process.env.__EAS_BUILD_ENVS_DIR;
if (!directory) {
  console.error('Set __EAS_BUILD_ENVS_DIR');
  process.exit(1);
}
if (!name || !value) {
  console.error('Usage: set-env NAME VALUE');
  process.exit(2);
}
if (!/^\w+$/.test(name)) {
  console.error('Environment names can only contain letters, numbers and underscores');
  process.exit(1);
}
writeFileSync(join(directory, name), value);
