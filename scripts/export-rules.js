// Writes the core's rules to rulepacks/rules.json so other platforms (desktop, Android) use the same rules.
const fs = require('fs');
const path = require('path');
const U = require('../core/unpiece-core.js');
const out = {
  version: U.version,
  note: 'Generated from core/unpiece-core.js by scripts/export-rules.js. Do not edit by hand.',
  rules: U.rules,
  quasi: U.quasiRules,
  neverKeep: U.neverKeep,
  direct: U.directTypes,
  wordlists: { bip39: U.bip39, names: U.names },
  official: U.officialSigns
};
fs.writeFileSync(path.join(__dirname, '..', 'rulepacks', 'rules.json'), JSON.stringify(out, null, 2) + '\n');
console.log('rulepacks/rules.json:', out.rules.length, 'rules,', out.quasi.length, 'quasi');
