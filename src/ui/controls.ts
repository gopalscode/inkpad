/** Small form controls shared by the tool options and colour picker. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/** Label on the left, value readout on the right, slider underneath. */
export function slider(
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  format: (v: number) => string,
  onInput: (v: number) => void,
): { root: HTMLElement; set: (v: number) => void } {
  const root = el('label', 'opt-slider');
  const head = el('span', 'opt-row');
  const name = el('span', 'opt-label', label);
  const out = el('span', 'opt-value');
  head.append(name, out);
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  const set = (v: number) => {
    input.value = String(v);
    out.textContent = format(v);
  };
  set(value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = format(v);
    onInput(v);
  });
  root.append(head, input);
  return { root, set };
}

/** Two or more mutually exclusive options. */
export function segmented<T extends string>(
  label: string,
  options: [T, string][],
  value: T,
  onPick: (v: T) => void,
): HTMLElement {
  const root = el('div', 'opt-seg');
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-label', label);
  const buttons = options.map(([v, text]) => {
    const b = el('button', '', text);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(v === value));
    b.addEventListener('click', () => {
      for (const o of buttons) o.setAttribute('aria-checked', String(o === b));
      onPick(v);
    });
    return b;
  });
  root.append(...buttons);
  return root;
}

export function toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const root = el('label', 'opt-row opt-toggle');
  const input = el('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = value;
  input.addEventListener('change', () => onChange(input.checked));
  root.append(el('span', 'opt-label', label), input);
  return root;
}
