import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// Whether he asked his computer for less movement.
export function useCalm() {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setCalm, () => {});
    const listening = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    return () => listening.remove();
  }, []);
  return calm;
}
