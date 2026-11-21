import { Component, ElementRef, HostListener, inject, signal, computed, effect, viewChild, OnInit, PLATFORM_ID } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet, formatDate, formatNumber, isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { Subscription, firstValueFrom } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { XLSX_MIME, XlsxCell, buildXlsx } from '../../utils/xlsx';
import { PDF_MIME } from '../../utils/pdf';
import { buildModelo303Pdf } from '../../utils/modelo303-pdf';
import { TaxCheckComponent, TaxFigures } from './tax-check.component';
import { extractPdfItems } from '../../utils/pdf-text';
import { parseTaxPdf } from '../../utils/tax-pdf-parse';
import { UploadedModel, taxModelName } from '../../utils/tax-model-name';
import { DecimalInputDirective } from '../../directives/decimal-input.directive';
import { ExpectedModel, ReadTaxModel, TaxModelId, checkIdentity, checkModel, readConsistency } from '../../utils/tax-validate';
import { buildModelo130Pdf } from '../../utils/modelo130-pdf';
import { FORMULAS_130, computeModelo130 } from '../../utils/irpf130';
import { buildModelo349Pdf } from '../../utils/modelo349-pdf';
import { CLAVES_349, Intra349Operator, computeModelo349, intraGroups } from '../../utils/intra349';
import { FORMULAS_303, VAT_RATE_BOXES, VatInvoice, computeModelo303, declarationQuarter, inVatPeriod } from '../../utils/vat303';
import { buildModelo390Pdf } from '../../utils/modelo390-pdf';
import { FORMULAS_390, RATE_BOXES_390, computeModelo390 } from '../../utils/vat390';

interface UserRecord {
  ID: number;
  CREATED: string;
  MODIFIED: string | null;
  NICK: string;
  EMAIL: string;
  NAME: string | null;
  SURNAME: string | null;
  PROFILE: string;
  STATUS: 'ACTIVE' | 'INACTIVE' | 'PENDING';
  INVOICE_COUNT: number;
}

interface InvoiceRecord {
  ID: number;
  INVOICE_DATE: string;
  INVOICE_YEAR: number;
  INVOICE_QUARTER: number;
  INTRA_COMMUNITY?: number;      // 1 = intra-community operation
  INTRA_TYPE?: 'GOOD' | 'SERVICE' | null;   // goods or services (only when INTRA_COMMUNITY)
  TOPIC: string;
  CARD: string;
  CONCEPT: string;
  STATUS: string;
  DOCUMENT: string | null;   // original file name of the attachment
  HAS_FILE: number;          // 1 when a file is stored for this invoice
  DOC_MIME: string | null;
  DOC_SIZE: number | null;
  TYPE: 'INGRESO' | 'GASTO' | 'ACTIVO';
  TOTAL_AMOUNT: string;
  VAT_RATE: number;
  VAT_AMOUNT: string;
  BASE_AMOUNT: string;
  AMORT_PCT: number | null;
  COMMENT_COUNT: number;     // comments written on the invoice
  UNREAD_COUNT: number;      // of those, written by others and not read yet by the current user
  UNREAD_PREVIEW?: string | null;   // latest unread comment: first 15 chars + "..." if longer
}

type EditKey =
  | 'INVOICE_DATE' | 'TOPIC' | 'CARD' | 'CONCEPT' | 'STATUS' | 'TYPE' | 'INTRA_COMMUNITY' | 'INTRA_TYPE'
  | 'TOTAL_AMOUNT' | 'VAT_RATE' | 'VAT_AMOUNT' | 'BASE_AMOUNT' | 'AMORT_PCT';
type InvoiceForm = Record<EditKey, string>;

interface EditField {
  key: EditKey;
  labelKey: string;
  kind: 'date' | 'text' | 'money' | 'percent' | 'enum' | 'toggle';   // toggle: form value is '1' or '0'
  group?: string;   // i18n enum group when kind === 'enum'
}

interface Change { labelKey: string; from: string; to: string; }

interface InvoiceComment { ID: number; CREATED: string; COMMENT: string; AUTHOR: string; }

/** A filterable column: `text` returns what the user sees in that cell (translated/formatted). */
interface Column<T> {
  key: string;
  labelKey: string;
  text: (row: T) => string;
  /** Enum columns are filtered with a multiselect dropdown instead of a text field. */
  enumGroup?: string;               // i18n group under ACCOUNTING.ENUM
  enumValues?: readonly string[];   // every value of the DB enum
  raw?: (row: T) => string;         // the raw enum value of the row
}

/** Lowercase + strip accents so "alquiler" matches "Alquiler" and "gestion" matches "gestión". */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

const money = (v: string) => `${v} ${formatNumber(Number(v), 'en-US', '1.2-2')}`;
const dateTime = (v: string | null) => (v ? formatDate(v, 'yyyy-MM-dd HH:mm', 'en-US') : '');

@Component({
  selector: 'app-accounting',
  standalone: true,
  imports: [TranslatePipe, DatePipe, DecimalPipe, NgTemplateOutlet, TaxCheckComponent, DecimalInputDirective],
  templateUrl: './accounting.component.html',
})
export class AccountingComponent implements OnInit {
  private translate  = inject(TranslateService);
  private http       = inject(HttpClient);
  private auth       = inject(AuthService);
  private platformId = inject(PLATFORM_ID);

  /** Fixed navbar height (h-16). */
  private static readonly NAVBAR_PX = 64;
  private stickyTop = viewChild<ElementRef<HTMLElement>>('stickyTop');
  private stickyTabs = viewChild<ElementRef<HTMLElement>>('stickyTabs');
  /** Where the filter/summary block sticks: below the navbar and the tab bar. */
  stickyBlockTop = signal(AccountingComponent.NAVBAR_PX);
  /** Distance from the viewport top where the invoices table header sticks: navbar + tabs + the sticky filter/summary block. */
  stickyOffset = signal(AccountingComponent.NAVBAR_PX);

  private trackStickyHeight = effect(onCleanup => {
    const tabs = this.stickyTabs()?.nativeElement;
    const block = this.stickyTop()?.nativeElement;
    if (!isPlatformBrowser(this.platformId) || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const top = AccountingComponent.NAVBAR_PX + (tabs?.offsetHeight ?? 0);
      this.stickyBlockTop.set(top);
      this.stickyOffset.set(top + (block?.offsetHeight ?? 0));
    };
    update();
    const ro = new ResizeObserver(update);
    if (tabs) ro.observe(tabs);
    if (block) ro.observe(block);
    onCleanup(() => ro.disconnect());
  });

  /** A customer only has their own invoices: no user list, no "back to the list" link. */
  readonly canBrowseUsers = this.auth.getProfile() !== 'CUSTOMER';

  users   = signal<UserRecord[]>([]);
  loading = signal(true);
  error   = signal(false);

  selectedUser    = signal<UserRecord | null>(null);
  invoices        = signal<InvoiceRecord[]>([]);
  invoicesLoading = signal(false);
  invoicesError   = signal(false);

  topicOptions = [
    { value: 'ALL',  labelKey: 'ACCOUNTING.FILTER_ALL' },
    { value: 'WORK', labelKey: 'ACCOUNTING.FILTER_WORK' },
    { value: 'RENT', labelKey: 'ACCOUNTING.FILTER_RENT' },
  ] as const;
  // ── Invoice table filters (persisted in localStorage, restored on the next visit) ──
  private static readonly FILTERS_KEY = 'accounting.invoices.filters';
  private readonly savedFilters = this.loadFilters();

  topicFilter = signal<'ALL' | 'WORK' | 'RENT'>(this.savedFilters.topic);

  /** Fiscal year dropdown next to the page title: 0 = all years. */
  readonly yearOptions = [0, 2023, 2024, 2025, 2026] as const;
  yearFilter = signal<number>(0);

  setYearFilter(value: string) {
    this.yearFilter.set(Number(value) || 0);
  }

  // Same order as the <th> cells in the template.
  userColumns: Column<UserRecord>[] = [
    { key: 'id',       labelKey: 'ACCOUNTING.COL_ID',       text: u => String(u.ID) },
    { key: 'nick',     labelKey: 'ACCOUNTING.COL_NICK',     text: u => u.NICK },
    { key: 'email',    labelKey: 'ACCOUNTING.COL_EMAIL',    text: u => u.EMAIL },
    { key: 'name',     labelKey: 'ACCOUNTING.COL_NAME',     text: u => `${u.NAME ?? ''} ${u.SURNAME ?? ''}` },
    { key: 'profile',  labelKey: 'ACCOUNTING.COL_PROFILE',  text: u => u.PROFILE },
    { key: 'status',   labelKey: 'ACCOUNTING.COL_STATUS',   text: u => this.t('USER_STATUS', u.STATUS),
      enumGroup: 'USER_STATUS', enumValues: ['ACTIVE', 'INACTIVE', 'PENDING'], raw: u => u.STATUS },
    { key: 'created',  labelKey: 'ACCOUNTING.COL_CREATED',  text: u => dateTime(u.CREATED) },
    { key: 'modified', labelKey: 'ACCOUNTING.COL_MODIFIED', text: u => dateTime(u.MODIFIED) },
    { key: 'invoices', labelKey: 'ACCOUNTING.COL_INVOICES', text: u => String(u.INVOICE_COUNT ?? 0) },
  ];

  invoiceColumns: Column<InvoiceRecord>[] = [
    { key: 'id',       labelKey: 'ACCOUNTING.COL_ID',         text: i => String(i.ID) },
    { key: 'intern',   labelKey: 'ACCOUNTING.COL_INTRA_COMMUNITY', text: i => this.t('INT_KIND', this.intKind(i)),
      enumGroup: 'INT_KIND', enumValues: ['NATIONAL', 'INTRA_GOOD', 'INTRA_SERVICE', 'NULL'], raw: i => this.intKind(i) },
    { key: 'date',     labelKey: 'ACCOUNTING.COL_DATE',       text: i => i.INVOICE_DATE },
    { key: 'quarter',  labelKey: 'ACCOUNTING.COL_QUARTER',    text: i => `${i.INVOICE_YEAR} T${i.INVOICE_QUARTER}` },
    { key: 'topic',    labelKey: 'ACCOUNTING.COL_TOPIC',      text: i => this.t('TOPIC', i.TOPIC),
      enumGroup: 'TOPIC', enumValues: ['WORK', 'RENT'], raw: i => i.TOPIC },
    { key: 'card',     labelKey: 'ACCOUNTING.COL_CARD',       text: i => this.t('CARD', i.CARD),
      enumGroup: 'CARD', enumValues: ['REVOLUT', 'ING_WORK', 'ING_PERSONAL', 'TRADE_REPUBLIC'], raw: i => i.CARD },
    { key: 'concept',  labelKey: 'ACCOUNTING.COL_CONCEPT',    text: i => this.t('CONCEPT', i.CONCEPT),
      enumGroup: 'CONCEPT', enumValues: ['CARLOS', 'SS', 'FENERO', 'BUY', 'AUREN'], raw: i => i.CONCEPT },
    { key: 'status',   labelKey: 'ACCOUNTING.COL_STATUS',     text: i => this.t('INVOICE_STATUS', i.STATUS),
      enumGroup: 'INVOICE_STATUS',
      enumValues: ['PENDING', 'EN_AUREN', 'PRESENTADO_T1', 'PRESENTADO_T2', 'PRESENTADO_T3', 'PRESENTADO_T4'],
      raw: i => i.STATUS },
    { key: 'document', labelKey: 'ACCOUNTING.COL_DOCUMENT',   text: i => i.DOCUMENT ?? '' },
    { key: 'type',     labelKey: 'ACCOUNTING.COL_TYPE',       text: i => this.t('TYPE', i.TYPE),
      enumGroup: 'TYPE', enumValues: ['INGRESO', 'GASTO', 'ACTIVO'], raw: i => i.TYPE },
    { key: 'total',    labelKey: 'ACCOUNTING.COL_TOTAL',      text: i => money(i.TOTAL_AMOUNT) },
    { key: 'vatRate',  labelKey: 'ACCOUNTING.COL_VAT_RATE',   text: i => `${i.VAT_RATE}%` },
    { key: 'vatAmt',   labelKey: 'ACCOUNTING.COL_VAT_AMOUNT', text: i => money(i.VAT_AMOUNT) },
    { key: 'base',     labelKey: 'ACCOUNTING.COL_BASE',       text: i => money(i.BASE_AMOUNT) },
    { key: 'amort',    labelKey: 'ACCOUNTING.COL_AMORT',      text: i => (i.AMORT_PCT === null ? '' : `${i.AMORT_PCT}%`) },
    { key: 'comments', labelKey: 'ACCOUNTING.COL_COMMENT',     text: i => String(i.COMMENT_COUNT ?? 0) },
  ];

  /** Per-column filter text, keyed by Column.key. */
  userFilters    = signal<Record<string, string | undefined>>({});
  invoiceFilters = signal<Record<string, string | undefined>>(this.savedFilters.text);

  /** Selected values of enum columns, keyed "users.<key>" / "invoices.<key>". Empty = no filtering. */
  enumFilters = signal<Record<string, string[] | undefined>>(this.savedFilters.enums);

  /** The multiselect panel currently open (position: fixed so the table's overflow can't clip it). */
  openDropdown = signal<{ prefix: string; col: Column<any>; top: number; left: number; minWidth: number } | null>(null);

  // ── Invoice column visibility (persisted in localStorage) ───────────────────
  private static readonly HIDDEN_COLS_KEY = 'accounting.invoices.hiddenColumns';
  /** Hidden until the user chooses otherwise (Tema and Tarjeta); a saved choice always wins. */
  private static readonly DEFAULT_HIDDEN_COLS = ['topic', 'card'];

  /** Keys of the invoice columns the user chose to hide. */
  hiddenInvoiceCols = signal<string[]>(this.loadHiddenCols());
  visibleColCount   = computed(() => this.invoiceColumns.length - this.hiddenInvoiceCols().length);
  columnsMenu       = signal<{ top: number; right: number } | null>(null);

  /** Columns whose content is short: they shrink to fit (see .col-id in tailwind.input.css). */
  /**
   * What the INT column shows, calculated from INTRA_COMMUNITY and INTRA_TYPE:
   * national, intra-community goods / services, or NULL (intra-community but goods / services not stated yet).
   */
  intKind(i: InvoiceRecord): 'NATIONAL' | 'INTRA_GOOD' | 'INTRA_SERVICE' | 'NULL' {
    if (!i.INTRA_COMMUNITY) return 'NATIONAL';
    return i.INTRA_TYPE === 'GOOD' ? 'INTRA_GOOD' : i.INTRA_TYPE === 'SERVICE' ? 'INTRA_SERVICE' : 'NULL';
  }

  isNarrowCol(key: string): boolean {
    return ['id', 'intern', 'quarter', 'vatRate', 'amort'].includes(key);
  }

  isColVisible(key: string): boolean {
    return !this.hiddenInvoiceCols().includes(key);
  }

  toggleColumn(key: string) {
    this.hiddenInvoiceCols.update(h => (h.includes(key) ? h.filter(k => k !== key) : [...h, key]));
    try {
      localStorage.setItem(AccountingComponent.HIDDEN_COLS_KEY, JSON.stringify(this.hiddenInvoiceCols()));
    } catch { /* storage unavailable: keep it in memory only */ }
  }

  toggleColumnsMenu(event: Event) {
    event.stopPropagation();
    if (this.columnsMenu()) { this.columnsMenu.set(null); return; }
    this.openDropdown.set(null);
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.columnsMenu.set({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  }

  private loadHiddenCols(): string[] {
    try {
      const raw = globalThis.localStorage?.getItem(AccountingComponent.HIDDEN_COLS_KEY);
      if (raw === null || raw === undefined) return [...AccountingComponent.DEFAULT_HIDDEN_COLS];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string') : [];
    } catch {
      return [...AccountingComponent.DEFAULT_HIDDEN_COLS];
    }
  }

  private saveFilters = effect(() => {
    const enums = Object.fromEntries(Object.entries(this.enumFilters()).filter(([k, v]) => k.startsWith('invoices.') && v?.length));
    const text = Object.fromEntries(Object.entries(this.invoiceFilters()).filter(([, v]) => v));
    try {
      localStorage.setItem(AccountingComponent.FILTERS_KEY,
        JSON.stringify({ topic: this.topicFilter(), text, enums, dateRange: this.dateRange() }));
    } catch { /* storage unavailable: filters live in memory only */ }
  });

  private loadFilters() {
    const out = {
      topic: 'WORK' as 'ALL' | 'WORK' | 'RENT',
      text: {} as Record<string, string | undefined>,
      enums: {} as Record<string, string[] | undefined>,
      dateRange: { from: '', to: '' },
    };
    try {
      const raw = globalThis.localStorage?.getItem(AccountingComponent.FILTERS_KEY);
      if (!raw) return out;
      const s = JSON.parse(raw);
      if (['ALL', 'WORK', 'RENT'].includes(s.topic)) out.topic = s.topic;
      for (const [k, v] of Object.entries(s.text ?? {})) if (typeof v === 'string') out.text[k] = v;
      for (const [k, v] of Object.entries(s.enums ?? {})) {
        if (k.startsWith('invoices.') && Array.isArray(v)) out.enums[k] = v.filter(x => typeof x === 'string');
      }
      if (typeof s.dateRange?.from === 'string' && typeof s.dateRange?.to === 'string') out.dateRange = { from: s.dateRange.from, to: s.dateRange.to };
    } catch { /* corrupt or unavailable: start without filters */ }
    return out;
  }

  /** Rows on screen that have an attachment: what the "download attachments" button zips. */
  rowsWithFile = computed(() => this.filteredInvoices().filter(i => i.HAS_FILE));
  zipBusy = signal(false);

  /** Downloads a zip with the attachments of the rows on screen, in the same folder layout as the server. */
  downloadAttachments() {
    this.downloadZip(this.rowsWithFile().map(i => i.ID));
  }

  private downloadZip(ids: number[], label?: string) {
    const user = this.selectedUser();
    if (!user || !ids.length || this.zipBusy()) return;
    this.zipBusy.set(true);
    this.docError.set('');
    this.http.post(`/api/accounting/users/${user.ID}/documents`, { ids }, { headers: this.headers(), responseType: 'blob' }).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const a = globalThis.document.createElement('a');
        a.href = url;
        const base = label ?? `${this.translate.instant('ACCOUNTING.ZIP_FILE')}-${user.NICK}`;
        a.download = `${base.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        this.zipBusy.set(false);
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.zipBusy.set(false);
        this.docError.set('ACCOUNTING.ERR_DOWNLOAD');
      },
    });
  }

  /** Downloads an Excel with what the table shows now: filtered rows, visible columns, in column order. */
  exportExcel() {
    const user = this.selectedUser();
    const cols = this.invoiceColumns.filter(c => this.isColVisible(c.key));
    const rows = this.filteredInvoices();
    if (!user || !cols.length || !rows.length) return;

    const cell = (c: Column<InvoiceRecord>, i: InvoiceRecord): XlsxCell => {
      switch (c.key) {
        case 'id':      return i.ID;
        case 'date':    return { date: i.INVOICE_DATE };
        case 'vatRate': return i.VAT_RATE;
        case 'amort':   return i.AMORT_PCT;
        case 'comments': return i.COMMENT_COUNT ?? 0;
        case 'total':   return { money: Number(i.TOTAL_AMOUNT) };
        case 'vatAmt':  return { money: Number(i.VAT_AMOUNT) };
        case 'base':    return { money: Number(i.BASE_AMOUNT) };
        default:        return c.text(i);   // quarter, document and the translated enums
      }
    };

    const bytes = buildXlsx(
      this.translate.instant('ACCOUNTING.EXPORT_SHEET'),
      cols.map(c => this.translate.instant(c.labelKey)),
      rows.map(i => cols.map(c => cell(c, i))),
    );
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `${this.translate.instant('ACCOUNTING.EXPORT_FILE')}-${user.NICK.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // Re-evaluate filters when the language changes (translated enum values are searchable).
  private lang = toSignal(this.translate.onLangChange, { initialValue: null });

  filteredUsers = computed(() => {
    this.lang();
    return this.applyFilters(this.users(), this.userColumns, this.userFilters(), 'users');
  });

  filteredInvoices = computed(() => {
    this.lang();
    const topic = this.topicFilter();
    const year = this.yearFilter();
    const byYear = year ? this.invoices().filter(i => i.INVOICE_YEAR === year) : this.invoices();
    const rows = topic === 'ALL' ? byYear : byYear.filter(i => i.TOPIC === topic);
    const { from, to } = this.dateRange();
    const ranged = from ? rows.filter(i => i.INVOICE_DATE >= from && (!to || i.INVOICE_DATE <= to)) : rows;   // ISO dates compare as text
    return this.applySort(this.applyFilters(ranged, this.invoiceColumns, this.invoiceFilters(), 'invoices'));
  });

  // ── Date filter: a calendar popup where the user picks "from" and "to" (ISO yyyy-MM-dd, inclusive) ──
  dateRange = signal<{ from: string; to: string }>(this.savedFilters.dateRange);
  calendar = signal<{ top: number; left: number; year: number; month: number } | null>(null);

  private static iso(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  /** Cells of the month being shown, Monday first; null = padding before the 1st. */
  calendarCells = computed(() => {
    const c = this.calendar();
    if (!c) return [] as (string | null)[];
    const lead = (new Date(c.year, c.month, 1).getDay() + 6) % 7;
    const days = new Date(c.year, c.month + 1, 0).getDate();
    return [
      ...Array<null>(lead).fill(null),
      ...Array.from({ length: days }, (_, i) => AccountingComponent.iso(c.year, c.month, i + 1)),
    ];
  });

  calendarTitle = computed(() => {
    const c = this.calendar();
    this.lang();
    return c ? new Intl.DateTimeFormat(this.translate.currentLang || 'es', { month: 'long', year: 'numeric' }).format(new Date(c.year, c.month, 1)) : '';
  });

  weekdayNames = computed(() => {
    this.lang();
    const f = new Intl.DateTimeFormat(this.translate.currentLang || 'es', { weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(2024, 0, 1 + i)));   // 2024-01-01 is a Monday
  });

  openCalendar(event: Event) {
    event.stopPropagation();
    this.columnsMenu.set(null);
    this.openDropdown.set(null);
    if (this.calendar()) { this.calendar.set(null); return; }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const ref = this.dateRange().from ? new Date(this.dateRange().from + 'T00:00:00') : new Date();
    this.calendar.set({ top: rect.bottom + 4, left: rect.left, year: ref.getFullYear(), month: ref.getMonth() });
  }

  shiftMonth(delta: number) {
    this.calendar.update(c => {
      if (!c) return c;
      const d = new Date(c.year, c.month + delta, 1);
      return { ...c, year: d.getFullYear(), month: d.getMonth() };
    });
  }

  /** First click sets "from", second sets "to" (swapped if earlier); a third starts over. */
  pickDay(iso: string) {
    const { from, to } = this.dateRange();
    if (!from || to) this.dateRange.set({ from: iso, to: '' });
    else this.dateRange.set(iso < from ? { from: iso, to: from } : { from, to: iso });
  }

  /** Tax-check tables: the column with the figures read from the document is hidden until the user asks for it. */
  showDocValues = signal(false);

  /** Document minus invoices for one box, to the cent (the forms round every box on its own). */
  diffOf(found: Record<string, number>, box: number | string, expected: number | undefined): number {
    return Math.round(((found[String(box)] ?? 0) - (expected ?? 0)) * 100) / 100;
  }

  clearDateRange() {
    this.dateRange.set({ from: '', to: '' });
  }

  dayState(iso: string): 'edge' | 'between' | '' {
    const { from, to } = this.dateRange();
    if (iso === from || iso === to) return 'edge';
    return from && to && iso > from && iso < to ? 'between' : '';
  }

  // ── Sorting: click a header → ascending, again → descending, again → back to the original order ──
  /** Invoices start sorted by ID (ascending); clicking headers changes it, and the third click goes back to the server order. */
  sort = signal<{ key: string; dir: 'asc' | 'desc' } | null>({ key: 'id', dir: 'asc' });
  private readonly numericCols = ['total', 'vatRate', 'vatAmt', 'base', 'amort', 'comments'];

  isNumericCol(key: string): boolean {
    return this.numericCols.includes(key);
  }

  toggleSort(key: string) {
    this.sort.update(s => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  }

  ariaSort(key: string): 'ascending' | 'descending' | 'none' {
    const s = this.sort();
    return s?.key !== key ? 'none' : s.dir === 'asc' ? 'ascending' : 'descending';
  }

  /** What a row is compared by in a column: numbers numerically, dates as ISO, enums by the text shown. */
  private sortValue(key: string, i: InvoiceRecord): string | number | null {
    switch (key) {
      case 'id':      return i.ID;
      case 'quarter': return i.INVOICE_YEAR * 10 + i.INVOICE_QUARTER;
      case 'total':   return Number(i.TOTAL_AMOUNT);
      case 'vatRate': return i.VAT_RATE;
      case 'vatAmt':  return Number(i.VAT_AMOUNT);
      case 'base':    return Number(i.BASE_AMOUNT);
      case 'amort':   return i.AMORT_PCT;
      case 'comments': return (i.UNREAD_COUNT ?? 0) * 1_000_000 + (i.COMMENT_COUNT ?? 0);   // unread first, then by number
      case 'document': return i.DOCUMENT || null;
      default:        return this.invoiceColumns.find(c => c.key === key)?.text(i) ?? null;   // date (ISO) and translated enums
    }
  }

  private applySort(rows: InvoiceRecord[]): InvoiceRecord[] {
    const sort = this.sort();
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    const locale = this.translate.currentLang || 'es';
    return [...rows].sort((a, b) => {
      const x = this.sortValue(sort.key, a);
      const y = this.sortValue(sort.key, b);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;   // empty values always last
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
      return String(x).localeCompare(String(y), locale, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }

  // ── Summary of the invoices on screen (follows the active filters) ──
  readonly typeKeys = ['INGRESO', 'GASTO', 'ACTIVO'] as const;
  readonly typeColor: Record<InvoiceRecord['TYPE'], string> = {
    INGRESO: 'text-green-400', GASTO: 'text-red-400', ACTIVO: 'text-yellow-400',
  };

  invoiceStats = computed(() => {
    const rows = this.filteredInvoices();
    const zero = () => ({ count: 0, total: 0, base: 0, vat: 0 });
    const by = { INGRESO: zero(), GASTO: zero(), ACTIVO: zero() };
    let total = 0;
    for (const i of rows) {
      const s = by[i.TYPE];
      s.count++;
      s.total += Number(i.TOTAL_AMOUNT);
      s.base += Number(i.BASE_AMOUNT);
      s.vat += Number(i.VAT_AMOUNT);
      total += Number(i.TOTAL_AMOUNT);
    }
    return { count: rows.length, total, by };
  });

  /** One row per year (newest first) plus the grand total; each with all invoices, incomes, expenses and assets. */
  yearSummary = computed(() => {
    const agg = () => ({ count: 0, total: 0, base: 0, vat: 0 });
    const group = () => ({ all: agg(), INGRESO: agg(), GASTO: agg(), ACTIVO: agg() });
    const add = (a: ReturnType<typeof agg>, i: InvoiceRecord) => {
      a.count++;
      a.total += Number(i.TOTAL_AMOUNT);
      a.base += Number(i.BASE_AMOUNT);
      a.vat += Number(i.VAT_AMOUNT);
    };
    const yearGroup = () => ({ ...group(), quarters: [1, 2, 3, 4].map(n => ({ n, ...group() })) });
    const byYear = new Map<number, ReturnType<typeof yearGroup>>();
    const sum = group();
    for (const i of this.invoices()) {
      let y = byYear.get(i.INVOICE_YEAR);
      if (!y) { y = yearGroup(); byYear.set(i.INVOICE_YEAR, y); }
      const targets: ReturnType<typeof group>[] = [y, sum];
      const quarter = y.quarters[i.INVOICE_QUARTER - 1];
      if (quarter) targets.push(quarter);
      for (const g of targets) {
        add(g.all, i);
        if (i.TYPE === 'INGRESO') add(g.INGRESO, i);
        else if (i.TYPE === 'GASTO') add(g.GASTO, i);
        else if (i.TYPE === 'ACTIVO') add(g.ACTIVO, i);
      }
    }
    const years = [...byYear.entries()].sort((a, b) => b[0] - a[0]).map(([year, g]) => ({ year, ...g }));
    return { years, sum };
  });

  // ── Modelo 303 (quarterly VAT return): a draft computed from the invoices of one quarter ──
  private static readonly VAT_NIF_KEY = 'accounting.vat.nif';
  vatReport = signal<{ year: number; quarter: number } | null>(null);
  vatNif    = signal(this.loadVatNif());
  vatName   = signal('');
  vatCarry  = signal('');   // box 110: quotas to offset still pending from earlier periods

  vatYears = computed(() => {
    const years = new Set(this.invoices().map(i => i.INVOICE_YEAR));
    for (const p of [this.vatReport(), this.irpfReport(), this.m349Report(), this.m390Report()]) if (p) years.add(p.year);
    return [...years].sort((a, b) => b - a);
  });

  private loadVatNif(): string {
    try { return globalThis.localStorage?.getItem(AccountingComponent.VAT_NIF_KEY) ?? ''; } catch { return ''; }
  }

  setVatNif(value: string) {
    this.vatNif.set(value.toUpperCase());
    try { localStorage.setItem(AccountingComponent.VAT_NIF_KEY, this.vatNif()); } catch { /* memory only */ }
  }

  /** Opens the draft on the latest quarter that has invoices (or the current one when there are none). */
  /** Figures of the validated document: shown as extra columns of the results table. */
  vatCheck = signal<TaxFigures | null>(null);
  readonly vatTableBoxes = [1, 3, 153, 155, 4, 6, 7, 9, 10, 11, 27, 28, 29, 30, 31, 36, 37, 38, 39, 45, 59, 46, 78, 71] as const;

  openVatReport() {
    this.closeDropdown();
    const last = this.invoices().reduce((m, i) => Math.max(m, i.INVOICE_YEAR * 10 + declarationQuarter(i)), 0);
    const now = new Date();
    const u = this.selectedUser();
    this.vatName.set([u?.SURNAME, u?.NAME].filter(Boolean).join(' ').toUpperCase());
    this.vatCarry.set('');
    this.vatCheck.set(null);
    this.vatReport.set(last
      ? { year: Math.floor(last / 10), quarter: last % 10 }
      : { year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 });
  }

  setVatPeriod(year: number, quarter: number) {
    this.vatReport.set({ year, quarter });
  }

  vatData = computed(() => {
    const p = this.vatReport();
    if (!p) return null;
    this.lang();
    const topic = this.topicFilter();
    const rows = this.invoices().filter(i => inVatPeriod(i, p.year, p.quarter) && (topic === 'ALL' || i.TOPIC === topic));
    const carry = Number(this.vatCarry().replace(',', '.'));
    return computeModelo303(rows, Number.isFinite(carry) ? carry : 0);
  });

  /** Downloads the draft as a PDF with the same boxes as the official form. */
  downloadVatPdf() {
    const p = this.vatReport();
    const data = this.vatData();
    if (!p || !data) return;
    const bytes = buildModelo303Pdf({ year: p.year, quarter: p.quarter, nif: this.vatNif().trim(), name: this.vatName().trim(), data });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `modelo-303-${p.year}-${p.quarter}T.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ── Modelo 130 (quarterly IRPF instalment): a cumulative draft computed from the invoices of the year ──
  private static readonly IRPF_IBAN_KEY = 'accounting.irpf.iban';
  irpfReport     = signal<{ year: number; quarter: number } | null>(null);
  irpfFirstName  = signal('');
  irpfSurname    = signal('');
  irpfIban       = signal(this.loadIrpfIban());
  irpfPersonalOpen = signal(false);               // NIF, name, surname and IBAN are collapsed by default
  irpfDifficult  = signal(true);                  // 5 % "gastos de difícil justificación" (simplified estimation)
  irpfPrev       = signal('');                    // box 05; empty = computed from the earlier quarters
  irpfWithholdings = signal('');                  // box 06
  irpfReduction  = signal('');                    // box 13
  irpfNegative   = signal('');                    // box 15
  /** Figures of the validated document: shown as an extra column of the results table. */
  irpfCheck      = signal<TaxFigures | null>(null);
  readonly irpfTableBoxes = [1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15, 17, 19] as const;

  private loadIrpfIban(): string {
    try { return globalThis.localStorage?.getItem(AccountingComponent.IRPF_IBAN_KEY) ?? ''; } catch { return ''; }
  }

  setIrpfIban(value: string) {
    this.irpfIban.set(value.toUpperCase().replace(/\s+/g, ''));
    try { localStorage.setItem(AccountingComponent.IRPF_IBAN_KEY, this.irpfIban()); } catch { /* memory only */ }
  }

  openIrpfReport() {
    this.closeDropdown();
    const last = this.invoices().reduce((m, i) => Math.max(m, i.INVOICE_YEAR * 10 + declarationQuarter(i)), 0);
    const now = new Date();
    const u = this.selectedUser();
    this.irpfFirstName.set((u?.NAME ?? '').toUpperCase());
    this.irpfSurname.set((u?.SURNAME ?? '').toUpperCase());
    for (const s of [this.irpfPrev, this.irpfWithholdings, this.irpfReduction, this.irpfNegative]) s.set('');
    this.irpfCheck.set(null);
    this.irpfReport.set(last
      ? { year: Math.floor(last / 10), quarter: last % 10 }
      : { year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 });
  }

  setIrpfPeriod(year: number, quarter: number) {
    this.irpfReport.set({ year, quarter });
  }

  irpfData = computed(() => {
    const p = this.irpfReport();
    if (!p) return null;
    this.lang();
    const topic = this.topicFilter();
    const rows = this.invoices().filter(i => i.INVOICE_YEAR === p.year && (topic === 'ALL' || i.TOPIC === topic));
    const amount = (s: string): number | undefined => {
      const n = Number(s.replace(',', '.'));
      return s.trim() !== '' && Number.isFinite(n) ? n : undefined;
    };
    return computeModelo130(rows, p.quarter, {
      difficult: this.irpfDifficult(),
      prevPayments: amount(this.irpfPrev()),
      withholdings: amount(this.irpfWithholdings()),
      reduction: amount(this.irpfReduction()),
      negativePrev: amount(this.irpfNegative()),
    });
  });

  /** Downloads the draft as a PDF with the same boxes as the official form. */
  downloadIrpfPdf() {
    const p = this.irpfReport();
    const data = this.irpfData();
    if (!p || !data) return;
    const bytes = buildModelo130Pdf({
      year: p.year, quarter: p.quarter, nif: this.vatNif().trim(),
      firstName: this.irpfFirstName().trim(), surname: this.irpfSurname().trim(), iban: this.irpfIban(), data,
    });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `modelo-130-${p.year}-${p.quarter}T.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ── Modelo 349 (intra-community operations): a draft computed from the international invoices of one quarter ──
  private static readonly M349_KEY = 'accounting.349';
  m349Report    = signal<{ year: number; quarter: number } | null>(null);
  m349Contact   = signal('');
  m349Phone     = signal('');
  /** Operator of each group of operations (concept + side), remembered between sessions. */
  m349Operators = signal<Record<string, Partial<Intra349Operator>>>({});
  readonly claves349 = CLAVES_349;

  private loadM349() {
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(AccountingComponent.M349_KEY) ?? '{}');
      if (saved && typeof saved === 'object') {
        if (saved.operators && typeof saved.operators === 'object') this.m349Operators.set(saved.operators);
        if (typeof saved.phone === 'string') this.m349Phone.set(saved.phone);
      }
    } catch { /* nothing saved or storage unavailable */ }
  }

  private saveM349() {
    try {
      localStorage.setItem(AccountingComponent.M349_KEY, JSON.stringify({ operators: this.m349Operators(), phone: this.m349Phone() }));
    } catch { /* memory only */ }
  }

  openM349Report() {
    this.closeDropdown();
    this.loadM349();
    this.m349Check.set(null);
    const last = this.invoices().reduce((m, i) => Math.max(m, i.INVOICE_YEAR * 10 + declarationQuarter(i)), 0);
    const now = new Date();
    const u = this.selectedUser();
    if (!this.vatName()) this.vatName.set([u?.SURNAME, u?.NAME].filter(Boolean).join(' ').toUpperCase());
    this.m349Contact.set([u?.NAME, u?.SURNAME].filter(Boolean).join(' ').toUpperCase());
    this.m349Report.set(last
      ? { year: Math.floor(last / 10), quarter: last % 10 }
      : { year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 });
  }

  setM349Period(year: number, quarter: number) {
    this.m349Report.set({ year, quarter });
  }

  setM349Phone(value: string) {
    this.m349Phone.set(value);
    this.saveM349();
  }

  setM349Operator(key: string, field: keyof Intra349Operator, value: string) {
    this.m349Operators.update(all => ({ ...all, [key]: { ...all[key], [field]: value } }));
    this.saveM349();
  }

  m349Data = computed(() => {
    const p = this.m349Report();
    if (!p) return null;
    this.lang();
    const topic = this.topicFilter();
    const rows = this.invoices().filter(i => inVatPeriod(i, p.year, p.quarter) && (topic === 'ALL' || i.TOPIC === topic));
    return computeModelo349(intraGroups(rows), this.m349Operators());
  });

  /** Downloads the draft as a PDF with the summary sheet and the operator sheets of the official form. */
  downloadM349Pdf() {
    const p = this.m349Report();
    const data = this.m349Data();
    if (!p || !data) return;
    const bytes = buildModelo349Pdf({
      year: p.year, quarter: p.quarter, nif: this.vatNif().trim(), name: this.vatName().trim(),
      contactName: this.m349Contact().trim(), phone: this.m349Phone().trim(), data,
    });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `modelo-349-${p.year}-${p.quarter}T.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ── What each model should contain, for checking a filled-in document dropped at the bottom of its modal ──
  vatExpected = computed<ExpectedModel | null>(() => {
    const d = this.vatData();
    return d ? { boxes: d.b, inputBoxes: [78, 87, 110], nif: this.vatNif().trim() } : null;
  });

  irpfExpected = computed<ExpectedModel | null>(() => {
    const d = this.irpfData();
    return d ? { boxes: d.b, inputBoxes: [5, 6, 13, 15], nif: this.vatNif().trim() } : null;
  });

  /** Figures of the validated document: shown as an extra column of the operators table. */
  m349Check = signal<TaxFigures | null>(null);
  readonly m349TableBoxes = [2] as const;

  /** Does the base the document has for an operator differ from the computed one (or is the operator missing)? */
  m349BaseDiffers(expected: number, found: number | null | undefined): boolean {
    return found == null || Math.abs(expected - found) > 0.01;
  }

  m349Expected = computed<ExpectedModel | null>(() => {
    const d = this.m349Data();
    return d ? {
      boxes: { 1: d.operators, 2: d.amount },
      nif: this.vatNif().trim(),
      operators: d.lines.map(l => ({ concept: l.concept, clave: l.clave, base: l.base, country: l.country, nif: l.nif, name: l.name })),
    } : null;
  });

  // ── Modelo 390 (annual VAT summary): a draft computed from the invoices of one year ──
  m390Report     = signal<{ year: number } | null>(null);
  m390Goods      = signal('');   // base of the intra-community purchases that are goods (invoices do not say)
  m390OffsetPrev = signal('');   // box 85
  m390Box97      = signal('');   // box 97; empty = taken from the last quarter
  /** Figures of the validated document: shown as an extra column of the results table. */
  m390Check      = signal<TaxFigures | null>(null);
  // ── Accordion under each legend: the invoices a box is calculated from ──
  /** The legend currently expanded, as "model:box" (only one at a time). */
  openBox = signal<string | null>(null);

  toggleBox(model: string, box: number) {
    if (!this.boxInv(model, box).length) return;
    const key = `${model}:${box}`;
    this.openBox.update(k => (k === key ? null : key));
  }

  isBoxOpen(model: string, box: number): boolean {
    return this.openBox() === `${model}:${box}`;
  }

  /** Boxes holding a VAT quota (the invoice's VAT €); every other box of the models is a base (the invoice's base). */
  private static readonly QUOTA_BOXES: Record<string, ReadonlySet<number>> = {
    '303': new Set([...Object.values(VAT_RATE_BOXES).map(b => b[2]), 11, 27, 29, 31, 37, 39, 45, 46, 71]),
    '390': new Set([...Object.values(RATE_BOXES_390).flatMap(set => Object.values(set).map(b => b[1])),
                    34, 47, 49, 51, 57, 59, 598, 64, 65, 86, 97, 662]),
  };

  /** Which amount of the invoices a box adds up: the VAT € for quota boxes, the base for the rest (130 and 349 use bases only). */
  boxAmountKey(model: string, box: number): 'VAT_AMOUNT' | 'BASE_AMOUNT' {
    return AccountingComponent.QUOTA_BOXES[model]?.has(box) ? 'VAT_AMOUNT' : 'BASE_AMOUNT';
  }

  /**
   * What an invoice adds to a box that is added up straight from invoices: its base or its VAT €. An intra-community
   * acquisition has no VAT on the invoice: its quota is the 21 % the model self-charges on the base.
   */
  private leafAmount(model: string, box: number, inv: VatInvoice): number {
    const base = Number(inv.BASE_AMOUNT), vat = Number(inv.VAT_AMOUNT);
    if (model === '130' && inv.TYPE === 'ACTIVO') return this.irpfData()?.amort[inv.ID] ?? 0;   // an asset adds its depreciation, not its base
    if (this.boxAmountKey(model, box) === 'BASE_AMOUNT') return base;
    return vat > 0 ? vat : Math.round(base * 21) / 100;
  }

  /**
   * The invoices behind every box of the open models, each with what it adds to the box (negative when the box subtracts it).
   * Boxes added up straight from invoices list their own; a calculated box follows its formula, with its signs, down to the
   * invoices (so [46] = [27]−[45] lists the accrued ones positive and the deductible ones negative).
   */
  private boxSources = computed<Record<string, Record<number, { inv: VatInvoice; amount: number }[]>>>(() => {
    this.lang();                                                       // concept names are translated: re-sort on language change
    const locale = this.translate.currentLang || 'es';
    const parse = (formula: string): { box: number; mult: number }[] => {
      const clean = formula.replace(/\([^)]*\)/g, '');                 // drop conditions such as "([86] < 0)"
      const pct = /(\d+(?:[.,]\d+)?)\s*%\s*×/.exec(clean);             // "20 % × [3]"
      const factor = pct ? Number(pct[1].replace(',', '.')) / 100 : 1;
      return [...clean.matchAll(/([+−-]?)\s*\[(\d+)\]/g)].map(m => ({ box: Number(m[2]), mult: (m[1] === '−' || m[1] === '-' ? -1 : 1) * factor }));
    };
    const resolveAll = (model: string, src: Record<number, VatInvoice[]>, formulas: Record<number, string>) => {
      const resolve = (box: number, mult: number, path: Set<number>): { inv: VatInvoice; amount: number }[] => {
        if (src[box]?.length) return src[box].map(inv => ({ inv, amount: mult * this.leafAmount(model, box, inv) }));
        const f = formulas[box];
        if (!f || path.has(box)) return [];
        const next = new Set(path).add(box);
        return parse(f).flatMap(t => resolve(t.box, mult * t.mult, next));
      };
      const out: Record<number, { inv: VatInvoice; amount: number }[]> = {};
      for (const k of new Set([...Object.keys(src), ...Object.keys(formulas)])) {
        const merged = new Map<number, { inv: VatInvoice; amount: number }>();      // an invoice can reach a box through several routes
        for (const l of resolve(+k, 1, new Set())) {
          const prev = merged.get(l.inv.ID);
          merged.set(l.inv.ID, prev ? { inv: l.inv, amount: prev.amount + l.amount } : l);
        }
        // Listed by CONCEPT (as the user reads it), then by date and ID
        out[+k] = [...merged.values()]
          .map(l => ({ inv: l.inv, amount: Math.round(l.amount * 100) / 100 }))
          .sort((a, b) => this.t('CONCEPT', a.inv.CONCEPT).localeCompare(this.t('CONCEPT', b.inv.CONCEPT), locale, { numeric: true, sensitivity: 'base' })
            || a.inv.INVOICE_DATE.localeCompare(b.inv.INVOICE_DATE) || a.inv.ID - b.inv.ID);
      }
      return out;
    };
    const v = this.vatData(), i = this.irpfData(), m = this.m390Data(), all349 = this.m349All();
    const lines349 = all349.map(inv => ({ inv, amount: Number(inv.BASE_AMOUNT) }));
    return {
      '303': v ? resolveAll('303', v.sources, FORMULAS_303) : {},
      '130': i ? resolveAll('130', i.sources, FORMULAS_130) : {},
      '390': m ? resolveAll('390', m.sources, FORMULAS_390) : {},
      '349': { 2: lines349 },
    };
  });

  boxInv(model: string, box: number): { inv: VatInvoice; amount: number }[] {
    return this.boxSources()[model]?.[box] ?? [];
  }

  /** The value the model shows in a box. */
  private boxValue(model: string, box: number): number {
    switch (model) {
      case '303': return this.vatData()?.b[box] ?? 0;
      case '130': return this.irpfData()?.b[box] ?? 0;
      case '390': return this.m390Data()?.b[box] ?? 0;
      default:    return this.m349Data()?.amount ?? 0;
    }
  }

  /** What the invoices listed under a box do not explain of its value (5 % rule of the 130, typed-in amounts, rounding…). */
  boxAdjust(model: string, box: number): number {
    const listed = this.boxInv(model, box).reduce((t, l) => t + l.amount, 0);
    const diff = Math.round((this.boxValue(model, box) - listed) * 100) / 100;
    return Math.abs(diff) < 0.005 ? 0 : diff;
  }

  /** Sum of the list, adjustment included: always the value of the box. */
  boxTotal(model: string, box: number): number {
    return Math.round((this.boxInv(model, box).reduce((t, l) => t + l.amount, 0) + this.boxAdjust(model, box)) * 100) / 100;
  }

  // ── Invoices behind each model (shown under the boxes table of its modal) ──
  /** Columns of that table; int, document, type, total, VAT %, VAT € and base are visible by default, the rest can be switched on. */
  readonly modelColumns: { key: string; labelKey: string; num?: boolean }[] = [
    { key: 'id',       labelKey: 'ACCOUNTING.COL_ID' },
    { key: 'date',     labelKey: 'ACCOUNTING.COL_DATE' },
    { key: 'quarter',  labelKey: 'ACCOUNTING.COL_QUARTER' },
    { key: 'concept',  labelKey: 'ACCOUNTING.COL_CONCEPT' },
    { key: 'int',      labelKey: 'ACCOUNTING.COL_INTRA_COMMUNITY' },
    { key: 'document', labelKey: 'ACCOUNTING.COL_DOCUMENT' },
    { key: 'type',     labelKey: 'ACCOUNTING.COL_TYPE' },
    { key: 'total',    labelKey: 'ACCOUNTING.COL_TOTAL',      num: true },
    { key: 'vatRate',  labelKey: 'ACCOUNTING.COL_VAT_RATE',   num: true },
    { key: 'vatAmt',   labelKey: 'ACCOUNTING.COL_VAT_AMOUNT', num: true },
    { key: 'base',     labelKey: 'ACCOUNTING.COL_BASE',       num: true },
  ];
  private modelCols = signal<string[]>(['int', 'document', 'type', 'total', 'vatRate', 'vatAmt', 'base']);
  isModelCol(key: string): boolean { return this.modelCols().includes(key); }
  toggleModelCol(key: string) {
    this.modelCols.update(c => (c.includes(key) ? c.filter(k => k !== key) : [...c, key]));
  }

  /** Columns menu (gear icon) of that table: position of the open popup. */
  modelColumnsMenu = signal<{ top: number; right: number } | null>(null);

  toggleModelColumnsMenu(event: Event) {
    event.stopPropagation();
    if (this.modelColumnsMenu()) { this.modelColumnsMenu.set(null); return; }
    this.openDropdown.set(null);
    this.columnsMenu.set(null);
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.modelColumnsMenu.set({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  }

  modelRowsWithFile(rows: InvoiceRecord[]): InvoiceRecord[] { return rows.filter(i => i.HAS_FILE); }

  downloadModelAttachments(rows: InvoiceRecord[]) {
    this.downloadZip(this.modelRowsWithFile(rows).map(i => i.ID));
  }

  /** Downloads an Excel with what the model table shows now: filtered rows, visible columns, in column order. */
  exportModelExcel(rows: InvoiceRecord[]) {
    const user = this.selectedUser();
    const cols = this.modelColumns.filter(c => this.isModelCol(c.key));
    if (!user || !cols.length || !rows.length) return;
    const cell = (key: string, i: InvoiceRecord): XlsxCell => {
      switch (key) {
        case 'id':      return i.ID;
        case 'date':    return { date: i.INVOICE_DATE };
        case 'vatRate': return i.VAT_RATE;
        case 'total':   return { money: Number(i.TOTAL_AMOUNT) };
        case 'vatAmt':  return { money: Number(i.VAT_AMOUNT) };
        case 'base':    return { money: Number(i.BASE_AMOUNT) };
        default:        return this.modelCellText(key, i);
      }
    };
    const bytes = buildXlsx(
      this.translate.instant('ACCOUNTING.EXPORT_SHEET'),
      cols.map(c => this.translate.instant(c.labelKey)),
      rows.map(i => cols.map(c => cell(c.key, i))),
    );
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `${this.translate.instant('ACCOUNTING.MODEL_INVOICES.TITLE')}-${user.NICK.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  /** Sorting of that table: click a header → ascending, again → descending, again → the original order. */
  modelSort = signal<{ key: string; dir: 'asc' | 'desc' } | null>(null);

  toggleModelSort(key: string) {
    this.modelSort.update(s => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  }

  modelAriaSort(key: string): 'ascending' | 'descending' | 'none' {
    const s = this.modelSort();
    return s?.key !== key ? 'none' : s.dir === 'asc' ? 'ascending' : 'descending';
  }

  private modelSortValue(key: string, i: InvoiceRecord): string | number {
    switch (key) {
      case 'id':       return i.ID;
      case 'date':     return i.INVOICE_DATE;
      case 'quarter':  return i.INVOICE_YEAR * 10 + i.INVOICE_QUARTER;
      case 'concept':  return this.t('CONCEPT', i.CONCEPT);
      case 'int':      return this.t('INT_KIND', this.intKind(i));
      case 'document': return i.DOCUMENT ?? '';
      case 'type':     return this.t('TYPE', i.TYPE);
      case 'total':    return Number(i.TOTAL_AMOUNT);
      case 'vatRate':  return Number(i.VAT_RATE);
      case 'vatAmt':   return Number(i.VAT_AMOUNT);
      default:         return Number(i.BASE_AMOUNT);   // base
    }
  }

  /** Per-column filter text of that table (keyed by column), matched against what the cell shows. */
  modelFilters = signal<Record<string, string | undefined>>({});

  setModelFilter(key: string, value: string) {
    this.modelFilters.update(f => ({ ...f, [key]: value }));
  }

  visibleModelColCount(): number {
    return this.modelCols().length || 1;
  }

  /** The text a cell of that table shows (what its filter searches in). */
  private modelCellText(key: string, i: InvoiceRecord): string {
    const money = (v: string | number) => Number(v).toFixed(2);
    switch (key) {
      case 'quarter': return `${i.INVOICE_YEAR} T${i.INVOICE_QUARTER}`;
      case 'total':   return money(i.TOTAL_AMOUNT);
      case 'vatRate': return `${i.VAT_RATE}%`;
      case 'vatAmt':  return money(i.VAT_AMOUNT);
      case 'base':    return money(i.BASE_AMOUNT);
      default:        return String(this.modelSortValue(key, i));   // id, date, concept, int, document, type
    }
  }

  /**
   * The invoices of a model for its table: `total` is how many there are (before the column filters, so the table does not
   * disappear while a filter matches nothing); `rows` are the ones left after the topic, the column filters and the sorting.
   */
  private finishModelRows(all: InvoiceRecord[]): { total: number; rows: InvoiceRecord[] } {
    const topic = this.topicFilter();
    const byTopic = topic === 'ALL' ? all : all.filter(i => i.TOPIC === topic);
    this.lang();
    const filters = Object.entries(this.modelFilters())
      .filter(([k, v]) => this.isModelCol(k) && !!v?.trim())
      .map(([k, v]) => [k, normalize(v!)] as const);
    const shown = filters.length
      ? byTopic.filter(i => filters.every(([k, q]) => normalize(this.modelCellText(k, i)).includes(q)))
      : byTopic;
    const s = this.modelSort();
    if (!s) return { total: byTopic.length, rows: shown };
    const dir = s.dir === 'asc' ? 1 : -1;
    const locale = this.translate.currentLang || 'es';
    const rows = [...shown].sort((a, b) => {
      const x = this.modelSortValue(s.key, a), y = this.modelSortValue(s.key, b);
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
      return String(x).localeCompare(String(y), locale, { numeric: true, sensitivity: 'base' }) * dir;
    });
    return { total: byTopic.length, rows };
  }

  /** 303: every invoice declared in the period. */
  vatInvoices = computed(() => {
    const p = this.vatReport();
    return this.finishModelRows(p ? this.invoices().filter(i => inVatPeriod(i, p.year, p.quarter)) : []);
  });

  /** 130: the income and expense invoices accumulated from 1 January to the end of the quarter (assets are not counted). */
  irpfInvoices = computed(() => {
    const p = this.irpfReport();
    return this.finishModelRows(p ? this.invoices().filter(i =>
      i.INVOICE_YEAR === p.year && declarationQuarter(i) <= p.quarter && (i.TYPE === 'INGRESO' || i.TYPE === 'GASTO')) : []);
  });

  /** 349: the intra-community operations of the period (no VAT, not Social Security: the ones intraGroups() counts). */
  private m349All = computed(() => {
    const p = this.m349Report();
    const topic = this.topicFilter();
    return p ? this.invoices().filter(i =>
      inVatPeriod(i, p.year, p.quarter) && (topic === 'ALL' || i.TOPIC === topic)
      && !!i.INTRA_COMMUNITY && Number(i.VAT_AMOUNT) <= 0 && i.CONCEPT !== 'SS') : [];
  });

  m349Invoices = computed(() => this.finishModelRows(this.m349All()));

  /** 390: every invoice of the year. */
  m390Invoices = computed(() => {
    const p = this.m390Report();
    return this.finishModelRows(p ? this.invoices().filter(i => i.INVOICE_YEAR === p.year) : []);
  });

  /** Formulas of the calculated boxes, shown next to their legend in the model modals. */
  readonly f303 = FORMULAS_303;
  readonly f130 = FORMULAS_130;
  readonly f390 = FORMULAS_390;

  readonly m390TableBoxes = [25, 26, 551, 552, 33, 34, 47, 48, 49, 50, 51, 56, 57, 58, 59, 597, 598, 64, 65, 85, 86, 97, 662, 99, 103, 108] as const;
  /** Boxes that are always listed, even when empty. */
  private static readonly M390_ALWAYS = [34, 47, 64, 65, 86, 108];

  openM390Report() {
    this.closeDropdown();
    const last = this.invoices().reduce((m, i) => Math.max(m, i.INVOICE_YEAR), 0);
    const u = this.selectedUser();
    this.vatName.set([u?.SURNAME, u?.NAME].filter(Boolean).join(' ').toUpperCase());
    for (const sig of [this.m390Goods, this.m390OffsetPrev, this.m390Box97]) sig.set('');
    this.m390Check.set(null);
    this.m390Report.set({ year: last || new Date().getFullYear() });
  }

  setM390Year(year: number) {
    this.m390Report.set({ year });
  }

  m390Data = computed(() => {
    const p = this.m390Report();
    if (!p) return null;
    this.lang();
    const topic = this.topicFilter();
    const rows = this.invoices().filter(i => i.INVOICE_YEAR === p.year && (topic === 'ALL' || i.TOPIC === topic));
    const amount = (text: string): number | undefined => {
      const n = Number(text.replace(',', '.'));
      return text.trim() !== '' && Number.isFinite(n) ? n : undefined;
    };
    return computeModelo390(rows, { goods: amount(this.m390Goods()), offsetPrev: amount(this.m390OffsetPrev()), box97: amount(this.m390Box97()) });
  });

  /** Boxes shown in the results table: the ones with an amount (in the invoices or in the validated document) and the key totals. */
  m390Rows = computed(() => {
    const d = this.m390Data();
    const doc = this.m390Check();
    if (!d) return [];
    return this.m390TableBoxes.filter(n => d.b[n] !== 0 || (doc?.found[String(n)] ?? 0) !== 0 || AccountingComponent.M390_ALWAYS.includes(n));
  });

  downloadM390Pdf() {
    const p = this.m390Report();
    const data = this.m390Data();
    if (!p || !data) return;
    const bytes = buildModelo390Pdf({ year: p.year, nif: this.vatNif().trim(), name: this.vatName().trim(), data });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MIME }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `modelo-390-${p.year}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  m390Expected = computed<ExpectedModel | null>(() => {
    const d = this.m390Data();
    return d ? { boxes: d.b, inputBoxes: [85, 97, 662], nif: this.vatNif().trim() } : null;
  });

  /** Panels of the summary by year: the glow colour (rgb) and title colour of each block. */
  readonly summaryPanels = [
    { kind: 'all',     title: 'ACCOUNTING.SUM_ALL',      rgb: '129, 140, 248', text: 'text-primary-light', withYear: true },
    { kind: 'INGRESO', title: 'ACCOUNTING.SUM_INCOME',   rgb: '34, 197, 94',   text: 'text-green-400',     withYear: false },
    { kind: 'GASTO',   title: 'ACCOUNTING.SUM_EXPENSES', rgb: '244, 63, 94',   text: 'text-red-400',       withYear: false },
    { kind: 'ACTIVO',  title: 'ACCOUNTING.SUM_ASSETS',   rgb: '234, 179, 8',   text: 'text-yellow-400',    withYear: false },
  ] as const;

  /** Years of the summary table that are expanded into quarters (T1–T4). */
  /** Tabs of the accounting area. Only these three are offered; Facturas is the one with content so far. */
  readonly tabs = [
    { key: 'invoices', labelKey: 'ACCOUNTING.TAB_INVOICES' },
    { key: 'tax',      labelKey: 'ACCOUNTING.TAB_TAX' },
    { key: 'docs',     labelKey: 'ACCOUNTING.TAB_DOCS' },
  ] as const;
  tab = signal<'invoices' | 'tax' | 'docs'>('invoices');

  /** The summary tables (history) start collapsed. */
  summaryOpen = signal(false);
  expandedYears = signal<number[]>([]);

  toggleYear(year: number) {
    this.expandedYears.update(list => (list.includes(year) ? list.filter(y => y !== year) : [...list, year]));
  }

  // ── Invoice edit modal ──────────────────────────────────────────────────────
  editingInvoice = signal<InvoiceRecord | null>(null);
  form           = signal<InvoiceForm | null>(null);
  confirming     = signal(false);
  saving         = signal(false);
  saveError      = signal('');

  readonly editFields: EditField[] = [
    { key: 'INVOICE_DATE', labelKey: 'ACCOUNTING.COL_DATE',       kind: 'date' },
    { key: 'TOPIC',        labelKey: 'ACCOUNTING.COL_TOPIC',      kind: 'enum', group: 'TOPIC' },
    { key: 'CARD',         labelKey: 'ACCOUNTING.COL_CARD',       kind: 'enum', group: 'CARD' },
    { key: 'CONCEPT',      labelKey: 'ACCOUNTING.COL_CONCEPT',    kind: 'enum', group: 'CONCEPT' },
    { key: 'STATUS',       labelKey: 'ACCOUNTING.COL_STATUS',     kind: 'enum', group: 'INVOICE_STATUS' },
    { key: 'TYPE',         labelKey: 'ACCOUNTING.COL_TYPE',       kind: 'enum', group: 'TYPE' },
    { key: 'INTRA_COMMUNITY',  labelKey: 'ACCOUNTING.COL_INTRA_COMMUNITY', kind: 'toggle' },
    { key: 'INTRA_TYPE',       labelKey: 'ACCOUNTING.COL_INTRA_TYPE',      kind: 'enum', group: 'INTRA_TYPE' },
    { key: 'TOTAL_AMOUNT', labelKey: 'ACCOUNTING.COL_TOTAL',      kind: 'money' },
    { key: 'VAT_RATE',     labelKey: 'ACCOUNTING.COL_VAT_RATE',   kind: 'percent' },
    { key: 'VAT_AMOUNT',   labelKey: 'ACCOUNTING.COL_VAT_AMOUNT', kind: 'money' },
    { key: 'BASE_AMOUNT',  labelKey: 'ACCOUNTING.COL_BASE',       kind: 'money' },
    { key: 'AMORT_PCT',    labelKey: 'ACCOUNTING.COL_AMORT',      kind: 'percent' },
  ];

  /** Shown in the same grid cell as TYPE (half width each). */
  readonly amortField = this.editFields.find(x => x.key === 'AMORT_PCT')!;

  /** Fields whose value differs from the stored invoice, ready to show in the confirmation. */
  changes = computed<Change[]>(() => {
    this.lang();
    const base = this.editingInvoice();
    const form = this.form();
    if (!base || !form) return [];
    return this.editFields.flatMap(f => {
      const before = this.fieldValue(base, f.key);
      const after = form[f.key];
      return this.sameValue(f, before, after)
        ? []
        : [{ labelKey: f.labelKey, from: this.shown(f, before), to: this.shown(f, after) }];
    });
  });

  /** Warning only (it does not block saving): TOTAL differs from BASE + VAT (skipped for international invoices where total = base). */
  totalWarning = computed<string | null>(() => {
    const f = this.form();
    if (!f || f.INTRA_COMMUNITY === '1') return null;
    const amounts = [f.TOTAL_AMOUNT, f.BASE_AMOUNT, f.VAT_AMOUNT].map(v => (v.trim() === '' ? NaN : Number(v)));
    if (amounts.some(n => !Number.isFinite(n) || n < 0)) return null;
    return Math.abs(amounts[0] - (amounts[1] + amounts[2])) > 0.01 ? 'ACCOUNTING.WARN_TOTAL' : null;
  });

  /** Mirrors the server rules: valid amounts and percentages, non-empty required fields. */
  formError = computed<string | null>(() => {
    const f = this.form();
    if (!f) return null;
    const amounts = [f.TOTAL_AMOUNT, f.BASE_AMOUNT, f.VAT_AMOUNT].map(v => (v.trim() === '' ? NaN : Number(v)));
    if (amounts.some(n => !Number.isFinite(n) || n < 0)) return 'ACCOUNTING.ERR_AMOUNT';
    const pct = (v: string) => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 100;
    if (f.VAT_RATE.trim() === '' || !pct(f.VAT_RATE)) return 'ACCOUNTING.ERR_PERCENT';
    if (f.AMORT_PCT.trim() !== '' && !pct(f.AMORT_PCT)) return 'ACCOUNTING.ERR_PERCENT';
    if (!f.INVOICE_DATE) return 'ACCOUNTING.ERR_DATE';
    if (!f.TOPIC || !f.CARD || !f.CONCEPT || !f.STATUS || !f.TYPE) return 'ACCOUNTING.ERR_REQUIRED';
    if (f.INTRA_COMMUNITY === '1' && !f.INTRA_TYPE) return 'ACCOUNTING.ERR_INTRA_TYPE';
    return null;
  });

  enumValues(group: string): readonly string[] {
    if (group === 'INTRA_TYPE') return ['GOOD', 'SERVICE'];
    return this.invoiceColumns.find(c => c.enumGroup === group)?.enumValues ?? [];
  }

  /** True while the modal holds a not-yet-saved invoice (placeholder with ID 0). */
  isNew = computed(() => this.editingInvoice()?.ID === 0);

  /** Opens the modal with a blank invoice. Nothing exists in the DB until the user confirms. */
  newInvoice() {
    const blank = {
      ID: 0, INVOICE_DATE: '', INVOICE_YEAR: 0, INVOICE_QUARTER: 0, TOPIC: this.topicFilter() === 'ALL' ? '' : this.topicFilter(), CARD: '', CONCEPT: '', STATUS: '',
      DOCUMENT: null, HAS_FILE: 0, DOC_MIME: null, DOC_SIZE: null, TYPE: '', TOTAL_AMOUNT: '', VAT_RATE: '',
      VAT_AMOUNT: '', BASE_AMOUNT: '', AMORT_PCT: null, COMMENT_COUNT: 0, UNREAD_COUNT: 0,
    } as unknown as InvoiceRecord;
    this.openInvoice(blank);
  }

  openInvoice(inv: InvoiceRecord) {
    this.closeDropdown();
    this.editingInvoice.set(inv);
    this.form.set(Object.fromEntries(this.editFields.map(f => [f.key, this.fieldValue(inv, f.key)])) as InvoiceForm);
    this.confirming.set(false);
    this.saving.set(false);
    this.saveError.set('');
    this.docError.set('');
    this.pendingFile.set(null);
    this.extracting.set(false);
    this.comments.set([]);
    this.commentsError.set(false);
    if (inv.ID !== 0 && inv.COMMENT_COUNT > 0) this.loadComments(inv.ID);
  }

  setField(key: EditKey, value: string) {
    // Goods / services only makes sense for an intra-community operation: switching it off clears the choice.
    const extra: Partial<InvoiceForm> = key === 'INTRA_COMMUNITY' && value !== '1' ? { INTRA_TYPE: '' } : {};
    this.form.update(f => (f ? this.recalculate({ ...f, ...extra, [key]: value }, key) : f));
  }

  /**
   * Derives BASE and VAT € from the invoice total:
   *  - International (INTRA_COMMUNITY): BASE = TOTAL, VAT € = TOTAL × 21% (reverse charge, always 21%).
   *  - Domestic: BASE = TOTAL / (1 + VAT%), VAT € = TOTAL − BASE.
   * Editing BASE or VAT € by hand changes nothing else (they are typed in as printed on the invoice).
   * Nothing is touched while the inputs involved are blank or invalid.
   */
  private recalculate(f: InvoiceForm, changed: EditKey): InvoiceForm {
    const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const total = num(f.TOTAL_AMOUNT);

    if (changed === 'INTRA_COMMUNITY' || changed === 'VAT_RATE' || changed === 'TOTAL_AMOUNT'
        || (changed === 'TYPE' && f.INTRA_COMMUNITY === '1')) {
      if (!Number.isFinite(total) || total < 0) return f;
      if (f.INTRA_COMMUNITY === '1') {
        const base = round2(total);
        return { ...f, BASE_AMOUNT: base.toFixed(2), VAT_AMOUNT: round2(base * this.intraVatPct(f.TYPE) / 100).toFixed(2) };
      }
      const rate = num(f.VAT_RATE);
      if (!Number.isFinite(rate) || rate < 0) return f;
      const base = round2(total / (1 + rate / 100));
      return { ...f, BASE_AMOUNT: base.toFixed(2), VAT_AMOUNT: round2(total - base).toFixed(2) };
    }
    return f;
  }

  /**
   * True when a stored amount does not match what TOTAL and IVA % imply (same formula as the edit form:
   * base = TOTAL / (1 + IVA%), IVA € = TOTAL − base). The invoice table paints those cells yellow.
   * A 0.01 tolerance absorbs rounding; invoices without a usable TOTAL / IVA % are never flagged.
   */
  amountMismatch(inv: InvoiceRecord, field: 'VAT_AMOUNT' | 'BASE_AMOUNT'): boolean {
    const expected = this.expectedAmount(inv, field);
    return expected !== null && Math.abs(Number(inv[field]) - expected) > 0.01;
  }

  /** VAT % of an international operation: 0 on income (no VAT charged), 21 otherwise (reverse charge). */
  private intraVatPct(type: string): number {
    return type === 'INGRESO' ? 0 : 21;
  }

  /** True when the VAT € cell has nothing to show: an international income whose VAT is the expected 0. */
  vatBlank(inv: InvoiceRecord): boolean {
    return !!inv.INTRA_COMMUNITY && inv.TYPE === 'INGRESO' && !this.amountMismatch(inv, 'VAT_AMOUNT');
  }

  /**
   * Amount implied by TOTAL and IVA %, or null when the invoice has no usable TOTAL / stored value.
   *  - International: BASE = TOTAL, VAT € = TOTAL × 21% (0% on income; reverse charge, rate ignored).
   *  - Domestic: BASE = TOTAL / (1 + IVA%), VAT € = TOTAL − BASE.
   */
  private expectedAmount(inv: InvoiceRecord, field: 'VAT_AMOUNT' | 'BASE_AMOUNT'): number | null {
    const total = Number(inv.TOTAL_AMOUNT), actual = Number(inv[field]);
    if (inv.TOTAL_AMOUNT === '' || inv.TOTAL_AMOUNT == null
        || !Number.isFinite(total) || total < 0 || !Number.isFinite(actual)) return null;
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    if (inv.INTRA_COMMUNITY) {
      return field === 'BASE_AMOUNT' ? round2(total) : round2(total * this.intraVatPct(inv.TYPE) / 100);
    }
    const rate = Number(inv.VAT_RATE);
    if (inv.VAT_RATE == null || String(inv.VAT_RATE) === '' || !Number.isFinite(rate) || rate < 0) return null;
    const base = round2(total / (1 + rate / 100));
    return field === 'BASE_AMOUNT' ? base : round2(total - base);
  }

  /** Tooltip explaining why an amount cell is yellow, or null when the cell is consistent. */
  amountMismatchHint(inv: InvoiceRecord, field: 'VAT_AMOUNT' | 'BASE_AMOUNT'): string | null {
    if (!this.amountMismatch(inv, field)) return null;
    const fmt = (n: number) => formatNumber(n, 'en-US', '1.2-2');
    const rate = inv.INTRA_COMMUNITY ? this.intraVatPct(inv.TYPE) : inv.VAT_RATE;
    return this.translate.instant(
      field === 'BASE_AMOUNT' ? 'ACCOUNTING.AMOUNT_MISMATCH_BASE' : 'ACCOUNTING.AMOUNT_MISMATCH_VAT',
      { total: fmt(Number(inv.TOTAL_AMOUNT)), rate, expected: fmt(this.expectedAmount(inv, field)!), actual: fmt(Number(inv[field])) },
    );
  }

  /** "Edit" button: nothing is saved yet, it opens the confirmation with the summary of changes. */
  requestEdit() {
    if ((!this.isNew() && !this.changes().length) || this.formError()) return;
    this.saveError.set('');
    this.confirming.set(true);
  }

  cancelConfirm() {
    if (!this.saving()) this.confirming.set(false);
  }

  closeModal() {
    if (this.saving()) return;
    this.editingInvoice.set(null);
    this.form.set(null);
    this.confirming.set(false);
    this.saveError.set('');
    this.pendingFile.set(null);
    this.commentText.set('');
    this.commentError.set('');
    this.commentAdded.set(false);
    this.comments.set([]);
    this.commentsError.set(false);
    this.extractSub?.unsubscribe();
    this.extracting.set(false);
  }

  /** Clicking the backdrop closes the modal only when there is nothing to lose. */
  onBackdrop() {
    if (!this.isNew() && !this.changes().length) this.closeModal();
  }

  confirmEdit() {
    const inv = this.editingInvoice();
    const form = this.form();
    if (!inv || !form || this.saving()) return;
    this.saving.set(true);
    const body = { ...form, AMORT_PCT: form.AMORT_PCT.trim() === '' ? null : form.AMORT_PCT };
    const creating = inv.ID === 0;
    const user = this.selectedUser();
    if (creating && !user) return;
    const request = creating
      ? this.http.post<{ invoice: InvoiceRecord }>(`/api/accounting/users/${user!.ID}/invoices`, body, { headers: this.headers() })
      : this.http.put<{ invoice: InvoiceRecord }>(`/api/accounting/invoices/${inv.ID}`, body, { headers: this.headers() });
    request.subscribe({
        next: res => {
          this.invoices.update(list => creating
            ? [res.invoice, ...list]
            : list.map(i => (i.ID === res.invoice.ID ? res.invoice : i)));
          const file = creating ? this.pendingFile() : null;
          this.saving.set(false);
          this.closeModal();
          if (file) this.uploadAfterCreate(res.invoice.ID, file);
        },
        error: err => {
          if (err.status === 401) this.auth.logout();
          this.saving.set(false);
          this.confirming.set(false);
          this.saveError.set(err.error?.error ?? 'Service unavailable');
        },
      });
  }

  // ── Attachment (one file per invoice, uploaded/removed immediately, independent of Edit) ──
  docBusy  = signal(false);
  docError = signal('');   // i18n key of the last attachment error

  /** The server returns the refreshed row; keep the table and the open modal in sync with it. */
  private applyInvoice(updated: InvoiceRecord) {
    this.invoices.update(list => list.map(i => (i.ID === updated.ID ? updated : i)));
    if (this.editingInvoice()?.ID === updated.ID) this.editingInvoice.set(updated);
  }

  // ── New invoice: the file is read to prefill the form and uploaded once the invoice exists ──
  pendingFile = signal<File | null>(null);
  extracting  = signal(false);
  private extractSub?: Subscription;

  /** Checks type and size of a picked file; returns false (and sets docError) when it is not acceptable. */
  private acceptFile(file: File): boolean {
    if (file.size > MAX_DOC_BYTES) { this.docError.set('ACCOUNTING.ERR_FILE_SIZE'); return false; }
    if (!ALLOWED_DOC_TYPES.includes(file.type)) { this.docError.set('ACCOUNTING.ERR_FILE_TYPE'); return false; }
    return true;
  }

  private putDocument(id: number, file: File) {
    const headers = this.headers().set('X-File-Name', encodeURIComponent(file.name)).set('Content-Type', file.type);
    return this.http.put<{ invoice: InvoiceRecord }>(`/api/accounting/invoices/${id}/document`, file, { headers });
  }

  onNewFilePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.attachNewFile(file);
  }

  /** Shared by the file picker and drag & drop of the "new invoice" modal. */
  private attachNewFile(file: File) {
    if (this.extracting()) return;
    this.docError.set('');
    if (!this.acceptFile(file)) return;

    this.pendingFile.set(file);
    // A new invoice with a file goes to the accountant by default; keep whatever the user already chose.
    this.form.update(f => (f && !f.STATUS ? { ...f, STATUS: 'EN_AUREN' } : f));
    this.extracting.set(true);
    this.extractSub?.unsubscribe();
    const headers = this.headers().set('Content-Type', file.type);
    this.extractSub = this.http
      .post<{ fields: Partial<Record<EditKey, string>> }>(
        `/api/accounting/invoices/extract?userId=${this.selectedUser()?.ID ?? ''}`, file, { headers })
      .subscribe({
        next: res => {
          this.extracting.set(false);
          // Only fill what the file gave us; never overwrite with blanks what the user already typed.
          const found = Object.fromEntries(Object.entries(res.fields).filter(([, v]) => v)) as Partial<InvoiceForm>;
          this.form.update(f => {
            if (!f) return f;
            // Concept and type are deductions: they only fill blanks, never overwrite what the user already chose.
            const merged = { ...f, ...found };
            for (const k of ['CONCEPT', 'TYPE'] as const) if (f[k]) merged[k] = f[k];
            return found.BASE_AMOUNT || found.VAT_AMOUNT ? merged : this.recalculate(merged, 'TOTAL_AMOUNT');
          });
        },
        error: err => {
          if (err.status === 401) this.auth.logout();
          this.extracting.set(false);
          this.docError.set('ACCOUNTING.ERR_EXTRACT');
        },
      });
  }

  // ── Drag & drop onto the attachment box ──
  dragging = signal(false);

  onDragOver(event: DragEvent) {
    event.preventDefault();   // required, otherwise the browser would open the file instead of dropping it
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    this.dragging.set(true);
  }

  onDragLeave(event: DragEvent) {
    // dragleave also fires when entering a child element: only reset when leaving the box itself.
    const box = event.currentTarget as HTMLElement;
    if (!event.relatedTarget || !box.contains(event.relatedTarget as Node)) this.dragging.set(false);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (this.isNew()) this.attachNewFile(file);
    else this.attachFile(file);
  }

  clearPendingFile() {
    this.extractSub?.unsubscribe();
    this.extracting.set(false);
    this.pendingFile.set(null);
    this.docError.set('');
  }

  /** The invoice is already saved; the file goes up afterwards and any failure is shown on the page. */
  private uploadAfterCreate(id: number, file: File) {
    this.docBusy.set(true);
    this.putDocument(id, file).subscribe({
      next: res => { this.applyInvoice(res.invoice); this.docBusy.set(false); },
      error: () => { this.docBusy.set(false); this.docError.set('ACCOUNTING.ERR_UPLOAD'); },
    });
  }

  onFilePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';   // allows picking the same file again
    if (file) this.attachFile(file);
  }

  /** Shared by the file picker and drag & drop of the edit modal: uploads immediately. */
  private attachFile(file: File) {
    const inv = this.editingInvoice();
    if (!inv || this.docBusy()) return;
    if (!this.acceptFile(file)) return;

    this.docBusy.set(true);
    this.docError.set('');
    this.putDocument(inv.ID, file).subscribe({
      next: res => { this.applyInvoice(res.invoice); this.docBusy.set(false); },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.docBusy.set(false);
        this.docError.set(err.status === 415 ? 'ACCOUNTING.ERR_FILE_TYPE'
          : err.status === 413 ? 'ACCOUNTING.ERR_FILE_SIZE' : 'ACCOUNTING.ERR_UPLOAD');
      },
    });
  }

  // ── Documents tab: folder / file structure stored for the selected user ──
  docFiles = signal<{ id: number; path: string; name: string | null; size: number | null }[]>([]);
  docTreeLoading = signal(false);
  docTreeError = signal(false);

  /** Folder tree built from the stored paths (<user>/<year>/<topic>/<income|expense>/<concept>/<file>). */
  docTree = computed(() => {
    interface Node { name: string; folders: Node[]; files: { id: number; name: string; size: number | null }[]; count: number }
    const root: Node = { name: '', folders: [], files: [], count: 0 };
    for (const f of this.docFiles()) {
      const parts = f.path.split('/').filter(Boolean);
      const file = parts.pop() ?? f.path;
      let node = root;
      node.count++;
      for (const part of parts) {
        let next = node.folders.find(n => n.name === part);
        if (!next) { next = { name: part, folders: [], files: [], count: 0 }; node.folders.push(next); }
        next.count++;
        node = next;
      }
      node.files.push({ id: f.id, name: file, size: f.size });
    }
    return root;
  });

  selectTab(key: 'invoices' | 'tax' | 'docs') {
    this.tab.set(key);
    if (key === 'docs') this.loadDocTree();
    if (key === 'tax' || key === 'docs') this.loadModels();
  }

  /** Uploaded models as year folders (latest first), each with its files by quarter and model. */
  modelTree = computed(() => {
    const years = new Map<number, UploadedModel[]>();
    for (const m of this.modelFiles()) years.set(m.year, [...(years.get(m.year) ?? []), m]);
    return [...years.entries()]
      .sort(([a], [b]) => b - a)
      .map(([year, files]) => ({
        year,
        files: files.sort((a, b) => (a.quarter ?? 5) - (b.quarter ?? 5) || a.model.localeCompare(b.model)),
      }));
  });

  // ── Tax forms tab: model PDFs dropped here are kept on the server and listed under their model's button ──
  readonly taxCards = [
    { model: '303', labelKey: 'ACCOUNTING.VAT.OPEN', descKey: 'ACCOUNTING.MODEL_DESC.303' },
    { model: '130', labelKey: 'ACCOUNTING.IRPF.OPEN', descKey: 'ACCOUNTING.MODEL_DESC.130' },
    { model: '349', labelKey: 'ACCOUNTING.M349.OPEN', descKey: 'ACCOUNTING.MODEL_DESC.349' },
    { model: '390', labelKey: 'ACCOUNTING.M390.OPEN', descKey: 'ACCOUNTING.MODEL_DESC.390' },
  ] as const;

  modelFiles    = signal<UploadedModel[]>([]);
  modelsOver    = signal(false);
  modelsBusy    = signal(false);
  modelsProgress = signal<{ done: number; total: number } | null>(null);
  modelsResult  = signal<{ ok: number; errors: { name: string; reasonKey: string }[] } | null>(null);
  /** Name of the uploaded model being fetched to open its modal. */
  modelOpening  = signal('');
  /** The uploaded model the open modal starts with (null when the modal was opened from the button). */
  modelPreload  = signal<File | null>(null);

  readonly currentYear = new Date().getFullYear();

  /** Uploaded models grouped by model number and then by year (latest first, latest quarter first inside a year). */
  modelsByCard = computed(() => {
    const by: Record<string, { year: number; files: UploadedModel[] }[]> = {};
    const sorted = [...this.modelFiles()].sort((a, b) => b.year - a.year || (b.quarter ?? 0) - (a.quarter ?? 0));
    for (const m of sorted) {
      const years = (by[m.model] ??= []);
      const last = years[years.length - 1];
      if (last?.year === m.year) last.files.push(m);
      else years.push({ year: m.year, files: [m] });
    }
    return by;
  });

  /** What each uploaded PDF says, read once per file version ('error' when it has no readable text). */
  private modelReads = signal<Record<string, ReadTaxModel | 'error'>>({});
  private modelReadsRequested = new Set<string>();

  private modelKey(userId: number, m: UploadedModel): string {
    return `${userId}/${m.name}:${m.mtime}`;
  }

  private readonly readUploadedModels = effect(() => {
    const user = this.selectedUser();
    if (!user) return;
    for (const m of this.modelFiles()) {
      const key = this.modelKey(user.ID, m);
      if (this.modelReadsRequested.has(key)) continue;
      this.modelReadsRequested.add(key);
      this.readUploadedModel(user.ID, m, key);
    }
  });

  private async readUploadedModel(userId: number, m: UploadedModel, key: string) {
    let blob: Blob;
    try {
      blob = await firstValueFrom(this.http.get(`/api/accounting/users/${userId}/models/${m.name}`, { headers: this.headers(), responseType: 'blob' }));
    } catch (err) {
      if ((err as { status?: number }).status === 401) this.auth.logout();
      this.modelReadsRequested.delete(key);   // a network failure is not a verdict: no icon, and it is tried again on the next load
      return;
    }
    let result: ReadTaxModel | 'error';
    try {
      const pages = await extractPdfItems(new Uint8Array(await blob.arrayBuffer()));
      result = pages.some(p => p.length) ? parseTaxPdf(pages) : 'error';
    } catch {
      result = 'error';
    }
    this.modelReads.update(r => ({ ...r, [key]: result }));
  }

  /** What the invoices say the model should contain (no figures typed in by the user: carry-overs, withholdings…). */
  private expectedFor(m: UploadedModel): ExpectedModel {
    const rows = this.invoices();
    const quarter = m.quarter ?? 0;
    switch (m.model) {
      case '303':
        return { boxes: computeModelo303(rows.filter(i => inVatPeriod(i, m.year, quarter))).b };
      case '130':
        return { boxes: computeModelo130(rows.filter(i => i.INVOICE_YEAR === m.year), quarter).b };
      case '349': {
        const d = computeModelo349(intraGroups(rows.filter(i => inVatPeriod(i, m.year, quarter))), this.m349Operators());
        return {
          boxes: { 1: d.operators, 2: d.amount },
          operators: d.lines.map(l => ({ concept: l.concept, clave: l.clave, base: l.base, country: l.country, nif: l.nif, name: l.name })),
        };
      }
      default:
        return { boxes: computeModelo390(rows.filter(i => i.INVOICE_YEAR === m.year)).b };
    }
  }

  /** Per uploaded model name: true when the document is that model and period and every figure matches the invoices, false otherwise. Absent while it is still being read. */
  modelValid = computed<Record<string, boolean>>(() => {
    const user = this.selectedUser();
    const out: Record<string, boolean> = {};
    if (!user || this.invoicesLoading() || this.invoicesError()) return out;
    const reads = this.modelReads();
    for (const m of this.modelFiles()) {
      const read = reads[this.modelKey(user.ID, m)];
      if (!read) continue;
      const id = m.model as TaxModelId;
      out[m.name] = read !== 'error'
        && checkIdentity(read, id, m.year, m.quarter ?? 0).ok
        && readConsistency(id, read).length === 0
        && checkModel(id, this.expectedFor(m), read).ok;
    }
    return out;
  });

  loadModels() {
    const user = this.selectedUser();
    if (!user) return;
    this.loadM349();
    this.http.get<{ models: UploadedModel[] }>(`/api/accounting/users/${user.ID}/models`, { headers: this.headers() }).subscribe({
      next: res => { if (this.selectedUser()?.ID === user.ID) this.modelFiles.set(res.models); },
      error: err => { if (err.status === 401) this.auth.logout(); },
    });
  }

  /** Opens the modal of a model from its button, with nothing loaded. */
  openTaxCard(model: string) {
    this.modelPreload.set(null);
    switch (model) {
      case '303': this.openVatReport(); break;
      case '130': this.openIrpfReport(); break;
      case '349': this.openM349Report(); break;
      case '390': this.openM390Report(); break;
    }
  }

  /** Opens the modal of an uploaded model on its period, with the document already loaded in it. */
  openUploadedModel(m: UploadedModel) {
    const user = this.selectedUser();
    if (!user || this.modelOpening()) return;
    this.modelOpening.set(m.name);
    this.http.get(`/api/accounting/users/${user.ID}/models/${m.name}`, { headers: this.headers(), responseType: 'blob' }).subscribe({
      next: blob => {
        this.modelOpening.set('');
        this.openTaxCard(m.model);
        const q = m.quarter ?? 0;
        switch (m.model) {
          case '303': this.setVatPeriod(m.year, q); break;
          case '130': this.setIrpfPeriod(m.year, q); break;
          case '349': this.setM349Period(m.year, q); break;
          case '390': this.setM390Year(m.year); break;
        }
        this.modelPreload.set(new File([blob], `${m.name}.pdf`, { type: 'application/pdf' }));
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.modelOpening.set('');
        this.modelsResult.set({ ok: 0, errors: [{ name: m.name, reasonKey: 'ACCOUNTING.MODELS_ERR_OPEN' }] });
      },
    });
  }

  onModelsOver(event: DragEvent) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    this.modelsOver.set(true);
  }

  onModelsLeave(event: DragEvent) {
    const box = event.currentTarget as HTMLElement;
    if (!event.relatedTarget || !box.contains(event.relatedTarget as Node)) this.modelsOver.set(false);
  }

  onModelsDrop(event: DragEvent) {
    event.preventDefault();
    this.modelsOver.set(false);
    this.uploadModels(Array.from(event.dataTransfer?.files ?? []));
  }

  onModelsPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.uploadModels(files);
  }

  clearModelsResult() {
    this.modelsResult.set(null);
  }

  private async uploadModels(files: File[]) {
    const user = this.selectedUser();
    if (!user || this.modelsBusy() || !files.length) return;
    this.modelsBusy.set(true);
    this.modelsResult.set(null);
    this.modelsProgress.set({ done: 0, total: files.length });
    let ok = 0;
    const errors: { name: string; reasonKey: string }[] = [];

    for (const [index, file] of files.entries()) {
      const reasonKey = await this.uploadOneModel(user.ID, file);
      if (reasonKey) errors.push({ name: file.name, reasonKey });
      else ok++;
      this.modelsProgress.set({ done: index + 1, total: files.length });
    }
    this.modelsBusy.set(false);
    this.modelsProgress.set(null);
    this.modelsResult.set({ ok, errors });
    this.loadModels();
  }

  /** Reads which model, year and quarter the PDF is from its own text and stores it under that name. Returns null on success or the i18n key of the failure. */
  private async uploadOneModel(userId: number, file: File): Promise<string | null> {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return 'ACCOUNTING.CHECK.ERR_NOT_PDF';
    if (file.size > MAX_DOC_BYTES) return 'ACCOUNTING.CHECK.ERR_TOO_BIG';
    let name: string | null;
    try {
      const pages = await extractPdfItems(new Uint8Array(await file.arrayBuffer()));
      if (!pages.some(p => p.length)) return 'ACCOUNTING.CHECK.ERR_NO_TEXT';
      name = taxModelName(parseTaxPdf(pages));
    } catch {
      return 'ACCOUNTING.CHECK.ERR_READ';
    }
    if (!name) return 'ACCOUNTING.MODELS_ERR_UNKNOWN';
    try {
      const headers = this.headers().set('Content-Type', 'application/pdf');
      await firstValueFrom(this.http.put(`/api/accounting/users/${userId}/models/${name}`, file, { headers }));
      return null;
    } catch (err) {
      if ((err as { status?: number }).status === 401) this.auth.logout();
      return 'ACCOUNTING.DOCS_ERR_UPLOAD';
    }
  }

  loadDocTree() {
    const user = this.selectedUser();
    if (!user) return;
    this.docTreeLoading.set(true);
    this.docTreeError.set(false);
    this.http.get<{ files: { id: number; path: string; name: string | null; size: number | null }[] }>(
      `/api/accounting/users/${user.ID}/documents`, { headers: this.headers() }).subscribe({
      next: res => { this.docFiles.set(res.files); this.docTreeLoading.set(false); },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.docTreeLoading.set(false);
        this.docTreeError.set(true);
      },
    });
  }

  /** Opens a file of the tree in a new tab (same as the document link of the invoices table). */
  openStoredFile(id: number) {
    const inv = this.invoices().find(i => i.ID === id);
    if (inv) this.fetchDocument(inv, false);
  }

  /** Downloads a zip with every file of a tree folder and its sub-folders, keeping the stored folder layout. */
  downloadFolder(node: { name: string; folders: unknown[]; files: { id: number }[] }, event: Event) {
    event.preventDefault();
    event.stopPropagation();
    const ids: number[] = [];
    const walk = (n: { folders: unknown[]; files: { id: number }[] }) => {
      for (const f of n.files) ids.push(f.id);
      for (const sub of n.folders as typeof n[]) walk(sub);
    };
    walk(node);
    this.downloadZip(ids, node.name);
  }

  downloadModelFolder(y: { year: number; files: UploadedModel[] }, event: Event) {
    event.preventDefault();
    event.stopPropagation();
    const user = this.selectedUser();
    if (!user || !y.files.length || this.zipBusy()) return;
    this.zipBusy.set(true);
    this.docError.set('');
    const names = y.files.map(f => f.name);
    this.http.post(`/api/accounting/users/${user.ID}/models/zip`, { names }, { headers: this.headers(), responseType: 'blob' }).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const a = globalThis.document.createElement('a');
        a.href = url;
        a.download = `modelos-${y.year}-${user.NICK}-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        this.zipBusy.set(false);
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.zipBusy.set(false);
        this.docError.set('ACCOUNTING.ERR_DOWNLOAD');
      },
    });
  }

  formatSize(bytes: number | null): string {
    if (bytes == null) return '';
    return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  // ── Documents tab (ADMIN): drop files, match them to invoices by file name and attach them ──
  readonly isAdmin = this.auth.getProfile() === 'ADMIN';
  docsOver = signal(false);
  docsBusy = signal(false);
  /** Progress while processing, and the summary once finished. */
  docsProgress = signal<{ done: number; total: number } | null>(null);
  docsResult = signal<{ ok: number; errors: { name: string; reasonKey: string }[] } | null>(null);

  onDocsOver(event: DragEvent) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    this.docsOver.set(true);
  }

  onDocsLeave(event: DragEvent) {
    const box = event.currentTarget as HTMLElement;
    if (!event.relatedTarget || !box.contains(event.relatedTarget as Node)) this.docsOver.set(false);
  }

  onDocsDrop(event: DragEvent) {
    event.preventDefault();
    this.docsOver.set(false);
    this.assignDocuments(Array.from(event.dataTransfer?.files ?? []));
  }

  onDocsPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.assignDocuments(files);
  }

  clearDocsResult() {
    this.docsResult.set(null);
  }

  /**
   * Each file is looked up in the invoices of the selected user by its file name (the DOCUMENT column,
   * case-insensitive). A match without a file yet gets the document attached; everything else is reported.
   */
  private async assignDocuments(files: File[]) {
    if (!this.isAdmin || this.docsBusy() || !files.length) return;
    this.docsBusy.set(true);
    this.docsResult.set(null);
    this.docsProgress.set({ done: 0, total: files.length });
    let ok = 0;
    const errors: { name: string; reasonKey: string }[] = [];

    for (const [index, file] of files.entries()) {
      const reasonKey = await this.assignOne(file);
      if (reasonKey) errors.push({ name: file.name, reasonKey });
      else ok++;
      this.docsProgress.set({ done: index + 1, total: files.length });
    }
    this.docsBusy.set(false);
    this.docsProgress.set(null);
    this.docsResult.set({ ok, errors });
    this.loadDocTree();
  }

  /** Returns null when the file was attached, or the i18n key of the reason it was not. */
  private async assignOne(file: File): Promise<string | null> {
    const norm = (n: string | null | undefined) => (n ?? '').trim().toLowerCase();
    if (file.size > MAX_DOC_BYTES) return 'ACCOUNTING.DOCS_ERR_SIZE';
    if (!ALLOWED_DOC_TYPES.includes(file.type)) return 'ACCOUNTING.DOCS_ERR_TYPE';
    const matches = this.invoices().filter(i => norm(i.DOCUMENT) === norm(file.name));
    if (!matches.length) return 'ACCOUNTING.DOCS_ERR_NO_MATCH';
    const free = matches.filter(i => !i.HAS_FILE);
    if (!free.length) return 'ACCOUNTING.DOCS_ERR_HAS_FILE';
    if (free.length > 1) return 'ACCOUNTING.DOCS_ERR_AMBIGUOUS';
    try {
      const res = await firstValueFrom(this.putDocument(free[0].ID, file));
      this.applyInvoice(res.invoice);
      return null;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) this.auth.logout();
      return status === 415 ? 'ACCOUNTING.DOCS_ERR_TYPE' : status === 413 ? 'ACCOUNTING.DOCS_ERR_SIZE' : 'ACCOUNTING.DOCS_ERR_UPLOAD';
    }
  }

  removeDocument() {
    const inv = this.editingInvoice();
    if (!inv || this.docBusy()) return;
    if (!globalThis.confirm(this.translate.instant('ACCOUNTING.CONFIRM_REMOVE_FILE'))) return;
    this.docBusy.set(true);
    this.docError.set('');
    this.http.delete<{ invoice: InvoiceRecord }>(`/api/accounting/invoices/${inv.ID}/document`, { headers: this.headers() }).subscribe({
      next: res => { this.applyInvoice(res.invoice); this.docBusy.set(false); },
      error: () => { this.docBusy.set(false); this.docError.set('ACCOUNTING.ERR_UPLOAD'); },
    });
  }

  // ── Comments: written straight from the invoice modal, independent of the Edit/Cancel flow ──
  readonly maxComment = 2000;
  commentText  = signal('');
  commentBusy  = signal(false);
  commentError = signal('');
  commentAdded = signal(false);

  /** Comments already written on the invoice being viewed (oldest first). */
  comments        = signal<InvoiceComment[]>([]);
  commentsLoading = signal(false);
  commentsError   = signal(false);

  private loadComments(invoiceId: number) {
    this.commentsLoading.set(true);
    this.http.get<{ comments: InvoiceComment[] }>(`/api/accounting/invoices/${invoiceId}/comments`, { headers: this.headers() }).subscribe({
      next: res => {
        if (this.editingInvoice()?.ID !== invoiceId) return;   // another invoice was opened meanwhile
        this.comments.set(res.comments);
        this.commentsLoading.set(false);
        // The user has now seen them: mark as read up to the last comment shown.
        const shown = res.comments.reduce((max, c) => Math.max(max, c.ID), 0);
        const row = this.invoices().find(i => i.ID === invoiceId) ?? this.editingInvoice();
        if (shown > 0 && (row?.UNREAD_COUNT ?? 0) > 0) this.markCommentsRead(invoiceId, shown);
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        if (this.editingInvoice()?.ID !== invoiceId) return;
        this.commentsError.set(true);
        this.commentsLoading.set(false);
      },
    });
  }

  /** Tells the server these comments were read; the row in the table then loses its "unread" mark. */
  private markCommentsRead(invoiceId: number, upTo: number) {
    this.http.post<{ invoice: InvoiceRecord }>(`/api/accounting/invoices/${invoiceId}/comments/seen`, { upTo }, { headers: this.headers() }).subscribe({
      next: res => {
        const unread = res.invoice.UNREAD_COUNT;
        const preview = res.invoice.UNREAD_PREVIEW ?? null;
        this.invoices.update(list => list.map(i => (i.ID === invoiceId ? { ...i, UNREAD_COUNT: unread, UNREAD_PREVIEW: preview } : i)));
        this.editingInvoice.update(e => (e?.ID === invoiceId ? { ...e, UNREAD_COUNT: unread, UNREAD_PREVIEW: preview } : e));
      },
      error: err => { if (err.status === 401) this.auth.logout(); },   // not being able to mark as read is not worth an error message
    });
  }

  addComment() {
    const inv = this.editingInvoice();
    const comment = this.commentText().trim();
    if (!inv || inv.ID === 0 || !comment || this.commentBusy()) return;
    this.commentBusy.set(true);
    this.commentError.set('');
    this.commentAdded.set(false);
    this.http.post<{ invoice: InvoiceRecord }>(`/api/accounting/invoices/${inv.ID}/comments`, { comment }, { headers: this.headers() }).subscribe({
      next: res => {
        this.commentBusy.set(false);
        this.commentText.set('');
        this.commentAdded.set(true);
        // Only the counter changes: keep the modal's invoice in sync without touching unsaved edits in the form.
        this.invoices.update(list => list.map(i => (i.ID === inv.ID ? { ...i, COMMENT_COUNT: res.invoice.COMMENT_COUNT, UNREAD_COUNT: res.invoice.UNREAD_COUNT } : i)));
        this.editingInvoice.update(e => (e?.ID === inv.ID ? { ...e, COMMENT_COUNT: res.invoice.COMMENT_COUNT, UNREAD_COUNT: res.invoice.UNREAD_COUNT } : e));
        this.loadComments(inv.ID);   // show the new comment in the list
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.commentBusy.set(false);
        this.commentError.set('ACCOUNTING.ERR_COMMENT');
      },
    });
  }

  /** Modal buttons: view / download the attachment of the invoice being edited. */
  openDocument(download: boolean) {
    const inv = this.editingInvoice();
    if (!inv || this.docBusy()) return;
    this.fetchDocument(inv, download);
  }

  /** Table link: opens the attachment without opening the row's modal. */
  viewDocument(event: Event, inv: InvoiceRecord) {
    event.preventDefault();
    event.stopPropagation();
    this.fetchDocument(inv, false);
  }

  /** Fetches the file with the auth header (a plain link cannot send it) and opens or saves it. */
  private fetchDocument(inv: InvoiceRecord, download: boolean) {
    // Open the tab synchronously (inside the click) so the popup blocker lets it through.
    const tab = download ? null : window.open('', '_blank');
    this.docError.set('');
    this.http.get(`/api/accounting/invoices/${inv.ID}/document`, { headers: this.headers(), responseType: 'blob' }).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        if (download) {
          const a = globalThis.document.createElement('a');
          a.href = url;
          a.download = inv.DOCUMENT ?? 'document';
          a.click();
        } else if (tab) {
          tab.location.href = url;
        } else {
          window.open(url, '_blank');
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: () => { tab?.close(); this.docError.set('ACCOUNTING.ERR_DOWNLOAD'); },
    });
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.confirming()) this.cancelConfirm();
    else if (this.vatReport()) this.vatReport.set(null);
    else if (this.irpfReport()) this.irpfReport.set(null);
    else if (this.m349Report()) this.m349Report.set(null);
    else if (this.m390Report()) this.m390Report.set(null);
    else if (this.editingInvoice()) this.closeModal();
  }

  private fieldValue(inv: InvoiceRecord, key: EditKey): string {
    if (key === 'INTRA_COMMUNITY') return inv.INTRA_COMMUNITY ? '1' : '0';
    const v = inv[key];
    return v === null || v === undefined ? '' : String(v);
  }

  private sameValue(f: EditField, a: string, b: string): boolean {
    if (f.kind === 'money' || f.kind === 'percent') {
      if (a.trim() === '' || b.trim() === '') return a.trim() === b.trim();
      return Number(a) === Number(b);
    }
    return a.trim() === b.trim();
  }

  private shown(f: EditField, v: string): string {
    if (v.trim() === '') return this.translate.instant('ACCOUNTING.EMPTY_VALUE');
    if (f.kind === 'enum') return this.t(f.group!, v);
    if (f.kind === 'toggle') return this.translate.instant(v === '1' ? 'ACCOUNTING.YES' : 'ACCOUNTING.NO');
    if (f.kind === 'percent') return `${v}%`;
    if (f.kind === 'money') return formatNumber(Number(v), 'en-US', '1.2-2');
    return v;
  }

  ngOnInit() {
    if (!isPlatformBrowser(this.platformId)) return;
    this.http.get<{ users: UserRecord[] }>('/api/accounting/users', { headers: this.headers() }).subscribe({
      next: res => {
        this.users.set(res.users);
        this.loading.set(false);
        if (!this.canBrowseUsers && res.users.length) this.selectUser(res.users[0]);   // customer: straight to their invoices
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  setUserFilter(key: string, value: string) {
    this.userFilters.update(f => ({ ...f, [key]: value }));
  }

  setInvoiceFilter(key: string, value: string) {
    this.invoiceFilters.update(f => ({ ...f, [key]: value }));
  }

  selectUser(user: UserRecord) {
    this.selectedUser.set(user);
    this.tab.set('invoices');
    this.docsResult.set(null);
    this.docFiles.set([]);
    this.modelFiles.set([]);
    this.modelsResult.set(null);
    this.sort.set({ key: 'id', dir: 'asc' });
    this.expandedYears.set([]);
    this.closeDropdown();
    this.invoices.set([]);
    this.invoicesError.set(false);
    this.invoicesLoading.set(true);
    this.http
      .get<{ invoices: InvoiceRecord[] }>(`/api/accounting/users/${user.ID}/invoices`, { headers: this.headers() })
      .subscribe({
        next: res => {
          // Ignore a late response if the user clicked another row meanwhile.
          if (this.selectedUser()?.ID !== user.ID) return;
          this.invoices.set(res.invoices);
          this.invoicesLoading.set(false);
        },
        error: err => {
          if (err.status === 401) this.auth.logout();
          if (this.selectedUser()?.ID !== user.ID) return;
          this.invoicesError.set(true);
          this.invoicesLoading.set(false);
        },
      });
  }

  closeInvoices() {
    this.selectedUser.set(null);
    this.invoices.set([]);
  }

  enumSelected(prefix: string, key: string): string[] {
    return this.enumFilters()[`${prefix}.${key}`] ?? [];
  }

  toggleEnumValue(prefix: string, key: string, value: string) {
    const id = `${prefix}.${key}`;
    this.enumFilters.update(f => {
      const cur = f[id] ?? [];
      return { ...f, [id]: cur.includes(value) ? cur.filter(v => v !== value) : [...cur, value] };
    });
  }

  clearEnum(prefix: string, key: string) {
    this.enumFilters.update(f => ({ ...f, [`${prefix}.${key}`]: [] }));
  }

  toggleDropdown(event: Event, prefix: string, col: Column<any>) {
    event.stopPropagation();
    this.columnsMenu.set(null);
    const open = this.openDropdown();
    if (open && open.prefix === prefix && open.col.key === col.key) { this.closeDropdown(); return; }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.openDropdown.set({ prefix, col, top: rect.bottom + 4, left: rect.left, minWidth: rect.width });
  }

  @HostListener('document:click')
  @HostListener('window:scroll')
  @HostListener('window:resize')
  closeDropdown() {
    if (this.openDropdown()) this.openDropdown.set(null);
    if (this.columnsMenu()) this.columnsMenu.set(null);
    if (this.modelColumnsMenu()) this.modelColumnsMenu.set(null);
    if (this.calendar()) this.calendar.set(null);
  }

  private applyFilters<T>(
    rows: T[], columns: Column<T>[], filters: Record<string, string | undefined>, prefix: string,
  ): T[] {
    const enums = this.enumFilters();
    const active = columns
      .map(c => c.enumGroup
        ? { c, q: '', sel: enums[`${prefix}.${c.key}`] ?? [] }
        : { c, q: normalize(filters[c.key] ?? ''), sel: [] as string[] })
      .filter(x => x.q || x.sel.length);
    if (!active.length) return rows;
    return rows.filter(row => active.every(({ c, q, sel }) =>
      c.enumGroup ? sel.includes(c.raw!(row)) : normalize(c.text(row)).includes(q)));
  }

  private t(group: string, value: string): string {
    return this.translate.instant(`ACCOUNTING.ENUM.${group}.${value}`);
  }

  private headers() {
    return new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
  }
}
