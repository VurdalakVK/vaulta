export interface NavItem {
  to: string;
  label: string;
  icon: string;
  title: string;
  subtitle: string;
  group: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Resumen',
    icon: 'LayoutDashboard',
    title: 'Resumen',
    subtitle: 'Tu situación financiera de un vistazo',
    group: 'General',
  },
  {
    to: '/transacciones',
    label: 'Transacciones',
    icon: 'ArrowLeftRight',
    title: 'Transacciones',
    subtitle: 'Cada movimiento, en su sitio',
    group: 'General',
  },
  {
    to: '/presupuestos',
    label: 'Presupuestos',
    icon: 'Target',
    title: 'Presupuestos',
    subtitle: 'Cuánto puedes gastar sin sorpresas',
    group: 'General',
  },
  {
    to: '/informes',
    label: 'Informes',
    icon: 'ChartColumn',
    title: 'Informes',
    subtitle: 'Patrones de gasto y evolución',
    group: 'General',
  },
  {
    to: '/cuentas',
    label: 'Cuentas',
    icon: 'Wallet',
    title: 'Cuentas',
    subtitle: 'Saldos, tarjetas y deudas',
    group: 'Patrimonio',
  },
  {
    to: '/tarjetas',
    label: 'Tarjetas',
    icon: 'CreditCard',
    title: 'Tarjetas de crédito',
    subtitle: 'Cortes, línea disponible y estados de cuenta',
    group: 'Patrimonio',
  },
  {
    to: '/msi',
    label: 'Compras MSI',
    icon: 'Layers',
    title: 'Compras a MSI',
    subtitle: 'Cuotas activas, calendario y saldo pendiente',
    group: 'Patrimonio',
  },
  {
    to: '/objetivos',
    label: 'Objetivos',
    icon: 'PiggyBank',
    title: 'Objetivos de ahorro',
    subtitle: 'Metas con fecha y progreso',
    group: 'Patrimonio',
  },
  {
    to: '/recurrentes',
    label: 'Recurrentes',
    icon: 'Repeat',
    title: 'Recurrentes y suscripciones',
    subtitle: 'Suscripciones y gastos fijos periódicos',
    group: 'Automatización',
  },
  {
    to: '/reglas',
    label: 'Reglas',
    icon: 'Wand2',
    title: 'Reglas de categorización',
    subtitle: 'Automatiza lo repetitivo',
    group: 'Automatización',
  },
  {
    to: '/categorias',
    label: 'Categorías',
    icon: 'FolderTree',
    title: 'Categorías',
    subtitle: 'Organiza tus gastos como quieras',
    group: 'Automatización',
  },
  {
    to: '/ajustes',
    label: 'Ajustes',
    icon: 'Settings2',
    title: 'Ajustes',
    subtitle: 'Preferencias, datos y privacidad',
    group: 'Sistema',
  },
];

export const NAV_GROUPS = ['General', 'Patrimonio', 'Automatización', 'Sistema'];

export function findNavItem(pathname: string) {
  if (pathname === '/') return NAV_ITEMS[0];
  const item = NAV_ITEMS.find((entry) => pathname.startsWith(entry.to) && entry.to !== '/');
  return item ?? NAV_ITEMS[0];
}
