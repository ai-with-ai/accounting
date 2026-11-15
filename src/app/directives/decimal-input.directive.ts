import { Directive, ElementRef, HostListener, effect, inject, input, output } from '@angular/core';

/**
 * Decimal amount field for Spanish users: the decimal separator is ALWAYS shown as a comma, and typing "." (or the keypad's
 * decimal key) writes ",". The model stays a plain string with a dot ("12.5"), the way the rest of the code reads amounts.
 *
 *   <input appDecimal [decimalValue]="value" (decimalChange)="value = $event" />
 *
 * It is a text input (a type="number" one shows the separator of the browser's locale and cannot be remapped).
 * Only digits and one comma are kept.
 */
@Directive({
  selector: 'input[appDecimal]',
  host: { type: 'text', inputmode: 'decimal', autocomplete: 'off' },
})
export class DecimalInputDirective {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;

  /** Current value of the model (dot as decimal separator). */
  readonly decimalValue = input<string | number | null | undefined>('');
  /** Emits the new model value (dot as decimal separator) as the user types. */
  readonly decimalChange = output<string>();

  constructor() {
    effect(() => {
      const model = String(this.decimalValue() ?? '');
      // Do not touch the box while it already shows this value (e.g. "1," while typing "1.").
      if (toModel(this.el.value) !== model) this.el.value = toView(model);
    });
  }

  /** "." (and the keypad's decimal key) is typed as ",". */
  @HostListener('keydown', ['$event'])
  onKeydown(e: KeyboardEvent) {
    if ((e.key !== '.' && e.code !== 'NumpadDecimal') || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = this.el;
    if (a === null || b === null) return;
    this.el.value = value.slice(0, a) + ',' + value.slice(b);
    this.el.setSelectionRange(a + 1, a + 1);
    this.el.dispatchEvent(new Event('input'));
  }

  /** Typing, pasting, dropping…: keep only digits and a single comma. */
  @HostListener('input')
  onInput() {
    const raw = this.el.value;
    const clean = sanitize(raw);
    if (clean !== raw) {
      const caret = (this.el.selectionStart ?? raw.length) - (raw.length - clean.length);
      this.el.value = clean;
      this.el.setSelectionRange(Math.max(0, caret), Math.max(0, caret));
    }
    this.decimalChange.emit(toModel(clean));
  }
}

function sanitize(v: string): string {
  const s = v.replace(/\./g, ',').replace(/[^\d,]/g, '');
  const i = s.indexOf(',');
  return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, '');
}
const toModel = (view: string) => sanitize(view).replace(',', '.');
const toView = (model: string) => model.replace('.', ',');
