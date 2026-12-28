// Only visit public trees and explicitly named public root files.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../',import.meta.url));
const dirs = new Set('about admin assets books course debt desk ideas now og ola projects writing'.split(' '));
function visit(dir) {
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const file=path.join(dir,entry.name);
    if (entry.isDirectory() && dir===root && entry.name==='scripts') {
      // Let the isolated timer traverse only its own source files.
      fs.chmodSync(file,0o711);
      for(const name of ['debt-feeds.mjs','debt-update.mjs','debt-inbox.mjs','nbs.mjs']) {
        const target=path.join(file,name);
        if(fs.lstatSync(target).isFile()) fs.chmodSync(target,0o644);
      }
    } else if (entry.isDirectory() && (dir!==root || dirs.has(entry.name))) {
      fs.chmodSync(file,0o755);
      visit(file);
    } else if (entry.isFile() && (/\.(html|js|css|svg|png|jpg|jpeg|webp|ico|ttf|woff2?|xml)$/i.test(entry.name)
        || /^(robots|llms)\.txt$/.test(entry.name)
        || ([path.join(root,'debt'),path.join(root,'debt','live')].includes(dir) && /^(data|monitor)\.json$/.test(entry.name)))) {
      fs.chmodSync(file,0o644);
    }
  }
}
if (process.platform!=='win32') visit(root);
