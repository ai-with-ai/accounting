import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AccountingComponent } from './accounting.component';

const USER = {
  ID: 1, CREATED: '2026-11-07T11:02:00', MODIFIED: null, NICK: 'ddedde', EMAIL: 'a@b.c',
  NAME: 'Carlos', SURNAME: 'Esteban', PROFILE: 'ADMIN', STATUS: 'ACTIVE',
};
const INVOICE = {
  ID: 50, INVOICE_DATE: '2025-12-31', INVOICE_YEAR: 2025, INVOICE_QUARTER: 4, TOPIC: 'WORK', CARD: 'ING_WORK',
  CONCEPT: 'CARLOS', STATUS: 'PENDING', DOCUMENT: 'Invoice.pdf', HAS_FILE: 1, DOC_MIME: 'application/pdf', DOC_SIZE: 2048, TYPE: 'INGRESO',
  TOTAL_AMOUNT: '100.00', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '100.00', AMORT_PCT: null, COMMENT_COUNT: 0,
};

describe('AccountingComponent invoice modal', () => {
  beforeEach(async () => {
    localStorage.clear();   // the hidden-columns choice is persisted there and must not leak between tests
    localStorage.setItem('accounting.invoices.hiddenColumns', '[]');   // every column visible: the tests address columns by position
    await TestBed.configureTestingModule({
      imports: [AccountingComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService({ fallbackLang: 'es' })],
    }).compileComponents();
  });

  function openInvoicesView(invoices: object[] = [INVOICE]) {
    const fixture = TestBed.createComponent(AccountingComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/accounting/users').flush({ users: [USER] });
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('tbody tr')!.click();
    http.expectOne('/api/accounting/users/1/invoices').flush({ invoices });
    fixture.detectChanges();
    return { fixture, http };
  }

  it('opens the modal when an invoice row is clicked', () => {
    const { fixture } = openInvoicesView();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role=dialog]')).toBeNull();

    root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
    fixture.detectChanges();

    expect(root.querySelector('[role=dialog]')).not.toBeNull();
    expect(root.querySelector('#inv-INVOICE_DATE')).not.toBeNull();
  });

  it('shows the confirmation with the summary of changes and saves on confirm', () => {
    const { fixture, http } = openInvoicesView();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
    fixture.detectChanges();

    const doc = root.querySelector<HTMLInputElement>('#inv-AMORT_PCT')!;
    doc.value = '25';
    doc.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[role=dialog] button'));
    const edit = buttons.find(b => b.textContent?.trim() === 'ACCOUNTING.EDIT')!;
    expect(edit.disabled).toBe(false);
    edit.click();
    fixture.detectChanges();

    const alert = root.querySelector('[role=alertdialog]')!;
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('25%');
    expect(alert.textContent).toContain('ACCOUNTING.COL_AMORT');

    Array.from(alert.querySelectorAll('button')).find(b => b.textContent?.includes('CONFIRM_APPLY'))!.click();
    const req = http.expectOne('/api/accounting/invoices/50');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.AMORT_PCT).toBe('25');
    req.flush({ invoice: { ...INVOICE, AMORT_PCT: 25 } });
    fixture.detectChanges();

    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(root.textContent).toContain('25%');
  });

  it('shows the breadcrumb right under the title (no subtitle) once a user is selected', () => {
    const fixture = TestBed.createComponent(AccountingComponent);
    const http = TestBed.inject(HttpTestingController);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne('/api/accounting/users').flush({ users: [USER] });
    fixture.detectChanges();

    // User list: subtitle visible, no breadcrumb.
    expect(root.querySelector('nav[aria-label=Breadcrumb]')).toBeNull();
    expect(root.querySelector('h1 + p')?.textContent).toContain('ACCOUNTING.SUBTITLE');

    root.querySelector<HTMLElement>('tbody tr')!.click();
    http.expectOne('/api/accounting/users/1/invoices').flush({ invoices: [INVOICE] });
    fixture.detectChanges();

    // Invoices of a user: breadcrumb is the element right after the h1, subtitle is gone.
    const nav = root.querySelector('h1 + nav[aria-label=Breadcrumb]');
    expect(nav).not.toBeNull();
    expect(nav!.textContent).toContain('ddedde');
    expect(root.querySelector('h1 + p')).toBeNull();
    expect(root.textContent).not.toContain('ACCOUNTING.SUBTITLE');

    // Clicking "Contabilidad" in the breadcrumb goes back to the list.
    nav!.querySelector<HTMLElement>('button')!.click();
    fixture.detectChanges();
    expect(root.querySelector('nav[aria-label=Breadcrumb]')).toBeNull();
    expect(root.querySelector('h1 + p')).not.toBeNull();
  });

  describe('Documento column', () => {
    const WITHOUT_FILE = { ...INVOICE, ID: 51, DOCUMENT: 'ss_2025_11.pdf', HAS_FILE: 0, DOC_MIME: null, DOC_SIZE: null };

    it('shows a link when the row has a file and gray text when it does not', () => {
      const { fixture } = openInvoicesView([INVOICE, WITHOUT_FILE]);
      const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('#invoices-table tbody tr'));
      const docCell = (row: Element) => row.querySelector('td:nth-child(9)')!;

      const withFile = docCell(rows[0]);
      expect(withFile.querySelector('a')?.textContent).toContain('Invoice.pdf');
      expect(withFile.querySelector('span.text-slate-500')).toBeNull();

      const without = docCell(rows[1]);
      expect(without.querySelector('a')).toBeNull();
      expect(without.querySelector('span.text-slate-500')?.textContent).toContain('ss_2025_11.pdf');
    });

    it('clicking the link fetches the file with auth and does not open the modal', () => {
      const { fixture, http } = openInvoicesView();
      const root = fixture.nativeElement as HTMLElement;
      vi.spyOn(window, 'open').mockReturnValue(null);

      root.querySelector<HTMLElement>('#invoices-table tbody tr td:nth-child(9) a')!.click();
      fixture.detectChanges();

      const req = http.expectOne('/api/accounting/invoices/50/document');
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(root.querySelector('[role=dialog]')).toBeNull();
      req.flush(new Blob(['%PDF-1.4']));
    });
  });

  describe('VAT recalculation in the modal', () => {
    function openModal() {
      const { fixture } = openInvoicesView();
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      fixture.detectChanges();
      const type = (id: string, value: string) => {
        const input = root.querySelector<HTMLInputElement>(`#inv-${id}`)!;
        input.value = value;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      const read = (id: string) => root.querySelector<HTMLInputElement>(`#inv-${id}`)!.value;
      return { type, read, root };
    }

    it('changing VAT % recalculates base and VAT €', () => {
      const { type, read } = openModal();          // total 100.00, vat 0, base 100.00
      type('VAT_RATE', '21');
      expect(read('BASE_AMOUNT')).toBe('82,64');
      expect(read('VAT_AMOUNT')).toBe('17,36');
      expect(read('TOTAL_AMOUNT')).toBe('100,00');
    });

    it('changing the total recalculates base and VAT € with the current VAT %', () => {
      const { type, read } = openModal();
      type('VAT_RATE', '21');
      type('TOTAL_AMOUNT', '121');
      expect(read('BASE_AMOUNT')).toBe('100,00');
      expect(read('VAT_AMOUNT')).toBe('21,00');
    });

    it('editing the base or the VAT € changes no other field', () => {
      const { type, read } = openModal();
      type('BASE_AMOUNT', '80');
      expect(read('VAT_AMOUNT')).toBe('0,00');
      expect(read('TOTAL_AMOUNT')).toBe('100,00');
      expect(read('VAT_RATE')).toBe('0');
      type('VAT_AMOUNT', '5');
      expect(read('BASE_AMOUNT')).toBe('80');
      expect(read('TOTAL_AMOUNT')).toBe('100,00');
      expect(read('VAT_RATE')).toBe('0');
    });

    it('shows a comma as decimal separator and turns "." into ","', () => {
      const { type, read, root } = openModal();
      const input = (id: string) => root.querySelector<HTMLInputElement>(`#inv-${id}`)!;
      type('TOTAL_AMOUNT', '12.5');                                  // pasted / typed with a dot
      expect(read('TOTAL_AMOUNT')).toBe('12,5');
      type('TOTAL_AMOUNT', 'a1,2,3x');                               // only digits and one comma survive
      expect(read('TOTAL_AMOUNT')).toBe('1,23');
      const total = input('TOTAL_AMOUNT');
      total.value = '7'; total.setSelectionRange(1, 1);
      const key = new KeyboardEvent('keydown', { key: '.', cancelable: true });
      total.dispatchEvent(key);                                      // the "." key writes ","
      expect(key.defaultPrevented).toBe(true);
      expect(read('TOTAL_AMOUNT')).toBe('7,');
    });

    it('leaves the other amounts alone while the input is blank', () => {
      const { type, read } = openModal();
      type('TOTAL_AMOUNT', '');
      expect(read('BASE_AMOUNT')).toBe('100,00');
      expect(read('VAT_AMOUNT')).toBe('0,00');
    });
  });

  it('uploads the picked file to the document endpoint and refreshes the row', () => {
    const { fixture, http } = openInvoicesView();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
    fixture.detectChanges();

    const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['%PDF-1.4'], 'my invoice.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));

    const req = http.expectOne('/api/accounting/invoices/50/document');
    expect(req.request.method).toBe('PUT');
    expect(req.request.headers.get('X-File-Name')).toBe('my%20invoice.pdf');
    req.flush({ invoice: { ...INVOICE, DOCUMENT: 'my invoice.pdf', DOC_SIZE: 8 } });
    fixture.detectChanges();

    expect(root.textContent).toContain('my invoice.pdf');
  });

  it('adds a comment from the modal, clears the box and updates the counter', () => {
    const { fixture, http } = openInvoicesView();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
    fixture.detectChanges();

    const box = root.querySelector<HTMLTextAreaElement>('#invoice-comment')!;
    const button = () => [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === 'ACCOUNTING.COMMENT_ADD');
    expect(button()).toBeUndefined();   // nothing written yet: the footer button is still "Edit"

    box.value = '  Falta la factura de marzo  ';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button()!.click();

    const req = http.expectOne('/api/accounting/invoices/50/comments');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ comment: 'Falta la factura de marzo' });
    req.flush({ invoice: { ...INVOICE, COMMENT_COUNT: 1 } });
    fixture.detectChanges();

    expect(box.value).toBe('');
    expect(root.querySelector('label[for=invoice-comment]')!.textContent).toContain('(1)');
  });

  it('rejects files that are not PDF or images without calling the server', () => {
    const { fixture, http } = openInvoicesView();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
    fixture.detectChanges();

    const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'notes.txt', { type: 'text/plain' })] });
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    http.expectNone('/api/accounting/invoices/50/document');
    expect(root.textContent).toContain('ACCOUNTING.ERR_FILE_TYPE');
  });

  describe('Summary of the invoices on screen', () => {
    const EXPENSE = { ...INVOICE, ID: 52, TYPE: 'GASTO', TOTAL_AMOUNT: '121.00', VAT_RATE: 21, VAT_AMOUNT: '21.00', BASE_AMOUNT: '100.00' };

    it('puts DOCUMENT before TYPE in the header', () => {
      const { fixture } = openInvoicesView();
      const heads = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('#invoices-table thead tr:nth-child(2) th'));
      expect(heads[8].textContent).toContain('ACCOUNTING.COL_DOCUMENT');
      expect(heads[9].textContent).toContain('ACCOUNTING.COL_TYPE');
    });

    it('shows the invoice count and the sum of TOTAL in the super header', () => {
      const { fixture } = openInvoicesView([INVOICE, EXPENSE]);
      const text = (fixture.nativeElement as HTMLElement).querySelector('#invoices-table thead tr:nth-child(1)')!.textContent!;
      expect(text).toContain('2');
      expect(text).toContain('221.00');
    });

    it('shows one card per type with count, total, base and VAT, and no summary row under the filters', () => {
      const { fixture } = openInvoicesView([INVOICE, EXPENSE]);
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('#invoices-table thead tr:nth-child(4)')).toBeNull();
      const card = (kind: string) => root.querySelector(`#selection-summary [data-kind="${kind}"]`)!;
      const text = (kind: string) => card(kind).textContent!.replace(/\s+/g, ' ');
      expect(text('INGRESO')).toContain('100.00');
      expect(card('INGRESO').querySelector('span')!.textContent!.trim()).toBe('1');
      expect(text('GASTO')).toContain('121.00');
      expect(text('GASTO')).toContain('21.00');
      expect(card('ACTIVO').querySelector('span')!.textContent!.trim()).toBe('0');
    });
  });

  describe('Year summary table', () => {
    const EXPENSE = { ...INVOICE, ID: 52, TYPE: 'GASTO', TOTAL_AMOUNT: '121.00', VAT_RATE: 21, VAT_AMOUNT: '21.00', BASE_AMOUNT: '100.00' };
    const OLD = { ...INVOICE, ID: 53, INVOICE_DATE: '2024-03-01', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1,
                  TOTAL_AMOUNT: '50.00', BASE_AMOUNT: '50.00', VAT_AMOUNT: '0.00' };
    // The summary is a row of panels (all / income / expenses / assets), one table each: read a row across all of them.
    const rowCells = (root: HTMLElement, selector: string) =>
      Array.from(root.querySelectorAll('#year-summary table')).flatMap(t =>
        Array.from(t.querySelectorAll(`${selector} > *`)).map(c => c.textContent!.trim()));

    // The summary starts collapsed behind the "Histórico" accordion: open it first.
    const openSummaryView = (invoices: unknown[]) => {
      const view = openInvoicesView(invoices as never);
      (view.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('button[aria-controls=year-summary]')!.click();
      view.fixture.detectChanges();
      return view;
    };

    it('is collapsed by default and the Histórico accordion expands and collapses it', () => {
      const { fixture } = openInvoicesView([INVOICE]);
      const root = fixture.nativeElement as HTMLElement;
      const btn = root.querySelector<HTMLElement>('button[aria-controls=year-summary]')!;
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      expect(root.querySelector('#year-summary')).toBeNull();
      btn.click();
      fixture.detectChanges();
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('#year-summary')).not.toBeNull();
      btn.click();
      fixture.detectChanges();
      expect(root.querySelector('#year-summary')).toBeNull();
    });

    it('has one row per year (newest first) with count, total, base and VAT, plus incomes and expenses', () => {
      const { fixture } = openSummaryView([INVOICE, EXPENSE, OLD]);
      const root = fixture.nativeElement as HTMLElement;
      const rows = root.querySelectorAll('#year-summary [data-kind="all"] tbody tr');
      expect(rows.length).toBe(2);
      // year | all | incomes | expenses | assets (each: n, total, base, vat)
      expect(rowCells(root, 'tbody tr:nth-child(1)')).toEqual(
        ['2025', '2', '221.00', '200.00', '21.00', '1', '100.00', '100.00', '0.00', '1', '121.00', '100.00', '21.00', '0', '0.00', '0.00', '0.00']);
      expect(rowCells(root, 'tbody tr:nth-child(2)')).toEqual(
        ['2024', '1', '50.00', '50.00', '0.00', '1', '50.00', '50.00', '0.00', '0', '0.00', '0.00', '0.00', '0', '0.00', '0.00', '0.00']);
    });

    it('adds a grand-total row', () => {
      const { fixture } = openSummaryView([INVOICE, EXPENSE, OLD]);
      expect(rowCells(fixture.nativeElement as HTMLElement, 'tfoot tr')).toEqual(
        ['ACCOUNTING.SUM_ALL', '3', '271.00', '250.00', '21.00', '2', '150.00', '150.00', '0.00', '1', '121.00', '100.00', '21.00', '0', '0.00', '0.00', '0.00']);
    });

    it('shows the assets block', () => {
      const ASSET = { ...INVOICE, ID: 54, TYPE: 'ACTIVO', TOTAL_AMOUNT: '300.00', BASE_AMOUNT: '300.00', VAT_AMOUNT: '0.00' };
      const { fixture } = openSummaryView([INVOICE, ASSET]);
      expect(rowCells(fixture.nativeElement as HTMLElement, 'tbody tr')).toEqual(
        ['2025', '2', '400.00', '400.00', '0.00', '1', '100.00', '100.00', '0.00', '0', '0.00', '0.00', '0.00', '1', '300.00', '300.00', '0.00']);
    });

    it('expands a year into T1–T4 when its year is clicked, and collapses it again', () => {
      const Q1 = { ...INVOICE, ID: 55, INVOICE_DATE: '2025-02-02', INVOICE_QUARTER: 1, TOTAL_AMOUNT: '40.00', BASE_AMOUNT: '40.00' };
      const { fixture } = openSummaryView([INVOICE, Q1]);   // INVOICE itself is in quarter 4
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelectorAll('#year-summary .quarter-row').length).toBe(0);

      const toggle = () => root.querySelector<HTMLElement>('#year-summary tbody tr th button')!.click();
      toggle();
      fixture.detectChanges();
      const quarters = Array.from(root.querySelectorAll('#year-summary [data-kind="all"] .quarter-row'));
      // every panel gets the same four quarter rows, so they stay aligned
      expect(root.querySelectorAll('#year-summary .quarter-row').length).toBe(16);
      expect(quarters.map(q => q.querySelector('th')!.textContent!.trim())).toEqual(['T1', 'T2', 'T3', 'T4']);
      const cells = (q: Element) => Array.from(q.children).slice(0, 5).map(c => c.textContent!.trim());
      expect(cells(quarters[0])).toEqual(['T1', '1', '40.00', '40.00', '0.00']);
      expect(cells(quarters[1])).toEqual(['T2', '0', '0.00', '0.00', '0.00']);
      expect(cells(quarters[3])).toEqual(['T4', '1', '100.00', '100.00', '0.00']);

      toggle();
      fixture.detectChanges();
      expect(root.querySelectorAll('#year-summary .quarter-row').length).toBe(0);
    });

    it('draws one tinted panel per block, in the colours green / red / yellow', () => {
      const { fixture } = openSummaryView([INVOICE, EXPENSE]);
      const panels = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('#year-summary [data-kind]'));
      expect(panels.map(p => p.dataset['kind'])).toEqual(['all', 'INGRESO', 'GASTO', 'ACTIVO']);
      const glow = (kind: string) => panels.find(p => p.dataset['kind'] === kind)!.style.background;
      expect(glow('INGRESO')).toContain('34, 197, 94');     // green
      expect(glow('GASTO')).toContain('244, 63, 94');       // red
      expect(glow('ACTIVO')).toContain('234, 179, 8');      // yellow
      expect(panels.every(p => p.style.background.includes('radial-gradient'))).toBe(true);
      expect(panels.every(p => p.style.boxShadow === '')).toBe(true);   // the colour stays inside the tables: no glow around them
    });

    it('is hidden when there are no invoices', () => {
      const { fixture } = openInvoicesView([]);
      expect((fixture.nativeElement as HTMLElement).querySelector('#year-summary')).toBeNull();
    });
  });

  describe('Excel export', () => {
    const EXPENSE = { ...INVOICE, ID: 52, TYPE: 'GASTO', TOTAL_AMOUNT: '121.00', VAT_RATE: 21, VAT_AMOUNT: '21.00', BASE_AMOUNT: '100.00' };
    let blobs: Blob[];
    let downloads: string[];

    beforeEach(() => {
      blobs = [];
      downloads = [];
      URL.createObjectURL = (b: Blob | MediaSource) => { blobs.push(b as Blob); return 'blob:test'; };
      URL.revokeObjectURL = () => undefined;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    // jsdom's Blob is not understood by Node's Response, so read it with FileReader.
    const readBlob = (blob: Blob) => new Promise<string>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(new TextDecoder().decode(new Uint8Array(reader.result as ArrayBuffer)));
      reader.readAsArrayBuffer(blob);
    });

    const exportButton = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="ACCOUNTING.EXPORT_EXCEL"]')!;

    it('has the download icon right before the cog', () => {
      const { fixture } = openInvoicesView();
      const labels = Array.from((fixture.nativeElement as HTMLElement)
        .querySelectorAll('#invoices-table thead tr:nth-child(1) button')).map(b => b.getAttribute('aria-label'));
      expect(labels.slice(-2)).toEqual(['ACCOUNTING.EXPORT_EXCEL', 'ACCOUNTING.COLUMNS']);
    });

    it('downloads an .xlsx with the rows on screen and the visible columns', async () => {
      const { fixture } = openInvoicesView([INVOICE, EXPENSE]);
      const root = fixture.nativeElement as HTMLElement;
      exportButton(root).click();

      expect(downloads.length).toBe(1);
      expect(downloads[0]).toMatch(/^ACCOUNTING\.EXPORT_FILE-ddedde-\d{4}-\d{2}-\d{2}\.xlsx$/);
      expect(blobs[0].type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const text = await readBlob(blobs[0]);
      expect(text).toContain('PK');
      expect(text).toContain('ACCOUNTING.COL_TOTAL');
      expect(text).toContain('<v>121</v>');
      expect(text).toContain('Invoice.pdf');
    });

    it('exports only what the filters and the column menu leave visible', async () => {
      const { fixture } = openInvoicesView([INVOICE, EXPENSE]);
      const root = fixture.nativeElement as HTMLElement;
      fixture.componentInstance.toggleColumn('document');
      fixture.componentInstance.setInvoiceFilter('id', '52');
      fixture.detectChanges();
      exportButton(root).click();

      const text = await readBlob(blobs[0]);
      expect(text).not.toContain('ACCOUNTING.COL_DOCUMENT');
      expect(text).toContain('<v>121</v>');                     // invoice 52
      expect(text).not.toContain('Invoice.pdf');                // the document column is hidden
      expect(text).not.toContain('<c r="A3"');                  // invoice 50 is filtered out: one data row only
    });

    it('is disabled when there is nothing to export', () => {
      const { fixture } = openInvoicesView([]);
      expect(exportButton(fixture.nativeElement as HTMLElement).disabled).toBe(true);
    });
  });

  describe('Attachments zip', () => {
    const WITHOUT_FILE = { ...INVOICE, ID: 51, DOCUMENT: null, HAS_FILE: 0, DOC_MIME: null, DOC_SIZE: null };
    let downloads: string[];

    beforeEach(() => {
      downloads = [];
      URL.createObjectURL = () => 'blob:test';
      URL.revokeObjectURL = () => undefined;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    const zipButton = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="ACCOUNTING.DOWNLOAD_ATTACHMENTS"]')!;

    it('sits to the left of the Excel and column buttons', () => {
      const { fixture } = openInvoicesView();
      const labels = Array.from((fixture.nativeElement as HTMLElement)
        .querySelectorAll('#invoices-table thead tr:nth-child(1) button')).map(b => b.getAttribute('aria-label'));
      expect(labels.slice(-3)).toEqual(['ACCOUNTING.DOWNLOAD_ATTACHMENTS', 'ACCOUNTING.EXPORT_EXCEL', 'ACCOUNTING.COLUMNS']);
    });

    it('asks the server for the files of the rows on screen that have an attachment and saves the zip', () => {
      const { fixture, http } = openInvoicesView([INVOICE, WITHOUT_FILE]);
      const root = fixture.nativeElement as HTMLElement;
      expect(zipButton(root).disabled).toBe(false);
      zipButton(root).click();

      const req = http.expectOne('/api/accounting/users/1/documents');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ ids: [50] });          // invoice 51 has no file
      expect(req.request.headers.get('Authorization')).toMatch(/^Bearer /);
      req.flush(new Blob(['PK'], { type: 'application/zip' }));

      expect(downloads.length).toBe(1);
      expect(downloads[0]).toMatch(/^ACCOUNTING\.ZIP_FILE-ddedde-\d{4}-\d{2}-\d{2}\.zip$/);
    });

    it('is disabled when no row on screen has an attachment', () => {
      const { fixture } = openInvoicesView([WITHOUT_FILE]);
      expect(zipButton(fixture.nativeElement as HTMLElement).disabled).toBe(true);
    });

    it('shows an error when the server cannot build the zip', () => {
      const { fixture, http } = openInvoicesView([INVOICE]);
      const root = fixture.nativeElement as HTMLElement;
      zipButton(root).click();
      http.expectOne('/api/accounting/users/1/documents').flush(new Blob(['{}']), { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();
      expect(root.textContent).toContain('ACCOUNTING.ERR_DOWNLOAD');
      expect(zipButton(root).disabled).toBe(false);
    });
  });

  describe('New invoice: file read', () => {
    const open = () => {
      const r = openInvoicesView([]);
      r.fixture.componentInstance.newInvoice();
      r.fixture.detectChanges();
      return r;
    };
    const pick = (fixture: { nativeElement: unknown; detectChanges: () => void }) => {
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#new-file-input, input[type=file]')!;
      const file = new File(['%PDF-1.4'], 'factura.pdf', { type: 'application/pdf' });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    const read = (root: HTMLElement, id: string) =>
      (root.querySelector(`#inv-${id}`) as HTMLInputElement | HTMLSelectElement).value;

    it('sends the user id and fills the concept, type and status deduced from the file', () => {
      const { fixture, http } = open();
      pick(fixture);
      const req = http.expectOne(r => r.url.startsWith('/api/accounting/invoices/extract'));
      expect(req.request.url).toBe('/api/accounting/invoices/extract?userId=1');
      req.flush({ fields: { CONCEPT: 'CARLOS', TYPE: 'INGRESO', INVOICE_DATE: '2025-03-04', TOTAL_AMOUNT: '121.00', VAT_RATE: '21' } });
      fixture.detectChanges();

      const root = fixture.nativeElement as HTMLElement;
      expect(read(root, 'CONCEPT')).toBe('CARLOS');
      expect(read(root, 'TYPE')).toBe('INGRESO');
      expect(read(root, 'STATUS')).toBe('EN_AUREN');
      expect(read(root, 'INVOICE_DATE')).toBe('2025-03-04');
    });

    it('does not overwrite a concept the user already chose', () => {
      const { fixture, http } = open();
      fixture.componentInstance.setField('CONCEPT', 'FENERO');
      pick(fixture);
      http.expectOne(r => r.url.startsWith('/api/accounting/invoices/extract'))
        .flush({ fields: { CONCEPT: 'BUY', TYPE: 'GASTO' } });
      fixture.detectChanges();

      const root = fixture.nativeElement as HTMLElement;
      expect(read(root, 'CONCEPT')).toBe('FENERO');
      expect(read(root, 'TYPE')).toBe('GASTO');   // was blank: filled
    });
  });

  describe('Sorting by header', () => {
    const A = { ...INVOICE, ID: 60, INVOICE_DATE: '2025-03-10', INVOICE_QUARTER: 1, TOTAL_AMOUNT: '300.00', CONCEPT: 'BUY', AMORT_PCT: 20 };
    const B = { ...INVOICE, ID: 61, INVOICE_DATE: '2025-01-05', INVOICE_QUARTER: 1, TOTAL_AMOUNT: '50.00', CONCEPT: 'CARLOS', AMORT_PCT: null };
    const C = { ...INVOICE, ID: 62, INVOICE_DATE: '2025-02-20', INVOICE_QUARTER: 1, TOTAL_AMOUNT: '1000.00', CONCEPT: 'AUREN', AMORT_PCT: 10 };

    const headerButton = (root: HTMLElement, n: number) =>
      root.querySelector<HTMLElement>(`#invoices-table thead tr:nth-child(2) th:nth-child(${n}) button`)!;
    const ids = (root: HTMLElement) =>
      Array.from(root.querySelectorAll('#invoices-table tbody tr td:nth-child(1)')).map(td => td.textContent!.trim());
    const click = (fixture: { detectChanges: () => void }, root: HTMLElement, n: number) => {
      headerButton(root, n).click();
      fixture.detectChanges();
    };

    it('cycles ascending → descending → original order, and marks it with aria-sort', () => {
      const { fixture } = openInvoicesView([A, B, C]);
      const root = fixture.nativeElement as HTMLElement;
      const th = () => root.querySelector('#invoices-table thead tr:nth-child(2) th:nth-child(11)')!;   // TOTAL
      expect(ids(root)).toEqual(['60', '61', '62']);
      expect(th().getAttribute('aria-sort')).toBe('none');

      click(fixture, root, 11);
      expect(ids(root)).toEqual(['61', '60', '62']);            // 50, 300, 1000
      expect(th().getAttribute('aria-sort')).toBe('ascending');

      click(fixture, root, 11);
      expect(ids(root)).toEqual(['62', '60', '61']);            // 1000, 300, 50
      expect(th().getAttribute('aria-sort')).toBe('descending');

      click(fixture, root, 11);
      expect(ids(root)).toEqual(['60', '61', '62']);            // back to the original order
      expect(th().getAttribute('aria-sort')).toBe('none');
    });

    it('compares numbers as numbers (1000 after 300, not before) and dates chronologically', () => {
      const { fixture } = openInvoicesView([A, B, C]);
      const root = fixture.nativeElement as HTMLElement;
      click(fixture, root, 3);                                   // DATE ascending
      expect(ids(root)).toEqual(['61', '62', '60']);             // Jan, Feb, Mar
    });

    it('sorts text columns by the text shown and keeps empty values last in both directions', () => {
      const { fixture } = openInvoicesView([A, B, C]);
      const root = fixture.nativeElement as HTMLElement;
      click(fixture, root, 7);                                   // CONCEPT: translated key text
      expect(ids(root)).toEqual(['62', '60', '61']);             // AUREN, BUY, CARLOS (keys sort the same way)

      click(fixture, root, 15);                                  // AMORT ascending: 10, 20, empty
      expect(ids(root)).toEqual(['62', '60', '61']);
      click(fixture, root, 15);                                  // descending: 20, 10, empty still last
      expect(ids(root)).toEqual(['60', '62', '61']);
    });

    it('sorting only one column at a time, and the Excel / ZIP follow the order on screen', () => {
      const { fixture } = openInvoicesView([A, B, C]);
      const root = fixture.nativeElement as HTMLElement;
      click(fixture, root, 11);
      click(fixture, root, 3);                                   // switching column replaces the previous sort
      expect(root.querySelector('#invoices-table thead tr:nth-child(2) th:nth-child(11)')!.getAttribute('aria-sort')).toBe('none');
      expect(fixture.componentInstance.filteredInvoices().map(i => i.ID)).toEqual([61, 62, 60]);
    });
  });

  describe('Profiles', () => {
    afterEach(() => sessionStorage.clear());
    const sessionAs = (profile: string) =>
      sessionStorage.setItem('_at', `h.${btoa(JSON.stringify({ profile, uid: 1 }))}.s`);

    it('a CUSTOMER goes straight to their own invoices: no user list and no way back to it', () => {
      sessionAs('CUSTOMER');
      const fixture = TestBed.createComponent(AccountingComponent);
      const http = TestBed.inject(HttpTestingController);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();
      http.expectOne('/api/accounting/users').flush({ users: [USER] });
      http.expectOne('/api/accounting/users/1/invoices').flush({ invoices: [INVOICE] });
      fixture.detectChanges();

      expect(root.querySelector('#invoices-table')).not.toBeNull();
      // Breadcrumb is shown, but "Contabilidad" is not a link (a customer has no list to go back to).
      expect(root.querySelector('h1 + nav[aria-label=Breadcrumb]')).not.toBeNull();
      expect(root.querySelector('nav[aria-label=Breadcrumb] button')).toBeNull();
      expect(root.textContent).not.toContain('ACCOUNTING.SUBTITLE_HINT');
    });

    it('an ACCOUNTANT (and the ADMIN) still start from the list of users', () => {
      for (const profile of ['ACCOUNTANT', 'ADMIN']) {
        sessionAs(profile);
        const fixture = TestBed.createComponent(AccountingComponent);
        const http = TestBed.inject(HttpTestingController);
        fixture.detectChanges();
        http.expectOne('/api/accounting/users').flush({ users: [USER] });
        http.expectNone('/api/accounting/users/1/invoices');
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('#invoices-table')).toBeNull();
      }
    });
  });

  describe('Status badge', () => {
    it('shows "En Auren" with the same badge as the ACTIVO type, and other statuses as plain text', () => {
      const asset = { ...INVOICE, ID: 70, TYPE: 'ACTIVO', STATUS: 'PENDING' };
      const inAuren = { ...INVOICE, ID: 71, STATUS: 'EN_AUREN' };
      const { fixture } = openInvoicesView([asset, inAuren]);
      const root = fixture.nativeElement as HTMLElement;
      const cell = (row: number, col: number) =>
        root.querySelector(`#invoices-table tbody tr:nth-child(${row}) td:nth-child(${col}) span`)!;

      const typeBadge = cell(1, 10);       // ACTIVO
      const auren = cell(2, 8);           // EN_AUREN
      const pending = cell(1, 8);         // PENDING
      for (const cls of ['bg-yellow-500/15', 'text-yellow-400', 'text-xs', 'font-mono', 'px-2', 'py-1', 'rounded']) {
        expect(typeBadge.classList.contains(cls)).toBe(true);
        expect(auren.classList.contains(cls)).toBe(true);
      }
      expect(pending.classList.contains('bg-yellow-500/15')).toBe(false);
      expect(pending.classList.contains('text-yellow-400')).toBe(false);
    });
  });

  describe('Title icons', () => {
    it('puts an icon before the title and a bigger-than-text icon before "Facturas de …"', () => {
      const { fixture } = openInvoicesView();
      const root = fixture.nativeElement as HTMLElement;
      const h1 = root.querySelector('h1')!;
      expect(h1.firstElementChild!.tagName.toLowerCase()).toBe('svg');
      expect(h1.textContent).toContain('ACCOUNTING.TITLE');
      expect(h1.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');

      const h2 = root.querySelector('h2')!;
      expect(h2.firstElementChild!.tagName.toLowerCase()).toBe('svg');
      expect(h2.textContent).toContain('ACCOUNTING.INVOICES_OF');
      expect(h2.textContent).toContain('ddedde');
    });
  });

  describe('Comments of an invoice', () => {
    const WITH = { ...INVOICE, COMMENT_COUNT: 2 };
    const COMMENTS = [
      { ID: 1, CREATED: '2025-12-01T10:30:00', COMMENT: 'Falta el NIF del proveedor.', AUTHOR: 'contable1' },
      { ID: 2, CREATED: '2025-12-02T09:05:00', COMMENT: 'Corregido. Subo la factura buena.', AUTHOR: 'ddedde' },
    ];

    it('loads and shows the existing comments (author, date and text) when the invoice is opened', () => {
      const { fixture, http } = openInvoicesView([WITH]);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne('/api/accounting/invoices/50/comments').flush({ comments: COMMENTS });
      fixture.detectChanges();

      const items = Array.from(root.querySelectorAll('[role=dialog] .comment-item'));
      expect(items.length).toBe(2);
      expect(items[0].textContent).toContain('contable1');
      expect(items[0].textContent).toContain('2025-12-01 10:30');
      expect(items[0].textContent).toContain('Falta el NIF del proveedor.');
      expect(items[1].textContent).toContain('Subo la factura buena.');
    });

    it('does not ask the server when the invoice has no comments', () => {
      const { fixture, http } = openInvoicesView([{ ...INVOICE, COMMENT_COUNT: 0 }]);
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      fixture.detectChanges();
      http.expectNone('/api/accounting/invoices/50/comments');
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('.comment-item').length).toBe(0);
    });

    it('shows a message when the comments cannot be loaded', () => {
      const { fixture, http } = openInvoicesView([WITH]);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne('/api/accounting/invoices/50/comments').flush({}, { status: 503, statusText: 'Unavailable' });
      fixture.detectChanges();
      expect(root.querySelector('[role=dialog]')!.textContent).toContain('ACCOUNTING.ERR_COMMENTS');
    });

    it('refreshes the list after adding a comment', () => {
      const { fixture, http } = openInvoicesView([WITH]);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne('/api/accounting/invoices/50/comments').flush({ comments: COMMENTS });
      fixture.detectChanges();

      fixture.componentInstance.commentText.set('Todo correcto.');
      fixture.componentInstance.addComment();
      http.expectOne(r => r.method === 'POST' && r.url === '/api/accounting/invoices/50/comments')
        .flush({ invoice: { ...WITH, COMMENT_COUNT: 3 } });
      http.expectOne(r => r.method === 'GET' && r.url === '/api/accounting/invoices/50/comments')
        .flush({ comments: [...COMMENTS, { ID: 3, CREATED: '2025-12-03T08:00:00', COMMENT: 'Todo correcto.', AUTHOR: 'contable1' }] });
      fixture.detectChanges();

      expect(root.querySelectorAll('[role=dialog] .comment-item').length).toBe(3);
    });
  });

  describe('Unread comments', () => {
    const UNREAD = { ...INVOICE, ID: 80, COMMENT_COUNT: 3, UNREAD_COUNT: 2 };
    const READ   = { ...INVOICE, ID: 81, COMMENT_COUNT: 1, UNREAD_COUNT: 0 };
    const NONE   = { ...INVOICE, ID: 82, COMMENT_COUNT: 0, UNREAD_COUNT: 0 };
    const COMMENTS = [
      { ID: 7, CREATED: '2025-12-01T10:30:00', COMMENT: 'Primero', AUTHOR: 'contable1' },
      { ID: 9, CREATED: '2025-12-02T09:05:00', COMMENT: 'Segundo', AUTHOR: 'contable1' },
    ];
    // the comments column is the 16th of the table
    const commentCell = (root: HTMLElement, row: number) =>
      root.querySelector(`#invoices-table tbody tr:nth-child(${row}) td:nth-child(16)`)!;

    it('flags only the invoices with comments the user has not read, with a speech-bubble icon', () => {
      const { fixture } = openInvoicesView([UNREAD, READ, NONE]);
      const root = fixture.nativeElement as HTMLElement;

      const flagged = commentCell(root, 1);
      expect(flagged.querySelector('.unread-comments svg')).not.toBeNull();
      expect(flagged.textContent!.trim()).toBe('3');                       // total comments next to the icon
      expect(flagged.querySelector('.unread-comments')!.getAttribute('title')).toBe('ACCOUNTING.UNREAD_COMMENTS');

      expect(commentCell(root, 2).querySelector('svg')).toBeNull();        // all read
      expect(commentCell(root, 3).querySelector('svg')).toBeNull();        // no comments
    });

    it('opening the invoice marks the comments as read up to the last one shown, and the icon goes away', () => {
      const { fixture, http } = openInvoicesView([UNREAD]);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne(r => r.method === 'GET' && r.url === '/api/accounting/invoices/80/comments').flush({ comments: COMMENTS });

      const seen = http.expectOne('/api/accounting/invoices/80/comments/seen');
      expect(seen.request.method).toBe('POST');
      expect(seen.request.body).toEqual({ upTo: 9 });
      seen.flush({ invoice: { ...UNREAD, UNREAD_COUNT: 0 } });
      fixture.detectChanges();

      expect(commentCell(root, 1).querySelector('svg')).toBeNull();
      expect(commentCell(root, 1).textContent!.trim()).toBe('3');
    });

    it('does not call the server to mark as read when there was nothing unread', () => {
      const { fixture, http } = openInvoicesView([READ]);
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne(r => r.method === 'GET' && r.url === '/api/accounting/invoices/81/comments').flush({ comments: [COMMENTS[0]] });
      http.expectNone('/api/accounting/invoices/81/comments/seen');
    });

    it('keeps the invoice flagged when its comments could not be loaded (the user has not seen them)', () => {
      const { fixture, http } = openInvoicesView([UNREAD]);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLElement>('#invoices-table tbody tr')!.click();
      http.expectOne(r => r.method === 'GET' && r.url === '/api/accounting/invoices/80/comments')
        .flush({}, { status: 503, statusText: 'Unavailable' });
      fixture.detectChanges();
      http.expectNone('/api/accounting/invoices/80/comments/seen');
      expect(commentCell(root, 1).querySelector('svg')).not.toBeNull();
    });

    it('sorting the comments column puts the invoices with unread comments first (descending)', () => {
      const { fixture } = openInvoicesView([READ, NONE, UNREAD]);
      const root = fixture.nativeElement as HTMLElement;
      const header = root.querySelector<HTMLElement>('#invoices-table thead tr:nth-child(2) th:nth-child(16) button')!;
      header.click(); fixture.detectChanges();
      header.click(); fixture.detectChanges();
      const ids = Array.from(root.querySelectorAll('#invoices-table tbody tr td:nth-child(1)')).map(td => td.textContent!.trim());
      expect(ids).toEqual(['80', '81', '82']);
    });
  });
});
