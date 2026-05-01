import url from 'node:url';
import path from 'node:path';
import { makeComputeSplits } from './services/splits.js';
import { buildExpensesRouter } from './routes/expenses.js';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

export default {
  manifest: { id: 'expenses', name: 'Finanzas', version: '1.0.0' },
  async register(ctx) {
    ctx.registerMigrations(path.join(__dirname, 'migrations'));
    ctx.mountAsLegacy(['/api/expenses']);

    const computeSplits = makeComputeSplits(ctx.utils.errors);
    // Lo exponemos para que otros módulos lo reutilicen (recurring-expenses, shopping)
    ctx.exports.computeSplits = computeSplits;

    ctx.router.use('/', buildExpensesRouter(ctx, computeSplits));
    ctx.logger.info('ready');
  },
};
