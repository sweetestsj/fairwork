import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

type FormControlRole = 'textbox' | 'spinbutton' | 'combobox';

function isEditableInput(el: HTMLElement): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['radio', 'checkbox', 'button', 'submit', 'reset', 'hidden', 'file'].includes(type);
  }
  return false;
}

function matchesExpectedRole(el: HTMLElement, role?: FormControlRole): boolean {
  if (!role) return true;
  const tag = el.tagName.toUpperCase();
  const ariaRole = (el.getAttribute('role') ?? '').toLowerCase();

  if (role === 'combobox') {
    return tag === 'SELECT' || ariaRole === 'combobox';
  }
  if (role === 'spinbutton') {
    return (
      (tag === 'INPUT' && (el as HTMLInputElement).type.toLowerCase() === 'number') ||
      ariaRole === 'spinbutton'
    );
  }
  // textbox
  const inputType = tag === 'INPUT' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : '';
  return (
    tag === 'TEXTAREA' ||
    ariaRole === 'textbox' ||
    (tag === 'INPUT' && ['text', 'email', 'password', 'search', 'tel', 'url', ''].includes(inputType))
  );
}

/**
 * Finds an accessible form control by label text first, falling back to placeholder text
 * or ARIA role+name inside waitFor, optionally scoped to a container.
 */
export async function findFormControl(
  pattern: RegExp,
  role?: FormControlRole,
  container?: HTMLElement
): Promise<HTMLElement> {
  const q = container ? within(container) : screen;

  return waitFor(() => {
    const byLabel = q.queryAllByLabelText(pattern);
    const labelRoleMatch = byLabel.find((el) => matchesExpectedRole(el, role));
    if (labelRoleMatch) {
      return labelRoleMatch;
    }

    const byPlaceholder = q.queryAllByPlaceholderText(pattern);
    const placeholderRoleMatch = byPlaceholder.find((el) => matchesExpectedRole(el, role));
    if (placeholderRoleMatch) {
      return placeholderRoleMatch;
    }

    if (role) {
      const byRole = q.queryAllByRole(role, { name: pattern });
      if (byRole.length > 0) {
        return byRole[0];
      }
      // Safe single-label fallback (e.g., text input with inputMode="decimal" for numeric amount)
      const editableLabels = byLabel.filter(isEditableInput);
      if (editableLabels.length === 1) {
        return editableLabels[0];
      }
      const editablePlaceholders = byPlaceholder.filter(isEditableInput);
      if (editablePlaceholders.length === 1) {
        return editablePlaceholders[0];
      }
    } else {
      if (byLabel.length > 0) return byLabel[0];
      if (byPlaceholder.length > 0) return byPlaceholder[0];
    }

    throw new Error(
      `Could not find accessible form control matching ${pattern}${role ? ` (role: ${role})` : ''}`
    );
  });
}

/**
 * Selects an option for <select> controls (exact value -> case-insensitive text -> case-insensitive value)
 * or clears and types into text/number inputs and textareas.
 */
export async function fillControl(
  user: UserEvent,
  control: HTMLElement,
  value: string
): Promise<void> {
  if (control.tagName.toUpperCase() === 'SELECT') {
    const select = control as HTMLSelectElement;
    const options = Array.from(select.options);
    const trimmedLower = value.trim().toLowerCase();
    const matched =
      options.find((opt) => opt.value === value) ??
      options.find((opt) => opt.text.trim().toLowerCase() === trimmedLower) ??
      options.find((opt) => opt.value.trim().toLowerCase() === trimmedLower);
    await user.selectOptions(select, matched ? matched.value : value);
    return;
  }

  await user.clear(control);
  await user.type(control, value);
}

/**
 * Asserts that text items (strings or RegExps) appear in strict top-to-bottom DOM document order.
 */
export function expectDomOrder(orderedLabels: Array<string | RegExp>): void {
  const elements = orderedLabels.map((label) => {
    const matches = screen.getAllByText(label);
    return matches[0];
  });

  for (let i = 0; i < elements.length - 1; i++) {
    const relation = elements[i].compareDocumentPosition(elements[i + 1]);
    const isFollowing = Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!isFollowing) {
      throw new Error(
        `Expected "${String(orderedLabels[i])}" to appear before "${String(orderedLabels[i + 1])}" in DOM order`
      );
    }
  }
}

/**
 * Walks up el.parentElement from each node matching cardText until an ancestor contains
 * exactly 1 button matching buttonName (stops if > 1; throws if not found — zero blind [0] fallback).
 */
export function findButtonForCard(cardText: string | RegExp, buttonName: RegExp): HTMLElement {
  const matches = screen.getAllByText(cardText);

  for (const node of matches) {
    let el: HTMLElement | null = node.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const buttons = within(el).queryAllByRole('button', { name: buttonName });
      if (buttons.length === 1) {
        return buttons[0];
      }
      if (buttons.length > 1) {
        break;
      }
      el = el.parentElement;
    }
  }

  throw new Error(
    `Could not find a unique button matching ${buttonName} for card text ${String(cardText)}`
  );
}

/**
 * Locates the nearest edit container holding a Save/Update button:
 * returns closest form/dialog if present, otherwise walks up until a container
 * holds an input/textarea/select and exactly 1 matching Save/Update button.
 */
export function findEditContainer(saveButton: HTMLElement): HTMLElement {
  const formOrDialog = saveButton.closest('form, dialog, [role="dialog"]');
  if (formOrDialog instanceof HTMLElement) {
    return formOrDialog;
  }

  let el: HTMLElement | null = saveButton.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    const hasControl = el.querySelector('input, textarea, select') !== null;
    const saveButtons = within(el).queryAllByRole('button', { name: /save|update/i });
    if (hasControl && saveButtons.length === 1) {
      return el;
    }
    el = el.parentElement;
  }

  throw new Error('Could not locate edit container for Save/Update button');
}

/**
 * Finds the submit/action button associated with a form control by checking control.closest('form')
 * first, then walking up until an ancestor contains exactly 1 matching button.
 */
export function findSubmitButtonForControl(
  control: HTMLElement,
  buttonName: RegExp
): HTMLElement {
  const form = control.closest('form');
  if (form instanceof HTMLElement) {
    const formButtons = within(form).queryAllByRole('button', { name: buttonName });
    if (formButtons.length === 1) {
      return formButtons[0];
    }
    if (formButtons.length > 1) {
      const submitBtn = formButtons.find(
        (btn) => (btn as HTMLButtonElement).type.toLowerCase() === 'submit'
      );
      if (submitBtn) {
        return submitBtn;
      }
    }
  }

  let el: HTMLElement | null = control.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    const buttons = within(el).queryAllByRole('button', { name: buttonName });
    if (buttons.length === 1) {
      return buttons[0];
    }
    if (buttons.length > 1) {
      break;
    }
    el = el.parentElement;
  }

  throw new Error(
    `Could not find a unique button matching ${buttonName} associated with form control`
  );
}

/**
 * Awaits an element matching either rendered text or an input/textarea/select display value.
 */
export async function findTextOrDisplayValue(
  matcher: string | RegExp,
  container?: HTMLElement
): Promise<HTMLElement> {
  const q = container ? within(container) : screen;
  return waitFor(() => {
    const match = q.queryAllByText(matcher)[0] ?? q.queryAllByDisplayValue(matcher)[0];
    if (!match) {
      throw new Error(`Could not find text or display value matching ${String(matcher)}`);
    }
    return match;
  });
}

/**
 * Selects a tip preset (e.g. $10, $20) via preset button/radio, <select>, or fallback button/radio.
 */
export async function selectTipPreset(user: UserEvent, dollars: number): Promise<void> {
  const exactRegex = new RegExp(`^\\+?\\$${dollars}(\\.00)?(\\s*tip)?$`, 'i');
  const containsDollarRegex = new RegExp(`\\$${dollars}(?:\\.00)?\\b`, 'i');
  const excludeActionRegex = /complete|approve|pay|submit/i;

  type PresetTarget =
    | { kind: 'click'; el: HTMLElement }
    | { kind: 'select'; el: HTMLSelectElement; optionValue: string };

  const target = await waitFor<PresetTarget>(() => {
    const exactButton = screen.queryAllByRole('button', { name: exactRegex })[0];
    if (exactButton) {
      return { kind: 'click', el: exactButton };
    }
    const exactRadio = screen.queryAllByRole('radio', { name: exactRegex })[0];
    if (exactRadio) {
      return { kind: 'click', el: exactRadio };
    }

    const tipSelect = (
      screen.queryAllByLabelText(/tip/i).find((el) => el.tagName.toUpperCase() === 'SELECT') ??
      screen
        .queryAllByRole('combobox', { name: /tip/i })
        .find((el) => el.tagName.toUpperCase() === 'SELECT')
    ) as HTMLSelectElement | undefined;
    if (tipSelect) {
      const matchedOpt = Array.from(tipSelect.options).find(
        (opt) =>
          opt.value === String(dollars) ||
          opt.value === `${dollars}.00` ||
          opt.value === String(dollars * 100) ||
          containsDollarRegex.test(opt.text)
      );
      if (matchedOpt) {
        return { kind: 'select', el: tipSelect, optionValue: matchedOpt.value };
      }
    }

    const candidates = [
      ...screen.queryAllByRole('button'),
      ...screen.queryAllByRole('radio'),
    ];
    const fallback = candidates.find((el) => {
      const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
      return containsDollarRegex.test(label) && !excludeActionRegex.test(label);
    });
    if (fallback) {
      return { kind: 'click', el: fallback };
    }

    throw new Error(`Could not locate an accessible $${dollars} tip preset control`);
  });

  if (target.kind === 'select') {
    await user.selectOptions(target.el, target.optionValue);
  } else {
    await user.click(target.el);
  }
}

function queryVisibleCustomTipInput(): HTMLInputElement | null {
  const candidates: HTMLElement[] = [
    ...screen.queryAllByLabelText(/custom tip|tip amount|tip/i),
    ...screen.queryAllByPlaceholderText(/custom tip|tip amount|custom|tip/i),
    ...screen.queryAllByRole('spinbutton', { name: /custom tip|tip/i }),
    ...screen.queryAllByRole('textbox', { name: /custom tip|tip/i }),
  ];

  for (const el of candidates) {
    if (el.tagName.toUpperCase() !== 'INPUT') continue;
    const input = el as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    if (['radio', 'checkbox', 'button', 'submit', 'reset', 'hidden', 'file'].includes(type)) {
      continue;
    }
    return input;
  }
  return null;
}

/**
 * Enters a custom tip amount into the visible custom tip <input> (clicking a "Custom" toggle
 * button/radio first if the custom input is conditionally hidden) and returns the input element.
 */
export async function enterCustomTip(user: UserEvent, amount: string): Promise<HTMLElement> {
  const initial = await waitFor<{ input: HTMLInputElement | null; toggle: HTMLElement | null }>(
    () => {
      const input = queryVisibleCustomTipInput();
      if (input) {
        return { input, toggle: null };
      }
      const toggle =
        screen.queryAllByRole('button', { name: /custom/i })[0] ??
        screen.queryAllByRole('radio', { name: /custom/i })[0] ??
        null;
      if (toggle) {
        return { input: null, toggle };
      }
      throw new Error('Could not find custom tip input or Custom tip toggle');
    }
  );

  let input = initial.input;
  if (!input && initial.toggle) {
    await user.click(initial.toggle);
    input = await waitFor(() => {
      const found = queryVisibleCustomTipInput();
      if (!found) {
        throw new Error('Custom tip input did not appear after selecting Custom');
      }
      return found;
    });
  }

  if (!input) {
    throw new Error('Could not locate custom tip input');
  }

  await fillControl(user, input, amount);
  return input;
}

/**
 * Waits until AuthContext has hydrated the authenticated user (navigation renders Logout/Sign Out).
 */
export async function waitForAuthHydrated(): Promise<void> {
  const nav = await screen.findByRole('navigation');
  await within(nav).findByRole('button', { name: /logout|sign out/i });
}

/**
 * Selects a star rating (1-5) via accessible radio/button/select controls.
 */
export async function selectStarRating(user: UserEvent, stars: number): Promise<void> {
  const starRegex = new RegExp(
    `^${stars}(\\s*star)?s?$|rate\\s*${stars}|${stars}\\s*out\\s*of\\s*5`,
    'i'
  );

  type RatingTarget =
    | { kind: 'click'; el: HTMLElement }
    | { kind: 'select'; el: HTMLSelectElement };

  const target = await waitFor<RatingTarget>(() => {
    const radio = screen.queryByRole('radio', { name: starRegex });
    if (radio) return { kind: 'click', el: radio };

    const button = screen.queryByRole('button', { name: starRegex });
    if (button) return { kind: 'click', el: button };

    const select = screen.queryByLabelText(/rating|stars/i);
    if (select && select.tagName.toUpperCase() === 'SELECT') {
      return { kind: 'select', el: select as HTMLSelectElement };
    }

    const allButtons = screen.queryAllByRole('button');
    const match = allButtons.find((btn) => {
      const label = btn.getAttribute('aria-label') || btn.textContent || '';
      return starRegex.test(label.trim());
    });
    if (match) return { kind: 'click', el: match };

    throw new Error(`Could not locate an accessible ${stars}-star rating control`);
  });

  if (target.kind === 'select') {
    await user.selectOptions(target.el, String(stars));
  } else {
    await user.click(target.el);
  }
}
