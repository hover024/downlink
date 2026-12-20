import { STORE_BUILD } from '../core/store-build';
import { useEffect, useState } from 'react';
import { readFitnessCard, watchFitnessCard, type FitnessCards } from './storage';

export function useFitnessCard<K extends keyof FitnessCards>(key: K): FitnessCards[K] {
  const [card, setCard] = useState<FitnessCards[K]>();
  useEffect(() => {
    if (STORE_BUILD) return;
    let active = true;
    let receivedChange = false;
    const unsubscribe = watchFitnessCard(key, (value) => {
      receivedChange = true;
      setCard(value);
    });
    void readFitnessCard(key).then((value) => {
      if (active && !receivedChange) setCard(value);
    }).catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [key]);
  return card;
}
