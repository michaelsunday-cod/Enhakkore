import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, type AlertButton, type AlertOptions } from 'react-native';
import { Dialog, type DialogAction } from './Dialog';

export interface ConfirmOptions {
  title: string;
  body?: string;
  /** The yes button ("Leave group"). */
  confirmLabel: string;
  /** The no button. Default common.cancel ("Cancel" / "Ghairi"). */
  cancelLabel?: string;
  /** The yes button turns red: for deleting, leaving, cancelling a booking. */
  destructive?: boolean;
}

/** Asks a yes/no question in a dialog; true only when the member presses the confirm button. */
export type Confirm = (options: ConfirmOptions) => Promise<boolean>;

interface Ask {
  title: string;
  body?: string;
  testID: string;
  buttons: { label: string; variant: DialogAction['variant']; testID: string; run: () => void }[];
  /** The veil, Android back or a screen that goes away: the same as Cancel. */
  dismiss: () => void;
}

const ConfirmContext = createContext<Confirm | null>(null);

/** Outside a ConfirmProvider nothing can be shown, so the answer is always no. */
const notMounted: Confirm = async () => false;

/** The provider on screen, for askFirst(), which has no hook. */
let shownBy: ((ask: Ask) => void) | null = null;

/**
 * The phone's question box in the app's own look, with the same arguments as Alert.alert.
 * Android's own box draws every button alike, so what deletes, leaves or cancels would not be
 * red there. Not for a question asked from inside a Sheet: iPhones show one window at a time.
 */
export function askFirst(title: string, body: string | undefined, buttons: AlertButton[], options?: AlertOptions): void {
  if (!shownBy) return Alert.alert(title, body, buttons, options);
  const cancel = buttons.find((b) => b.style === 'cancel');
  const others = buttons.filter((b) => b !== cancel);
  const red = others.some((b) => b.style === 'destructive');
  shownBy({
    title,
    body,
    testID: 'ask-dialog',
    dismiss: () => (options?.onDismiss ?? cancel?.onPress)?.(),
    buttons: [
      ...others.map((b, n) => ({ label: b.text ?? '', variant: b.style === 'destructive' ? ('danger' as const) : others.length > 1 ? ('secondary' as const) : ('primary' as const), testID: `ask-${n}`, run: () => b.onPress?.() })),
      ...(cancel ? [{ label: cancel.text ?? '', variant: red ? ('ghost' as const) : ('dangerText' as const), testID: 'ask-cancel', run: () => cancel.onPress?.() }] : []),
    ],
  });
}

/**
 * Shows the dialogs that useConfirm() and askFirst() ask for, one at a time (the next waits).
 * Mount it once near the root, inside ThemeProvider.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t: tr } = useTranslation();
  const [asks, setAsks] = useState<Ask[]>([]);
  // The last question shown stays on screen while its dialog closes.
  const [shown, setShown] = useState<Ask | null>(null);
  const current = asks[0];
  if (current && current !== shown) setShown(current);

  const add = useCallback((ask: Ask) => setAsks((list) => [...list, ask]), []);
  useEffect(() => {
    shownBy = add;
    return () => {
      if (shownBy === add) shownBy = null;
    };
  }, [add]);

  const confirm = useCallback<Confirm>(
    (o) =>
      new Promise<boolean>((resolve) =>
        add({
          title: o.title,
          body: o.body,
          testID: 'confirm-dialog',
          dismiss: () => resolve(false),
          buttons: [
            { label: o.confirmLabel, variant: o.destructive ? 'danger' : 'primary', testID: 'confirm-ok', run: () => resolve(true) },
            // Cancel is red words, except beside a red answer: there it stays plain, so the two are told apart.
            { label: o.cancelLabel ?? tr('common.cancel'), variant: o.destructive || o.cancelLabel ? 'ghost' : 'dangerText', testID: 'confirm-cancel', run: () => resolve(false) },
          ],
        }),
      ),
    [add, tr],
  );

  // A question is answered once, so a second tap changes nothing.
  const answered = useRef(new WeakSet<Ask>());
  const answer = useCallback((ask: Ask, run: () => void) => {
    if (answered.current.has(ask)) return;
    answered.current.add(ask);
    setAsks((list) => list.filter((item) => item !== ask));
    run();
  }, []);

  // Questions still open when the provider goes away are answered no.
  const open = useRef<Ask[]>([]);
  useEffect(() => {
    open.current = asks;
  }, [asks]);
  useEffect(
    () => () => {
      for (const ask of open.current) ask.dismiss();
    },
    [],
  );

  const ask = current ?? shown;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {ask ? (
        <Dialog
          visible={!!current}
          title={ask.title}
          body={ask.body}
          onClose={() => answer(ask, ask.dismiss)}
          testID={ask.testID}
          actions={ask.buttons.map((b) => ({ label: b.label, variant: b.variant, testID: b.testID, onPress: () => answer(ask, b.run) }))}
        />
      ) : null}
    </ConfirmContext.Provider>
  );
}

/**
 * `const confirm = useConfirm(); if (await confirm({ title, confirmLabel, destructive: true })) leave();`
 * Needs a ConfirmProvider above it; without one every answer is no.
 */
export function useConfirm(): Confirm {
  return useContext(ConfirmContext) ?? notMounted;
}
