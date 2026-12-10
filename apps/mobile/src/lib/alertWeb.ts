import { Alert, Platform } from 'react-native';

/**
 * react-native-web ships Alert.alert as a no-op, so on the web build confirmations and error messages vanish.
 * This gives the web build the same behaviour as a phone: one button shows a message, two or more ask to confirm.
 * It does nothing on iOS and Android, which have a real Alert.
 */
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title, message, buttons) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    const list = buttons ?? [];
    if (list.length < 2) {
      window.alert(text);
      list[0]?.onPress?.();
      return;
    }
    const cancel = list.find((button) => button.style === 'cancel');
    const action = [...list].reverse().find((button) => button !== cancel) ?? list[list.length - 1];
    if (window.confirm(text)) action.onPress?.();
    else cancel?.onPress?.();
  };
}
