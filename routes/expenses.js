import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export function buildExpensesRouter(ctx, computeSplits) {
  const { db, tx, auth, utils, notifyHousehold, config } = ctx;
  const { authRequired, householdScope } = auth;
  const { asyncHandler, toCamel, errors } = utils;
  const { badRequest, forbidden, notFound } = errors;

  const router = Router();
  router.use(authRequired, householdScope);

  const uploadDir = path.join(config.dataDir, 'uploads');
  const storage = multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => {
      const id = crypto.randomBytes(12).toString('hex');
      cb(null, `${Date.now()}-${id}${path.extname(file.originalname)}`);
    },
  });
  const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (/^image\//.test(file.mimetype)) cb(null, true);
      else cb(new Error('only_images'));
    },
  });

  const splitTypes = ['50_50', 'percentage', 'custom', 'equal'];

  const expenseSchema = z.object({
    amount: z.coerce.number().positive(),
    description: z.string().min(1).max(200),
    categoryId: z.coerce.number().int().nullable().optional(),
    paidBy: z.coerce.number().int(),
    splitType: z.enum(splitTypes),
    splitValue: z.unknown().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isPrivate: z.coerce.boolean().optional(),
    participantIds: z
      .union([z.array(z.coerce.number()), z.string()])
      .optional()
      .transform((v) => {
        if (!v) return undefined;
        if (Array.isArray(v)) return v;
        try {
          return JSON.parse(v);
        } catch {
          return v.split(',').map((s) => Number(s.trim()));
        }
      }),
  });

  function loadExpense(id, householdId) {
    const row = db.prepare('SELECT * FROM expenses WHERE id = ? AND household_id = ?').get(id, householdId);
    if (!row) throw notFound('expense');
    return row;
  }

  function memberIds(householdId) {
    return db
      .prepare('SELECT user_id FROM household_members WHERE household_id = ?')
      .all(householdId)
      .map((r) => r.user_id);
  }

  router.get('/', asyncHandler(async (req, res) => {
    const { from, to, categoryId, status, userId } = req.query;
    const where = ['e.household_id = ?'];
    const params = [req.householdId];
    if (from) { where.push('e.date >= ?'); params.push(from); }
    if (to) { where.push('e.date <= ?'); params.push(to); }
    if (categoryId) { where.push('e.category_id = ?'); params.push(Number(categoryId)); }
    if (status) { where.push('e.payment_status = ?'); params.push(status); }
    if (userId) { where.push('e.paid_by = ?'); params.push(Number(userId)); }
    where.push('(e.is_private = 0 OR e.paid_by = ?)');
    params.push(req.userId);

    const rows = db.prepare(
      `SELECT e.*, u.display_name AS paid_by_name, u.avatar_color AS paid_by_color,
              c.name AS category_name, c.icon AS category_icon, c.color AS category_color
       FROM expenses e
       LEFT JOIN users u ON u.id = e.paid_by
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.date DESC, e.id DESC LIMIT 500`,
    ).all(...params);
    res.json({ expenses: rows.map(toCamel) });
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const exp = loadExpense(id, req.householdId);
    const splits = db.prepare(
      `SELECT es.*, u.display_name, u.avatar_color
       FROM expense_splits es JOIN users u ON u.id = es.user_id
       WHERE es.expense_id = ?`,
    ).all(id);
    res.json({ expense: toCamel(exp), splits: splits.map(toCamel) });
  }));

  router.post('/', upload.single('receipt'), asyncHandler(async (req, res, next) => {
    if (req.body.splitValue && typeof req.body.splitValue === 'string') {
      try { req.body.splitValue = JSON.parse(req.body.splitValue); }
      catch { return next(badRequest('split_value_json')); }
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) return next(badRequest('validation_error', parsed.error.flatten()));
    const data = parsed.data;
    const allMembers = memberIds(req.householdId);
    if (!allMembers.includes(data.paidBy)) return next(badRequest('paid_by_not_member'));
    const participants = data.participantIds && data.participantIds.length
      ? data.participantIds.filter((id) => allMembers.includes(id))
      : allMembers;
    if (!participants.includes(data.paidBy)) participants.push(data.paidBy);

    let splits;
    try {
      splits = computeSplits({
        amount: data.amount, splitType: data.splitType, splitValue: data.splitValue,
        paidBy: data.paidBy, memberIds: participants,
      });
    } catch (err) { return next(err); }
    const receiptPath = req.file ? path.relative(config.dataDir, req.file.path) : null;

    const newId = tx(() => {
      const info = db.prepare(
        `INSERT INTO expenses
         (household_id, amount, description, category_id, paid_by, split_type, split_value,
          date, is_private, payment_status, receipt_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      ).run(
        req.householdId, data.amount, data.description, data.categoryId ?? null,
        data.paidBy, data.splitType,
        data.splitValue ? JSON.stringify(data.splitValue) : null,
        data.date, data.isPrivate ? 1 : 0, receiptPath,
      );
      const expenseId = info.lastInsertRowid;
      const insertSplit = db.prepare(
        `INSERT INTO expense_splits (expense_id, user_id, amount, paid) VALUES (?, ?, ?, ?)`,
      );
      for (const s of splits) {
        insertSplit.run(expenseId, s.userId, s.amount, s.userId === data.paidBy ? 1 : 0);
      }
      return expenseId;
    })();

    if (!data.isPrivate) {
      notifyHousehold(req.householdId, {
        type: 'expense_new',
        message: `Nuevo gasto: ${data.description} (${data.amount.toFixed(2)} €)`,
        refTable: 'expenses', refId: Number(newId),
      });
    }

    const exp = db.prepare('SELECT * FROM expenses WHERE id = ?').get(newId);
    res.status(201).json({ expense: toCamel(exp) });
  }));

  router.patch('/:id', asyncHandler(async (req, res, next) => {
    const id = Number(req.params.id);
    const exp = loadExpense(id, req.householdId);
    if (exp.paid_by !== req.userId) throw forbidden('only_creator');

    const partial = expenseSchema.partial().safeParse(req.body);
    if (!partial.success) return next(badRequest('validation_error', partial.error.flatten()));
    const data = partial.data;

    const next_amount = data.amount ?? exp.amount;
    const next_split_type = data.splitType ?? exp.split_type;
    const next_paid_by = data.paidBy ?? exp.paid_by;
    const next_split_value = data.splitValue ?? (exp.split_value ? JSON.parse(exp.split_value) : null);

    const allMembers = memberIds(req.householdId);
    const participants = data.participantIds && data.participantIds.length
      ? data.participantIds.filter((mid) => allMembers.includes(mid))
      : allMembers;
    if (!participants.includes(next_paid_by)) participants.push(next_paid_by);

    let splits;
    try {
      splits = computeSplits({
        amount: next_amount, splitType: next_split_type, splitValue: next_split_value,
        paidBy: next_paid_by, memberIds: participants,
      });
    } catch (err) { return next(err); }

    tx(() => {
      const fields = [];
      const params = [];
      const map = {
        amount: 'amount', description: 'description', categoryId: 'category_id',
        paidBy: 'paid_by', splitType: 'split_type', date: 'date', isPrivate: 'is_private',
      };
      for (const [k, col] of Object.entries(map)) {
        if (data[k] !== undefined) {
          fields.push(`${col} = ?`);
          params.push(k === 'isPrivate' ? (data[k] ? 1 : 0) : data[k]);
        }
      }
      if (data.splitValue !== undefined) {
        fields.push('split_value = ?');
        params.push(data.splitValue ? JSON.stringify(data.splitValue) : null);
      }
      fields.push(`updated_at = CURRENT_TIMESTAMP`);
      params.push(id);
      db.prepare(`UPDATE expenses SET ${fields.join(', ')} WHERE id = ?`).run(...params);

      db.prepare('DELETE FROM expense_splits WHERE expense_id = ?').run(id);
      const ins = db.prepare(
        `INSERT INTO expense_splits (expense_id, user_id, amount, paid) VALUES (?, ?, ?, ?)`,
      );
      for (const s of splits) {
        ins.run(id, s.userId, s.amount, s.userId === next_paid_by ? 1 : 0);
      }
    })();

    res.json({ expense: toCamel(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id)) });
  }));

  router.delete('/:id', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const exp = loadExpense(id, req.householdId);
    if (exp.paid_by !== req.userId && req.role !== 'owner') throw forbidden('only_creator');
    if (exp.receipt_path) {
      const p = path.join(config.dataDir, exp.receipt_path);
      fs.promises.unlink(p).catch(() => {});
    }
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    res.json({ ok: true });
  }));

  router.post('/:id/claim-paid', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const exp = loadExpense(id, req.householdId);
    if (exp.paid_by === req.userId) throw badRequest('cannot_claim_own');
    db.prepare(
      `UPDATE expense_splits SET paid = 1 WHERE expense_id = ? AND user_id = ?`,
    ).run(id, req.userId);
    db.prepare(`UPDATE expenses SET payment_status = 'claimed' WHERE id = ?`).run(id);
    res.json({ ok: true });
  }));

  router.post('/:id/confirm-paid', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const exp = loadExpense(id, req.householdId);
    if (exp.paid_by !== req.userId) throw forbidden('only_creator');
    db.prepare(`UPDATE expenses SET payment_status = 'confirmed' WHERE id = ?`).run(id);
    res.json({ ok: true });
  }));

  router.get('/file/:filename', asyncHandler(async (req, res) => {
    const filename = path.basename(req.params.filename);
    const p = path.join(config.dataDir, 'uploads', filename);
    if (!fs.existsSync(p)) throw notFound('file');
    res.sendFile(p);
  }));

  return router;
}
