import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { TaxCheckComponent } from './tax-check.component';
import { ExpectedModel, ReadTaxModel } from '../../utils/tax-validate';

// A coherent 303: 28/29 are the only amounts, so 45 = 29, 46 = 27 - 45 and the results follow.
const EXPECTED: ExpectedModel = {
  boxes: { 28: 15.95, 29: 3.35, 45: 3.35, 46: -3.35, 64: -3.35, 66: -3.35, 69: -3.35, 71: -3.35, 59: 24000 },
  inputBoxes: [110], nif: '12345678Z',
};
const READ: ReadTaxModel = {
  model: '303', year: 2024, period: '1T', nif: '12345678Z',
  boxes: { '28': 15.95, '29': 3.35, '45': 3.35, '46': -3.35, '64': -3.35, '66': -3.35, '69': -3.35, '71': -3.35, '59': 24000 },
  operators: [],
};

type Reader = (file: File) => Promise<ReadTaxModel>;

function setup(reader: Reader = async () => READ) {
  TestBed.configureTestingModule({
    imports: [TaxCheckComponent],
    providers: [provideTranslateService({ fallbackLang: 'es' })],
  });
  const fixture = TestBed.createComponent(TaxCheckComponent);
  fixture.componentRef.setInput('model', '303');
  fixture.componentRef.setInput('year', 2024);
  fixture.componentRef.setInput('quarter', 1);
  fixture.componentRef.setInput('expected', EXPECTED);
  const calls: File[] = [];
  // the PDF reading itself is covered in tax-pdf-parse.spec.ts
  (fixture.componentInstance as unknown as { readDocument: Reader }).readDocument = async file => { calls.push(file); return reader(file); };
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const settle = async () => { await new Promise(r => setTimeout(r)); fixture.detectChanges(); };
  const drop = async (file: File) => {
    fixture.componentInstance.onDrop({ preventDefault: () => undefined, dataTransfer: { files: [file] } } as unknown as DragEvent);
    fixture.detectChanges();
    await settle();
  };
  const pdf = () => new File(['%PDF-1.4'], 'IVA 1T.pdf', { type: 'application/pdf' });
  const button = (text: string) => [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  return { fixture, root, calls, drop, pdf, button, settle };
}

describe('TaxCheckComponent', () => {
  it('shows the drop zone and no "validate" button before a document is added', () => {
    const { root, button } = setup();
    expect(root.textContent).toContain('ACCOUNTING.CHECK.DROP');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeUndefined();
  });

  it('offers "validate" only when it is the right model and period, and checks nothing until it is pressed', async () => {
    const { root, calls, drop, pdf, button } = setup();
    await drop(pdf());
    expect(calls.length).toBe(1);
    expect(root.textContent).toContain('ACCOUNTING.CHECK.MODEL_OK');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeDefined();
    expect(root.textContent).not.toContain('ACCOUNTING.CHECK.ALL_OK');
  });

  it('says the document is correctly made when every figure matches', async () => {
    const { fixture, root, drop, pdf, button } = setup();
    await drop(pdf());
    button('ACCOUNTING.CHECK.VALIDATE')!.click();
    fixture.detectChanges();
    expect(root.textContent).toContain('ACCOUNTING.CHECK.ALL_OK');
    expect(root.textContent).not.toContain('ACCOUNTING.CHECK.ISSUES');
  });

  it('lists the wrong figures, with what was expected and what the document has', async () => {
    const { fixture, root, drop, pdf, button } = setup(async () => ({ ...READ, boxes: { ...READ.boxes, '28': 16 } }));
    await drop(pdf());
    button('ACCOUNTING.CHECK.VALIDATE')!.click();
    fixture.detectChanges();
    expect(root.textContent).toContain('ACCOUNTING.CHECK.ISSUES');
    const item = root.querySelector('li')!.textContent!.replace(/\s+/g, ' ');
    expect(item).toContain('[28]');
    expect(item).toContain('15.95');
    expect(item).toContain('16.00');
    expect(root.textContent).not.toContain('ACCOUNTING.CHECK.ALL_OK');
  });

  it('does not trust a reading that does not add up: says so, lists the failed checks and does not validate', async () => {
    const { fixture, root, drop, pdf, button } = setup(async () => ({ ...READ, boxes: { ...READ.boxes, '3': 48.04, '11': 48.04 } }));
    await drop(pdf());
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.UNRELIABLE');
    expect(root.textContent).toContain('27 = 152+03');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeUndefined();
    fixture.componentInstance.validate();
    fixture.detectChanges();
    expect(root.textContent).not.toContain('ACCOUNTING.CHECK.ALL_OK');
    expect(root.textContent).not.toContain('ACCOUNTING.CHECK.ISSUES');
  });

  it('refuses a document of another model and does not offer to validate it', async () => {
    const { root, drop, pdf, button } = setup(async () => ({ ...READ, model: '130' }));
    await drop(pdf());
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.WRONG.WRONG_MODEL');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeUndefined();
  });

  it('refuses a document of another period, and offers to validate it when the period of the modal changes to match', async () => {
    const { fixture, root, drop, pdf, button } = setup(async () => ({ ...READ, period: '2T' }));
    await drop(pdf());
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.WRONG.WRONG_PERIOD');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeUndefined();

    fixture.componentRef.setInput('quarter', 2);
    fixture.detectChanges();
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeDefined();
  });

  it('does not try to read a file that is not a PDF', async () => {
    const { fixture, root, calls, drop } = setup();
    await drop(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(calls.length).toBe(0);
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.ERR_NOT_PDF');
    expect(fixture.componentInstance.phase()).toBe('error');
  });

  it('explains when the PDF has no text (a scan) or cannot be read, and lets the user remove a loaded one', async () => {
    let fail: Error | null = new Error('NO_TEXT');
    const { fixture, root, drop, pdf, button } = setup(async () => { if (fail) throw fail; return READ; });
    await drop(pdf());
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.ERR_NO_TEXT');

    fail = new Error('boom');
    await drop(pdf());
    expect(root.querySelector('[role=alert]')!.textContent).toContain('ACCOUNTING.CHECK.ERR_READ');

    fail = null;
    await drop(pdf());
    button('ACCOUNTING.CHECK.REMOVE')!.click();
    fixture.detectChanges();
    expect(root.textContent).toContain('ACCOUNTING.CHECK.DROP');
    expect(button('ACCOUNTING.CHECK.VALIDATE')).toBeUndefined();
  });

  it('ignores a slow reading of a document that was replaced meanwhile', async () => {
    const resolvers: ((r: ReadTaxModel) => void)[] = [];
    const { fixture, root, drop, pdf, settle } = setup(() => new Promise<ReadTaxModel>(res => resolvers.push(res)));
    await drop(pdf());
    await drop(pdf());                       // a second document replaces the first before it was read
    resolvers[0]({ ...READ, model: '130' }); // the stale reading arrives late…
    await settle();
    expect(fixture.componentInstance.read()).toBeNull();
    resolvers[1](READ);
    await settle();
    expect(root.textContent).toContain('ACCOUNTING.CHECK.MODEL_OK');
  });
});
