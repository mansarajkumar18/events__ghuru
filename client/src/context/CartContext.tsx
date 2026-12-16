import React, { createContext, useContext, useState } from 'react';
import type { EventDoc } from '../types';

export interface CartTierItem {
  tierId: string;
  tierName: string;
  priceInr: number;
  quantity: number;
}

export interface CartSeatItem {
  seatId: string;
  tierName: string;
  priceInr: number;
}

export interface CartAddOnItem {
  addOnId: string;
  name: string;
  priceInr: number;
  quantity: number;
}

export interface CartState {
  event: EventDoc | null;
  sessionId: string;
  sessionLabel: string;
  sessionDate: string;
  seats: CartSeatItem[];
  items: CartTierItem[];
  addOns: CartAddOnItem[];
  promoCode: string | null;
  discountInr: number;
  attendeeName: string;
  attendeeEmail: string;
  attendeePhone: string;
  attendees: Array<{ name: string; email: string; phone: string }>;
  splitPayEnabled: boolean;
  splitFriendsCount: number;
}

const INITIAL_CART: CartState = {
  event: null,
  sessionId: '',
  sessionLabel: '',
  sessionDate: '',
  seats: [],
  items: [],
  addOns: [],
  promoCode: null,
  discountInr: 0,
  attendeeName: '',
  attendeeEmail: '',
  attendeePhone: '',
  attendees: [],
  splitPayEnabled: false,
  splitFriendsCount: 2,
};

interface CartContextValue {
  cart: CartState;
  setCart: React.Dispatch<React.SetStateAction<CartState>>;
  clearCart: () => void;
  ticketCount: number;
  subtotalInr: number;
  convenienceFeeInr: number;
  gstInr: number;
  totalInr: number;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartState>(() => {
    try {
      const saved = localStorage.getItem('eg_cart');
      return saved ? { ...INITIAL_CART, ...JSON.parse(saved) } : INITIAL_CART;
    } catch {
      return INITIAL_CART;
    }
  });

  const updateCart: React.Dispatch<React.SetStateAction<CartState>> = (updater) => {
    setCart((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('eg_cart', JSON.stringify(next));
      return next;
    });
  };

  const clearCart = () => {
    localStorage.removeItem('eg_cart');
    setCart(INITIAL_CART);
  };

  const seatsCount = cart.seats.length;
  const itemsCount = cart.items.reduce((s, i) => s + i.quantity, 0);
  const ticketCount = seatsCount > 0 ? seatsCount : itemsCount;

  const ticketsSubtotal =
    seatsCount > 0
      ? cart.seats.reduce((s, seat) => s + seat.priceInr, 0)
      : cart.items.reduce((s, item) => s + item.priceInr * item.quantity, 0);

  const addOnsSubtotal = cart.addOns.reduce((s, a) => s + a.priceInr * a.quantity, 0);
  const subtotalInr = ticketsSubtotal + addOnsSubtotal;
  const convenienceFeeInr = subtotalInr > 0 ? Math.round(subtotalInr * 0.065) : 0;
  const gstInr = convenienceFeeInr > 0 ? Math.round(convenienceFeeInr * 0.18) : 0;
  const totalInr = Math.max(0, subtotalInr + convenienceFeeInr + gstInr - cart.discountInr);

  return (
    <CartContext.Provider
      value={{
        cart,
        setCart: updateCart,
        clearCart,
        ticketCount,
        subtotalInr,
        convenienceFeeInr,
        gstInr,
        totalInr,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
