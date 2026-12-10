/** Web stand-ins for the phone's Alert.alert. */
export function alertUser(title: string, message?: string): void {
  window.alert([title, message].filter(Boolean).join('\n\n'));
}

/** Resolves true when the person confirms. */
export function askConfirm(title: string, message?: string): boolean {
  return window.confirm([title, message].filter(Boolean).join('\n\n'));
}
