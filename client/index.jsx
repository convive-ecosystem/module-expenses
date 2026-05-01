import { Wallet } from 'lucide-react';
import { ExpensesPage } from './pages/Expenses';
import { ExpensesWidget } from './widgets/ExpensesWidget.jsx';

export default {
  id: 'expenses',
  name: 'Finanzas',
  register(ctx) {
    ctx.registerRoute({ path: '/expenses', element: <ExpensesPage /> });
    ctx.registerNavItem({ to: '/expenses', label: 'Gastos', icon: Wallet, order: 20 });
    ctx.registerDashboardWidget({
      id: 'expenses.month',
      render: ExpensesWidget,
      order: 30,
    });
  },
};
