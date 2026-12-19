import { DATABASE_URL } from '../server/config';
import { createDb } from '../server/db/client';
import { runImport, VENDOR_DIR } from '../server/import/run';

// `npm run content:import`
const db = createDb(DATABASE_URL);
try {
  const { total, counts, warnings } = await runImport(db, VENDOR_DIR);
  for (const [source, kinds] of Object.entries(counts)) console.log(source, kinds);
  for (const reason of new Set(warnings.map((w) => w.reason))) {
    const list = warnings.filter((w) => w.reason === reason);
    console.log(`\n${reason} (${list.length})`);
    for (const w of list) console.log(`  ${w.name} [${w.id}]${w.detail ? `: ${w.detail}` : ''}`);
  }
  console.log(`\n${total} entries imported, ${warnings.length} warnings`);
} finally {
  await db.$client.end();
}
