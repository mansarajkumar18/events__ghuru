import React, { createContext, useContext, useState } from 'react';

export const CITIES = ['Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'All'];

interface CityContextValue {
  city: string;
  setCity: (city: string) => void;
}

const CityContext = createContext<CityContextValue | null>(null);

export function CityProvider({ children }: { children: React.ReactNode }) {
  const [city, setCityState] = useState<string>(() => localStorage.getItem('eg_city') || 'Chennai');

  const setCity = (next: string) => {
    setCityState(next);
    localStorage.setItem('eg_city', next);
  };

  return <CityContext.Provider value={{ city, setCity }}>{children}</CityContext.Provider>;
}

export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error('useCity must be used inside CityProvider');
  return ctx;
}
