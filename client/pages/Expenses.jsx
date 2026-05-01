import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Receipt, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { eur, fmtDate, todayISO } from '@/lib/format';

export function ExpensesPage() {
  const { activeHousehold, user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data } = useQuery({
    queryKey: ['expenses', activeHousehold?.id],
    queryFn: () => api('/expenses'),
    enabled: !!activeHousehold,
  });

  const { data: cats } = useQuery({
    queryKey: ['categories', activeHousehold?.id, 'expense'],
    queryFn: () => api('/categories?kind=expense'),
    enabled: !!activeHousehold,
  });

  const { data: members } = useQuery({
    queryKey: ['members', activeHousehold?.id],
    queryFn: () => api(`/households/${activeHousehold.id}/members`),
    enabled: !!activeHousehold,
  });

  const claim = useMutation({
    mutationFn: (id) => api(`/expenses/${id}/claim-paid`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
  const confirm = useMutation({
    mutationFn: (id) => api(`/expenses/${id}/confirm-paid`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
  const remove = useMutation({
    mutationFn: (id) => api(`/expenses/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries(),
  });

  const expenses = data?.expenses ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Gastos</h1>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4"/> Nuevo gasto</Button>
          </DialogTrigger>
          <ExpenseDialog
            categories={cats?.categories ?? []}
            members={members?.members ?? []}
            currentUserId={user.id}
            onClose={() => setOpen(false)}
          />
        </Dialog>
      </div>

      <div className="space-y-2">
        {expenses.length === 0 && (
          <Card>
            <CardContent className="py-10 text-center text-muted-foreground text-sm">
              Aún no hay gastos. Pulsa <strong>Nuevo gasto</strong>.
            </CardContent>
          </Card>
        )}
        {expenses.map((e) => (
          <Card key={e.id}>
            <CardContent className="py-3 flex flex-wrap items-center gap-3">
              <span
                className="h-9 w-9 grid place-items-center rounded-md text-white text-xs"
                style={{ backgroundColor: e.categoryColor ?? '#94a3b8' }}
              >
                <Receipt className="h-4 w-4" />
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-medium truncate">{e.description}</div>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-2">
                  {fmtDate(e.date)} · pagó {e.paidByName}
                  {e.categoryName && <span>· {e.categoryName}</span>}
                  {e.isPrivate ? <Badge variant="secondary">privado</Badge> : null}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold">{eur(e.amount)}</div>
                <Badge variant={e.paymentStatus === 'confirmed' ? 'success' : e.paymentStatus === 'claimed' ? 'default' : 'secondary'}>
                  {e.paymentStatus}
                </Badge>
              </div>
              <div className="flex gap-1">
                {e.paidBy !== user.id && e.paymentStatus === 'pending' && (
                  <Button size="sm" variant="outline" onClick={() => claim.mutate(e.id)}>Marcar pagado</Button>
                )}
                {e.paidBy === user.id && e.paymentStatus === 'claimed' && (
                  <Button size="sm" onClick={() => confirm.mutate(e.id)}>Confirmar</Button>
                )}
                {e.paidBy === user.id && (
                  <Button size="sm" variant="ghost" onClick={() => confirm.confirm ? null : remove.mutate(e.id)} aria-label="eliminar">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function ExpenseDialog({ categories, members, currentUserId, onClose }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    amount: '',
    description: '',
    categoryId: '',
    paidBy: String(currentUserId),
    splitType: members.length === 2 ? '50_50' : 'equal',
    date: todayISO(),
    isPrivate: false,
  });
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);

  const splitOptions = useMemo(() => {
    const opts = [{ value: 'equal', label: 'Equitativo' }, { value: 'percentage', label: 'Por porcentaje' }, { value: 'custom', label: 'Importes personalizados' }];
    if (members.length === 2) opts.unshift({ value: '50_50', label: '50/50' });
    return opts;
  }, [members.length]);

  const create = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('amount', form.amount);
      fd.append('description', form.description);
      if (form.categoryId) fd.append('categoryId', form.categoryId);
      fd.append('paidBy', form.paidBy);
      fd.append('splitType', form.splitType);
      fd.append('date', form.date);
      if (form.isPrivate) fd.append('isPrivate', '1');
      if (file) fd.append('receipt', file);
      return api('/expenses', { method: 'POST', formData: fd });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(e.message ?? 'error'),
  });

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Nuevo gasto</DialogTitle>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Importe</Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              required
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Fecha</Label>
            <Input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Descripción</Label>
          <Input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Categoría</Label>
            <Select value={form.categoryId} onValueChange={(v) => setForm({ ...form, categoryId: v })}>
              <SelectTrigger>
                <SelectValue placeholder="(ninguna)" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Pagado por</Label>
            <Select value={form.paidBy} onValueChange={(v) => setForm({ ...form, paidBy: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {members.map((m) => (
                  <SelectItem key={m.id} value={String(m.id)}>{m.displayName}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>División</Label>
          <Select value={form.splitType} onValueChange={(v) => setForm({ ...form, splitType: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {splitOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Recibo (opcional)</Label>
          <Input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.isPrivate}
            onChange={(e) => setForm({ ...form, isPrivate: e.target.checked })}
          />
          Gasto privado (no se reparte)
        </label>
        {error && <div className="text-sm text-destructive">{error}</div>}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Guardando…' : 'Guardar'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
