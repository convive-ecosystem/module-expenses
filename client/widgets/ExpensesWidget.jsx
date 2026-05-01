import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { eur, monthOf } from '@/lib/format';

export function ExpensesWidget() {
  const { activeHousehold } = useAuth();
  const month = monthOf(new Date());
  const { data } = useQuery({
    queryKey: ['summary', activeHousehold?.id, month],
    queryFn: () => api(`/analytics/summary?monthYear=${month}`),
    enabled: !!activeHousehold,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm text-muted-foreground">Gasto del mes</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{eur(data?.month?.total ?? 0)}</div>
        <p className="text-xs text-muted-foreground">{data?.month?.count ?? 0} gastos</p>
      </CardContent>
    </Card>
  );
}
