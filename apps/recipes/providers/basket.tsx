import { useClients } from "@fm/api";
import { type BasketItem } from "@fm/api/recipes";
import { useAuth } from "@fm/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform } from "react-native";

import {
  basketKey,
  EMPTY_BASKET,
  loadBasket,
  toggleIngredient,
  updateBasket,
  type BasketState,
} from "../components/basketState.ts";
import { nativeBasketStore } from "../components/basketStorage.ts";
import { recipesWidgetController } from "../components/widgets/runtime.ts";

interface BasketContextValue {
  items: BasketItem[];
  checked: Record<string, boolean>;
  add: (recipeId: string) => void;
  remove: (recipeId: string) => void;
  setBatches: (recipeId: string, batches: number) => void;
  batchesOf: (recipeId: string) => number;
  toggleChecked: (key: string) => void;
  clearChecked: () => void;
}

const BasketContext = createContext<BasketContextValue | null>(null);

export function BasketProvider({ children }: { children: ReactNode }) {
  const { claims } = useAuth();
  const key = basketKey(claims?.userId, claims?.familyId);
  const [held, setHeld] = useState(() => ({
    key,
    basket: loadBasket(nativeBasketStore, key) ?? EMPTY_BASKET,
  }));
  if (key !== null && held.key !== key) {
    setHeld({ key, basket: loadBasket(nativeBasketStore, key) ?? EMPTY_BASKET });
  }
  const latest = useRef(held);
  useLayoutEffect(() => {
    latest.current = held;
  }, [held]);
  const { items, checked } = held.basket;
  const clients = useClients();

  useEffect(() => {
    if (Platform.OS !== "android" && Platform.OS !== "ios") return;
    const timer = setTimeout(() => {
      void recipesWidgetController.refreshAll(async () => clients).catch(() => undefined);
    }, 750);
    return () => clearTimeout(timer);
  }, [held.basket, clients]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (status !== "active") return;
      const current = latest.current.key;
      const stored = loadBasket(nativeBasketStore, current);
      if (stored) setHeld({ key: current, basket: stored });
    });
    return () => subscription.remove();
  }, []);

  const change = useCallback((apply: (state: BasketState) => BasketState) => {
    const current = latest.current;
    const next = {
      key: current.key,
      basket: updateBasket(nativeBasketStore, current.key, current.basket, apply),
    };
    latest.current = next;
    setHeld(next);
  }, []);

  const add = useCallback(
    (recipeId: string) => {
      change((state) =>
        state.items.some((i) => i.recipeId === recipeId)
          ? state
          : { ...state, items: [...state.items, { recipeId, servings: 0 }] },
      );
    },
    [change],
  );

  const remove = useCallback(
    (recipeId: string) => {
      change((state) => ({ ...state, items: state.items.filter((i) => i.recipeId !== recipeId) }));
    },
    [change],
  );

  const setBatches = useCallback(
    (recipeId: string, batches: number) => {
      change((state) => ({
        ...state,
        items:
          batches <= 0
            ? state.items.filter((i) => i.recipeId !== recipeId)
            : state.items.map((i) =>
                i.recipeId === recipeId ? { ...i, servings: batches === 1 ? 0 : batches } : i,
              ),
      }));
    },
    [change],
  );

  const batchesOf = useCallback(
    (recipeId: string) => {
      const item = items.find((i) => i.recipeId === recipeId);
      if (!item) return 0;
      return item.servings === 0 ? 1 : item.servings;
    },
    [items],
  );

  const toggleChecked = useCallback(
    (ingredient: string) => {
      change((state) => toggleIngredient(state, ingredient));
    },
    [change],
  );

  const clearChecked = useCallback(() => change((state) => ({ ...state, checked: {} })), [change]);

  const value = useMemo(
    () => ({ items, checked, add, remove, setBatches, batchesOf, toggleChecked, clearChecked }),
    [items, checked, add, remove, setBatches, batchesOf, toggleChecked, clearChecked],
  );

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket(): BasketContextValue {
  const ctx = useContext(BasketContext);
  if (!ctx) throw new Error("useBasket must be used inside a BasketProvider");
  return ctx;
}
