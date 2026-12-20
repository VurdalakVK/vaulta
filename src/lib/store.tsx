import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  Account,
  AppState,
  Category,
  RecurringItem,
  Rule,
  SavingsGoal,
  Settings,
  Transaction,
} from './types';
import { buildSeedState } from './seed';
import { currentBalances, totalNetWorth } from './analytics';
import { INTEREST_CATEGORY, INTEREST_CATEGORY_ID } from './interest';
import { advanceRecurringDate } from './recurring';
import { uid } from './utils';
import { setMaskAmounts, toISO } from './format';

const STORAGE_KEY = 'vaulta.state.v1';

function isValidState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AppState>;
  return (
    Array.isArray(candidate.accounts) &&
    Array.isArray(candidate.categories) &&
    Array.isArray(candidate.transactions) &&
    Array.isArray(candidate.rules) &&
    Array.isArray(candidate.goals) &&
    typeof candidate.settings === 'object' &&
    candidate.settings !== null
  );
}

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidState(parsed)) return migrateState(parsed);
    }
  } catch {
    /* corrupted payload — fall through to a fresh seed */
  }
  return buildSeedState();
}

/** Las versiones anteriores no incluyen la categoría de intereses ni recurrentes. */
function migrateState(state: AppState): AppState {
  const hasInterestCategory = state.categories.some(
    (category) => category.id === INTEREST_CATEGORY_ID,
  );
  const hasRecurring = Array.isArray(state.recurring);
  if (state.version >= 3 && hasInterestCategory && hasRecurring) return state;
  return {
    ...state,
    version: 3,
    categories: hasInterestCategory
      ? state.categories
      : [...state.categories, INTEREST_CATEGORY],
    recurring: hasRecurring ? state.recurring : [],
  };
}

export interface ContributeGoalOptions {
  note?: string;
  date?: string;
  transfer?: {
    fromAccountId: string;
    toAccountId: string;
  };
}

function applyGoalContribution(
  goals: SavingsGoal[],
  goalId: string,
  amount: number,
  date: string,
  note: string | undefined,
  skipSavedUpdate: boolean,
): SavingsGoal[] {
  const entry = { id: uid('gc'), date, amount, note: note?.trim() || undefined };
  return goals.map((goal) => {
    if (goal.id !== goalId) return goal;
    return {
      ...goal,
      saved: skipSavedUpdate ? goal.saved : Math.max(0, goal.saved + amount),
      contributions: [entry, ...(goal.contributions ?? [])],
    };
  });
}

function ruleMatches(rule: Rule, tx: Transaction) {
  if (!rule.enabled) return false;
  const haystack = (rule.field === 'merchant' ? tx.merchant : tx.description).toLowerCase();
  const needle = rule.pattern.toLowerCase();
  if (!needle) return false;
  if (rule.match === 'equals') return haystack === needle;
  if (rule.match === 'startsWith') return haystack.startsWith(needle);
  return haystack.includes(needle);
}

export interface TransactionInput {
  accountId: string;
  date: string;
  description: string;
  merchant: string;
  amount: number;
  type: Transaction['type'];
  categoryId: string | null;
  splits?: Transaction['splits'];
  tags?: string[];
  notes?: string;
  transferAccountId?: string;
  excluded?: boolean;
  source?: Transaction['source'];
  financing?: Transaction['financing'];
}

export interface StoreValue {
  state: AppState;
  balances: Record<string, number>;
  netWorth: number;
  privacy: boolean;
  togglePrivacy: () => void;
  addTransaction: (input: TransactionInput) => void;
  importTransactions: (inputs: TransactionInput[]) => void;
  updateTransaction: (id: string, patch: Partial<Transaction>) => void;
  deleteTransaction: (id: string) => void;
  duplicateTransaction: (id: string) => void;
  bulkCategorize: (ids: string[], categoryId: string | null) => void;
  addAccount: (input: Omit<Account, 'id' | 'createdAt'>) => void;
  updateAccount: (id: string, patch: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  addCategory: (input: Omit<Category, 'id'>) => void;
  updateCategory: (id: string, patch: Partial<Category>) => void;
  deleteCategory: (id: string) => void;
  addGoal: (input: Omit<SavingsGoal, 'id'>) => void;
  updateGoal: (id: string, patch: Partial<SavingsGoal>) => void;
  deleteGoal: (id: string) => void;
  contributeGoal: (id: string, amount: number, opts?: ContributeGoalOptions) => void;
  addRule: (input: Omit<Rule, 'id' | 'appliedCount'>) => void;
  updateRule: (id: string, patch: Partial<Rule>) => void;
  deleteRule: (id: string) => void;
  applyRules: () => number;
  addRecurring: (input: Omit<RecurringItem, 'id'>) => void;
  updateRecurring: (id: string, patch: Partial<RecurringItem>) => void;
  deleteRecurring: (id: string) => void;
  postRecurring: (id: string, dateOverride?: string) => void;
  skipRecurring: (id: string) => void;
  postDueRecurring: () => number;
  updateSettings: (patch: Partial<Settings>) => void;
  resetDemoData: () => void;
  wipeData: () => void;
  exportJSON: () => string;
  importJSON: (raw: string) => boolean;
}

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(loadState);
  const saveTimer = useRef<number | undefined>(undefined);

  // Persist (debounced) so that dragging a slider does not hammer localStorage.
  useEffect(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        /* quota exceeded — the session keeps working in memory */
      }
    }, 120);
    return () => window.clearTimeout(saveTimer.current);
  }, [state]);

  // Theme
  useEffect(() => {
    const apply = () => {
      const mode = state.settings.theme;
      const dark =
        mode === 'dark' ||
        (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [state.settings.theme]);

  // Privacy mask. Must be (re)applied during render, not in an effect: the
  // flag is read by the plain formatters that the children call while
  // rendering, so an effect would paint one frame of real amounts.
  setMaskAmounts(state.settings.privacyMode);

  const balances = useMemo(() => currentBalances(state), [state]);
  const netWorth = useMemo(() => totalNetWorth(state), [state]);

  const togglePrivacy = useCallback(() => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, privacyMode: !prev.settings.privacyMode },
    }));
  }, []);

  const addTransaction = useCallback((input: TransactionInput) => {
    setState((prev) => {
      const base: Transaction = {
        id: uid('tx'),
        accountId: input.accountId,
        date: input.date,
        description: input.description,
        merchant: input.merchant || input.description,
        amount: Math.abs(input.amount),
        type: input.type,
        categoryId: input.categoryId,
        splits: input.splits,
        tags: input.tags,
        notes: input.notes,
        transferAccountId: input.transferAccountId,
        excluded: input.excluded ?? false,
        financing: input.financing ?? null,
        source: input.source ?? 'manual',
        createdAt: new Date().toISOString(),
      };
      let categoryId = base.categoryId;
      if (!categoryId && base.type !== 'transfer') {
        const rule = prev.rules.find((r) => ruleMatches(r, base));
        if (rule) categoryId = rule.categoryId;
      }
      const finalized = { ...base, categoryId };
      return {
        ...prev,
        transactions: [finalized, ...prev.transactions],
      };
    });
  }, []);

  const importTransactions = useCallback((inputs: TransactionInput[]) => {
    if (inputs.length === 0) return;
    setState((prev) => {
      const createdAt = new Date().toISOString();
      const added: Transaction[] = inputs.map((input) => {
        const base: Transaction = {
          id: uid('tx'),
          accountId: input.accountId,
          date: input.date,
          description: input.description,
          merchant: input.merchant || input.description,
          amount: Math.abs(input.amount),
          type: input.type,
          categoryId: input.categoryId,
          splits: input.splits,
          tags: input.tags,
          notes: input.notes,
          transferAccountId: input.transferAccountId,
          excluded: input.excluded ?? false,
          financing: input.financing ?? null,
          source: input.source ?? 'imported',
          createdAt,
        };
        if (!base.categoryId && base.type !== 'transfer') {
          const rule = prev.rules.find((r) => ruleMatches(r, base));
          if (rule) base.categoryId = rule.categoryId;
        }
        return base;
      });
      return {
        ...prev,
        transactions: [...added, ...prev.transactions],
      };
    });
  }, []);

  const updateTransaction = useCallback((id: string, patch: Partial<Transaction>) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        tx.id === id ? { ...tx, ...patch, amount: patch.amount !== undefined ? Math.abs(patch.amount) : tx.amount } : tx,
      ),
    }));
  }, []);

  const deleteTransaction = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== id),
    }));
  }, []);

  const duplicateTransaction = useCallback((id: string) => {
    setState((prev) => {
      const original = prev.transactions.find((tx) => tx.id === id);
      if (!original) return prev;
      return {
        ...prev,
        transactions: [
          { ...original, id: uid('tx'), date: toISO(new Date()), createdAt: new Date().toISOString() },
          ...prev.transactions,
        ],
      };
    });
  }, []);

  const bulkCategorize = useCallback((ids: string[], categoryId: string | null) => {
    const set = new Set(ids);
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        set.has(tx.id) ? { ...tx, categoryId } : tx,
      ),
    }));
  }, []);

  const addAccount = useCallback((input: Omit<Account, 'id' | 'createdAt'>) => {
    setState((prev) => ({
      ...prev,
      accounts: [
        ...prev.accounts,
        { ...input, id: uid('acc'), createdAt: new Date().toISOString() },
      ],
    }));
  }, []);

  const updateAccount = useCallback((id: string, patch: Partial<Account>) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((account) =>
        account.id === id ? { ...account, ...patch } : account,
      ),
    }));
  }, []);

  const deleteAccount = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((account) => account.id !== id),
      transactions: prev.transactions.filter(
        (tx) => tx.accountId !== id && tx.transferAccountId !== id,
      ),
      goals: prev.goals.map((goal) =>
        goal.linkedAccountId === id ? { ...goal, linkedAccountId: null } : goal,
      ),
    }));
  }, []);

  const addCategory = useCallback((input: Omit<Category, 'id'>) => {
    setState((prev) => ({
      ...prev,
      categories: [...prev.categories, { ...input, id: uid('cat') }],
    }));
  }, []);

  const updateCategory = useCallback((id: string, patch: Partial<Category>) => {
    setState((prev) => ({
      ...prev,
      categories: prev.categories.map((category) =>
        category.id === id ? { ...category, ...patch } : category,
      ),
    }));
  }, []);

  const deleteCategory = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      categories: prev.categories.filter((category) => category.id !== id),
      transactions: prev.transactions.map((tx) => {
        const nextCategoryId = tx.categoryId === id ? null : tx.categoryId;
        const nextSplits = tx.splits?.map((s) =>
          s.categoryId === id ? { ...s, categoryId: null } : s,
        );
        return { ...tx, categoryId: nextCategoryId, splits: nextSplits };
      }),
      rules: prev.rules.filter((rule) => rule.categoryId !== id),
    }));
  }, []);

  const addGoal = useCallback((input: Omit<SavingsGoal, 'id'>) => {
    setState((prev) => ({ ...prev, goals: [...prev.goals, { ...input, id: uid('goal') }] }));
  }, []);

  const updateGoal = useCallback((id: string, patch: Partial<SavingsGoal>) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.map((goal) => (goal.id === id ? { ...goal, ...patch } : goal)),
    }));
  }, []);

  const deleteGoal = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((goal) => goal.id !== id),
      recurring: prev.recurring.map((item) =>
        item.goalId === id ? { ...item, goalId: null } : item,
      ),
    }));
  }, []);

  const contributeGoal = useCallback(
    (id: string, amount: number, opts?: ContributeGoalOptions) => {
      setState((prev) => {
        const goal = prev.goals.find((g) => g.id === id);
        if (!goal) return prev;
        const date = opts?.date ?? toISO(new Date());
        const transfer = opts?.transfer;
        const skipSaved =
          !!goal.linkedAccountId &&
          !!transfer &&
          (goal.linkedAccountId === transfer.toAccountId ||
            goal.linkedAccountId === transfer.fromAccountId);

        let nextTransactions = prev.transactions;
        if (transfer && transfer.fromAccountId !== transfer.toAccountId && amount !== 0) {
          const isDeposit = amount > 0;
          const tx: Transaction = {
            id: uid('tx'),
            accountId: isDeposit ? transfer.fromAccountId : transfer.toAccountId,
            transferAccountId: isDeposit ? transfer.toAccountId : transfer.fromAccountId,
            date,
            description: `${isDeposit ? 'Aportación' : 'Retiro'} · ${goal.name}`,
            merchant: goal.name,
            amount: Math.abs(amount),
            type: 'transfer',
            categoryId: null,
            notes: opts?.note?.trim() || undefined,
            excluded: false,
            source: 'manual',
            createdAt: new Date().toISOString(),
          };
          nextTransactions = [tx, ...prev.transactions];
        }

        return {
          ...prev,
          transactions: nextTransactions,
          goals: applyGoalContribution(prev.goals, id, amount, date, opts?.note, skipSaved),
        };
      });
    },
    [],
  );

  const addRule = useCallback((input: Omit<Rule, 'id' | 'appliedCount'>) => {
    setState((prev) => ({
      ...prev,
      rules: [...prev.rules, { ...input, id: uid('rule'), appliedCount: 0 }],
    }));
  }, []);

  const updateRule = useCallback((id: string, patch: Partial<Rule>) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    }));
  }, []);

  const deleteRule = useCallback((id: string) => {
    setState((prev) => ({ ...prev, rules: prev.rules.filter((rule) => rule.id !== id) }));
  }, []);

  const applyRules = useCallback(() => {
    let changed = 0;
    setState((prev) => {
      const counters = new Map<string, number>();
      const transactions = prev.transactions.map((tx) => {
        if (tx.categoryId || tx.type === 'transfer') return tx;
        const rule = prev.rules.find((r) => ruleMatches(r, tx));
        if (!rule) return tx;
        counters.set(rule.id, (counters.get(rule.id) ?? 0) + 1);
        changed += 1;
        return { ...tx, categoryId: rule.categoryId };
      });
      if (changed === 0) return prev;
      return {
        ...prev,
        transactions,
        rules: prev.rules.map((rule) => {
          const hits = counters.get(rule.id);
          return hits ? { ...rule, appliedCount: rule.appliedCount + hits } : rule;
        }),
      };
    });
    return changed;
  }, []);

  const addRecurring = useCallback((input: Omit<RecurringItem, 'id'>) => {
    setState((prev) => ({
      ...prev,
      recurring: [...prev.recurring, { ...input, id: uid('rec') }],
    }));
  }, []);

  const updateRecurring = useCallback((id: string, patch: Partial<RecurringItem>) => {
    setState((prev) => ({
      ...prev,
      recurring: prev.recurring.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  }, []);

  const deleteRecurring = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      recurring: prev.recurring.filter((item) => item.id !== id),
    }));
  }, []);

  const postRecurring = useCallback((id: string, dateOverride?: string) => {
    setState((prev) => {
      const target = prev.recurring.find((item) => item.id === id);
      if (!target) return prev;
      const postDate = dateOverride ?? target.nextDate;
      const tx: Transaction = {
        id: uid('tx'),
        accountId: target.accountId,
        date: postDate,
        description: target.name,
        merchant: target.merchant || target.name,
        amount: Math.abs(target.amount),
        type: target.type,
        categoryId: target.type === 'transfer' ? null : target.categoryId,
        transferAccountId: target.type === 'transfer' ? target.transferAccountId : undefined,
        notes: target.notes,
        excluded: false,
        source: 'manual',
        createdAt: new Date().toISOString(),
      };
      let nextGoals = prev.goals;
      if (target.goalId) {
        const linkedGoal = prev.goals.find((g) => g.id === target.goalId);
        const skipSaved =
          !!linkedGoal?.linkedAccountId &&
          (linkedGoal.linkedAccountId === target.transferAccountId ||
            linkedGoal.linkedAccountId === target.accountId);
        nextGoals = applyGoalContribution(
          prev.goals,
          target.goalId,
          Math.abs(target.amount),
          postDate,
          `Recurrente: ${target.name}`,
          skipSaved,
        );
      }
      return {
        ...prev,
        transactions: [tx, ...prev.transactions],
        goals: nextGoals,
        recurring: prev.recurring.map((item) =>
          item.id === id
            ? {
                ...item,
                lastPostedDate: postDate,
                nextDate: advanceRecurringDate(target.nextDate, target.frequency),
              }
            : item,
        ),
      };
    });
  }, []);

  const skipRecurring = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      recurring: prev.recurring.map((item) =>
        item.id === id
          ? { ...item, nextDate: advanceRecurringDate(item.nextDate, item.frequency) }
          : item,
      ),
    }));
  }, []);

  const postDueRecurring = useCallback(() => {
    const today = toISO(new Date());
    let posted = 0;
    setState((prev) => {
      const created: Transaction[] = [];
      const createdAt = new Date().toISOString();
      const nextRecurring = prev.recurring.map((item) => {
        if (!item.active || item.nextDate > today) return item;
        posted += 1;
        created.push({
          id: uid('tx'),
          accountId: item.accountId,
          date: item.nextDate,
          description: item.name,
          merchant: item.merchant || item.name,
          amount: Math.abs(item.amount),
          type: item.type,
          categoryId: item.type === 'transfer' ? null : item.categoryId,
          transferAccountId: item.type === 'transfer' ? item.transferAccountId : undefined,
          notes: item.notes,
          excluded: false,
          source: 'manual',
          createdAt,
        });
        return {
          ...item,
          lastPostedDate: item.nextDate,
          nextDate: advanceRecurringDate(item.nextDate, item.frequency),
        };
      });
      if (created.length === 0) return prev;
      let nextGoals = prev.goals;
      for (const item of prev.recurring) {
        if (!item.active || item.nextDate > today || !item.goalId) continue;
        const linkedGoal = nextGoals.find((g) => g.id === item.goalId);
        const skipSaved =
          !!linkedGoal?.linkedAccountId &&
          (linkedGoal.linkedAccountId === item.transferAccountId ||
            linkedGoal.linkedAccountId === item.accountId);
        nextGoals = applyGoalContribution(
          nextGoals,
          item.goalId,
          Math.abs(item.amount),
          item.nextDate,
          `Recurrente: ${item.name}`,
          skipSaved,
        );
      }
      return {
        ...prev,
        transactions: [...created, ...prev.transactions],
        goals: nextGoals,
        recurring: nextRecurring,
      };
    });
    return posted;
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  }, []);

  const resetDemoData = useCallback(() => setState(buildSeedState()), []);

  const wipeData = useCallback(() => {
    setState({
      version: 3,
      accounts: [],
      categories: buildSeedState().categories,
      transactions: [],
      goals: [],
      rules: [],
      recurring: [],
      settings: buildSeedState().settings,
    });
  }, []);

  const exportJSON = useCallback(() => JSON.stringify(state, null, 2), [state]);

  const importJSON = useCallback((raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      if (!isValidState(parsed)) return false;
      setState(migrateState(parsed));
      return true;
    } catch {
      return false;
    }
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      state,
      balances,
      netWorth,
      privacy: state.settings.privacyMode,
      togglePrivacy,
      addTransaction,
      importTransactions,
      updateTransaction,
      deleteTransaction,
      duplicateTransaction,
      bulkCategorize,
      addAccount,
      updateAccount,
      deleteAccount,
      addCategory,
      updateCategory,
      deleteCategory,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeGoal,
      addRule,
      updateRule,
      deleteRule,
      applyRules,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      postRecurring,
      skipRecurring,
      postDueRecurring,
      updateSettings,
      resetDemoData,
      wipeData,
      exportJSON,
      importJSON,
    }),
    [
      state,
      balances,
      netWorth,
      togglePrivacy,
      addTransaction,
      importTransactions,
      updateTransaction,
      deleteTransaction,
      duplicateTransaction,
      bulkCategorize,
      addAccount,
      updateAccount,
      deleteAccount,
      addCategory,
      updateCategory,
      deleteCategory,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeGoal,
      addRule,
      updateRule,
      deleteRule,
      applyRules,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      postRecurring,
      skipRecurring,
      postDueRecurring,
      updateSettings,
      resetDemoData,
      wipeData,
      exportJSON,
      importJSON,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>');
  return ctx;
}

/** Account lookup helper shared by the pages. */
export function useLookups() {
  const { state } = useStore();
  return useMemo(() => {
    const accounts = new Map(state.accounts.map((a) => [a.id, a]));
    const categories = new Map(state.categories.map((c) => [c.id, c]));
    return { accounts, categories };
  }, [state.accounts, state.categories]);
}
