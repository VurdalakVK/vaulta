import { Routes, Route } from 'react-router-dom';
import { StoreProvider } from '@/lib/store';
import { ToastProvider } from '@/components/ui/Toast';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardPage } from '@/pages/Dashboard';
import { TransactionsPage } from '@/pages/Transactions';
import { BudgetsPage } from '@/pages/Budgets';
import { ReportsPage } from '@/pages/Reports';
import { AccountsPage } from '@/pages/Accounts';
import { CardsPage } from '@/pages/Cards';
import { MsiPage } from '@/pages/Msi';
import { RecurringPage } from '@/pages/Recurring';
import { GoalsPage } from '@/pages/Goals';
import { RulesPage } from '@/pages/Rules';
import { CategoriesPage } from '@/pages/Categories';
import { SettingsPage } from '@/pages/Settings';
import { NotFoundPage } from '@/pages/NotFound';

export function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="transacciones" element={<TransactionsPage />} />
            <Route path="presupuestos" element={<BudgetsPage />} />
            <Route path="informes" element={<ReportsPage />} />
            <Route path="cuentas" element={<AccountsPage />} />
            <Route path="tarjetas" element={<CardsPage />} />
            <Route path="msi" element={<MsiPage />} />
            <Route path="objetivos" element={<GoalsPage />} />
            <Route path="recurrentes" element={<RecurringPage />} />
            <Route path="reglas" element={<RulesPage />} />
            <Route path="categorias" element={<CategoriesPage />} />
            <Route path="ajustes" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </ToastProvider>
    </StoreProvider>
  );
}
