// lead 工具：打印指定卡的 allowed_paths 与 verify，派卡前核对 prompt 与 prd 一致
import fs from 'node:fs';
const prd = JSON.parse(fs.readFileSync('prd.json', 'utf8'));
const want = process.argv.slice(2);
const cards = prd.stories.filter((c) => want.includes(c.id));
for (const c of cards) console.log(c.id, JSON.stringify(c.allowed_paths), '|', c.verify);
