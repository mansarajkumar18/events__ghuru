import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

export const CITIES = ['Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'All'];

interface CityContextValue {
  city: string;
  setCity: (city: string, options?: { manual?: boolean }) => void;
  hasManualCity: boolean;
}

const CityContext = createContext<CityContextValue | null>(null);

export function CityProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [hasManualCity, setHasManualCity] = useState<boolean>(() =>
    Boolean(localStorage.getItem('eg_city_manual'))
  );
  const [city, setCityState] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const urlCity = new URLSearchParams(window.location.search).get('city');
      if (urlCity && CITIES.includes(urlCity)) {
        localStorage.setItem('eg_city', urlCity);
        return urlCity;
      }
    }
    return localStorage.getItem('eg_city') || 'Chennai';
  });

  useEffect(() => {
    const urlCity = new URLSearchParams(window.location.search).get('city');
    if (urlCity && CITIES.includes(urlCity)) {
      setCityState(urlCity);
      localStorage.setItem('eg_city', urlCity);
      return;
    }
    if (!hasManualCity && user?.city && CITIES.includes(user.city) && city !== user.city) {
      setCityState(user.city);
      localStorage.setItem('eg_city', user.city);
    }
  }, [user?.id, user?.city, hasManualCity]);

  const setCity = (next: string, options?: { manual?: boolean }) => {
    const isManual = options?.manual !== false;
    setCityState(next);
    localStorage.setItem('eg_city', next);
    if (isManual) {
      localStorage.setItem('eg_city_manual', '1');
      setHasManualCity(true);
    }
  };

  return (
    <CityContext.Provider value={{ city, setCity, hasManualCity }}>
      {children}
    </CityContext.Provider>
  );
}

export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error('useCity must be used inside CityProvider');
  return ctx;
}
