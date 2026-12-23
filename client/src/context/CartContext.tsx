import React, { createContext, useContext, useState } from 'react';
import { apiFetch } from '../lib/api';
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
  holdToken: string;
  holdExpiresAt: number | null;
  idempotencyKey: string | null;
  pendingBookingCode: string | null;
  seats: CartSeatItem[];
  items: CartTierItem[];
  addOns: CartAddOnItem[];
  promoCode: string | null;
  discountInr: number;
  attendeeName: string;
  attendeeEmail: string;
  attendeePhone: string;
  attendees: Array<{ name: string; email: string; phone: string; seat?: string }>;
}

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `eg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const INITIAL_CART: CartState = {
  event: null,
  sessionId: '',
  sessionLabel: '',
  sessionDate: '',
  holdToken: '',
  holdExpiresAt: null,
  idempotencyKey: null,
  pendingBookingCode: null,
  seats: [],
  items: [],
  addOns: [],
  promoCode: null,
  discountInr: 0,
  attendeeName: '',
  attendeeEmail: '',
  attendeePhone: '',
  attendees: [],
};

interface CartContextValue {
  cart: CartState;
  setCart: React.Dispatch<React.SetStateAction<CartState>>;
  clearCart: (releaseServerHolds?: boolean) => void;
  ensureHoldToken: () => string;
  ticketCount: number;
  subtotalInr: number;
  feePercent: number;
  gstPercent: number;
  convenienceFeeInr: number;
  gstInr: number;
  totalInr: number;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartState>(() => {
    try {
      const saved = localStorage.getItem('eg_cart');
      const parsed = saved ? { ...INITIAL_CART, ...JSON.parse(saved) } : INITIAL_CART;
      if (!parsed.holdToken) parsed.holdToken = generateClientId();
      return parsed;
    } catch {
      return { ...INITIAL_CART, holdToken: generateClientId() };
    }
  });

  const updateCart: React.Dispatch<React.SetStateAction<CartState>> = (updater) => {
    setCart((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('eg_cart', JSON.stringify(next));
      return next;
    });
  };

  const ensureHoldToken = (): string => {
    if (cart.holdToken) return cart.holdToken;
    const tok = generateClientId();
    updateCart((prev) => ({ ...prev, holdToken: tok }));
    return tok;
  };

  const clearCart = (releaseServerHolds = true) => {
    if (releaseServerHolds && cart.event?._id && cart.sessionId && cart.holdToken && cart.seats.length > 0) {
      apiFetch(`/events/${cart.event._id}/seats/release`, {
        method: 'POST',
        body: JSON.stringify({ sessionId: cart.sessionId, holdToken: cart.holdToken }),
      }).catch(() => {});
    }
    localStorage.removeItem('eg_cart');
    setCart({ ...INITIAL_CART, holdToken: generateClientId() });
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
  const feePercent = cart.event?.convenienceFeePercent ?? 6.5;
  const gstPercent = cart.event?.gstPercent ?? 18.0;
  const convenienceFeeInr = subtotalInr > 0 ? Math.round((subtotalInr * feePercent) / 100) : 0;
  const gstInr = convenienceFeeInr > 0 ? Math.round((convenienceFeeInr * gstPercent) / 100) : 0;
  const totalInr = Math.max(0, subtotalInr + convenienceFeeInr + gstInr - cart.discountInr);

  return (
    <CartContext.Provider
      value={{
        cart,
        setCart: updateCart,
        clearCart,
        ensureHoldToken,
        ticketCount,
        subtotalInr,
        feePercent,
        gstPercent,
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
