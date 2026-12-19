import { exportHosted, HOSTED_FILE } from '../server/import/hosted';
import { VENDOR_DIR } from '../server/import/run';

// `npm run content:export-hosted`
console.log(`${exportHosted(VENDOR_DIR, HOSTED_FILE)} entries without book texts written to ${HOSTED_FILE}`);
