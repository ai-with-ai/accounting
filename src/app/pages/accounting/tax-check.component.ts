import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { extractPdfItems } from '../../utils/pdf-text';
import { parseTaxPdf } from '../../utils/tax-pdf-parse';
import {
  CheckResult, ExpectedModel, ReadTaxModel, TaxModelId, checkIdentity, checkModel, readConsistency,
} from '../../utils/tax-validate';

type Phase = 'idle' | 'reading' | 'error' | 'loaded';

/** Figures of the document once the user has validated it: what was read per box and which boxes do not match. */
export interface TaxFigures {
  found: Partial<Record<string, number>>;
  mismatched: number[];
  /** Modelo 349: the base the document has for each operator row of the table (null = not in the document). */
  operatorBases?: (number | null)[];
}

/**
 * Bottom area of a tax model modal: the user drops a filled-in model (PDF) and the app checks, first, that it is the
 * right model and period and, on request, that every figure matches what the invoices say.
 *
 * The document is read in the browser from the text layer of the PDF (box numbers and amounts have fixed positions in the
 * official forms), so nothing is uploaded and the reading is exact.
 */
@Component({
  selector: 'app-tax-check',
  imports: [DecimalPipe, TranslatePipe],
  templateUrl: './tax-check.component.html',
  host: { class: 'block h-full' },
})
export class TaxCheckComponent {
  readonly model = input.required<TaxModelId>();
  readonly year = input.required<number>();
  readonly quarter = input.required<number>();
  /** What the app computes for this model and period. */
  readonly expected = input.required<ExpectedModel>();

  /** Boxes the modal already shows (with the document's figure next to them) in its own table: their differences are not repeated in the summary unless they carry extra information. */
  readonly tableBoxes = input<readonly number[]>([]);
  /** Same for the operator rows of the 349 table (a base that differs, or an operator the document lacks). */
  readonly tableOperators = input(false);
  /** A document to load as soon as it is set (an uploaded model opened from the list). */
  readonly preload = input<File | null>(null);

  /** Issues worth spelling out in the summary. */
  listedIssues = computed(() => (this.result()?.issues ?? []).filter(i => !(i.kind === 'box' && !i.fromInput && this.tableBoxes().includes(i.box))
    && !(this.tableOperators() && (i.kind === 'operatorBase' || i.kind === 'operatorMissing'))));

  dragging = signal(false);
  phase = signal<Phase>('idle');
  fileName = signal('');
  readError = signal('');
  read = signal<ReadTaxModel | null>(null);
  /** False when what was read does not add up (the PDF is not the unmodified official form, or the layout changed). */
  reliable = signal(true);
  problems = signal<string[]>([]);
  /** Set by "Validar datos"; the result then follows the figures of the modal (period, carry-overs…). */
  validated = signal(false);
  private loadId = 0;

  /** Is the document the model and period that are open? Recomputed when the user changes the period. */
  identity = computed(() => {
    const r = this.read();
    return r ? checkIdentity(r, this.model(), this.year(), this.quarter()) : null;
  });

  result = computed<CheckResult | null>(() => {
    const r = this.read();
    return r && this.reliable() && this.validated() && this.identity()?.ok ? checkModel(this.model(), this.expected(), r) : null;
  });

  /** Emits the figures read (null until validated, or when the document is removed) so the modal can show them in its table. */
  readonly figures = output<TaxFigures | null>();

  constructor() {
    effect(() => {
      const file = this.preload();
      if (file) untracked(() => this.load(file));
    });
    effect(() => {
      const res = this.result();
      const r = this.read();
      this.figures.emit(res && r
        ? {
          found: r.boxes,
          mismatched: res.issues.flatMap(i => i.kind === 'box' ? [i.box] : []),
          operatorBases: res.operatorRows?.map(o => o.found),
        }
        : null);
    });
  }

  onOver(e: DragEvent) { e.preventDefault(); this.dragging.set(true); }
  onLeave(e: DragEvent) { e.preventDefault(); this.dragging.set(false); }

  onDrop(e: DragEvent) {
    e.preventDefault();
    this.dragging.set(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) this.load(file);
  }

  onPicked(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.load(file);
  }

  reset() {
    this.loadId++;
    this.phase.set('idle');
    this.fileName.set('');
    this.readError.set('');
    this.read.set(null);
    this.reliable.set(true);
    this.problems.set([]);
    this.validated.set(false);
  }

  private load(file: File) {
    this.reset();
    this.fileName.set(file.name);
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) { this.fail('ACCOUNTING.CHECK.ERR_NOT_PDF'); return; }
    if (file.size > 10 * 1024 * 1024) { this.fail('ACCOUNTING.CHECK.ERR_TOO_BIG'); return; }
    this.phase.set('reading');
    const id = this.loadId;
    this.readDocument(file).then(
      read => {
        if (id !== this.loadId) return;                       // another document was dropped meanwhile
        const expected = this.model();
        // A correct form adds up. If it does not, the PDF is not the unmodified official one: do not trust the figures.
        const problems = read.model === expected ? readConsistency(expected, read) : [];
        this.read.set(read);
        this.problems.set(problems);
        this.reliable.set(problems.length === 0);
        this.phase.set('loaded');
      },
      (err: unknown) => {
        if (id !== this.loadId) return;
        this.fail(err instanceof Error && err.message === 'NO_TEXT' ? 'ACCOUNTING.CHECK.ERR_NO_TEXT' : 'ACCOUNTING.CHECK.ERR_READ');
      },
    );
  }

  /** PDF → data. Protected so that tests can replace it. */
  protected async readDocument(file: File): Promise<ReadTaxModel> {
    const pages = await extractPdfItems(new Uint8Array(await file.arrayBuffer()));
    if (!pages.some(p => p.length)) throw new Error('NO_TEXT');   // a scan: there is no text to read
    return parseTaxPdf(pages);
  }

  private fail(key: string) {
    this.readError.set(key);
    this.phase.set('error');
  }

  /** "Validar datos": compares every figure of the document with the expected one. */
  validate() {
    const r = this.read();
    if (!r || !this.reliable() || !this.identity()?.ok) return;
    this.validated.set(true);
  }

  /** Box labels live in the translations: ACCOUNTING.CHECK.BOX.<model>.<box>. */
  boxLabel(box: number): string {
    return `ACCOUNTING.CHECK.BOX.${this.model()}.${box}`;
  }
}
