import { Platform } from 'react-native';

// Naming a family on Android drops weights below 700.
export const uiFont = Platform.OS === 'android' ? {} : { fontFamily: 'system-ui' };
