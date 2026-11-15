import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AdminComponent } from './admin.component';

const user = (ID: number, NICK: string, PROFILE: string) =>
  ({ ID, NICK, EMAIL: `${NICK}@x.io`, NAME: null, SURNAME: null, PROFILE, STATUS: 'ACTIVE' });

describe('AdminComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService({ fallbackLang: 'es' })],
    }).compileComponents();
  });

  function load(users: object[], relationships: object[] = []) {
    const fixture = TestBed.createComponent(AdminComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/accounting/users').flush({ users });
    http.expectOne('/api/admin/relationships').flush({ relationships });
    fixture.detectChanges();
    return { fixture, http, comp: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('creates a user with the chosen profile and lists it among the options', () => {
    const { fixture, http, comp } = load([]);
    Object.assign(comp, { nick: 'laura', email: 'laura@x.io', name: 'Laura', password: 'secret123', profile: 'ACCOUNTANT' });
    comp.createUser();

    const req = http.expectOne('/api/admin/users');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ nick: 'laura', email: 'laura@x.io', name: 'Laura', surname: '', password: 'secret123', profile: 'ACCOUNTANT' });
    req.flush({ user: user(7, 'laura', 'ACCOUNTANT') });
    fixture.detectChanges();

    expect(comp.accountants().map(u => u.NICK)).toEqual(['laura']);
    expect(comp.password).toBe('');   // the password does not linger in the form
  });

  it('does not send a user whose password is too short', () => {
    const { http, comp } = load([]);
    Object.assign(comp, { nick: 'laura', email: 'laura@x.io', password: 'short' });
    comp.createUser();
    http.expectNone('/api/admin/users');
  });

  it('shows a duplicate error when the nick or email is taken', () => {
    const { fixture, http, comp, root } = load([]);
    Object.assign(comp, { nick: 'laura', email: 'laura@x.io', password: 'secret123' });
    comp.createUser();
    http.expectOne('/api/admin/users').flush({ error: 'x' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(root.textContent).toContain('ADMIN.ERR_DUPLICATE_USER');
  });

  it('creates a relationship between an accountant and a customer and lists it', () => {
    const { fixture, http, comp } = load([user(2, 'ana', 'ACCOUNTANT'), user(3, 'bob', 'CUSTOMER'), user(1, 'root', 'ADMIN')]);
    expect(comp.accountants().map(u => u.NICK)).toEqual(['ana']);   // only the right profiles are offered
    expect(comp.customers().map(u => u.NICK)).toEqual(['bob']);

    comp.supervisorId = 2;
    comp.customerId = 3;
    comp.createRelationship();
    const req = http.expectOne('/api/admin/relationships');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ supervisorId: 2, customerId: 3 });
    req.flush({ relationship: { ID: 1, USER_1: 2, USER_1_NICK: 'ana', USER_2: 3, USER_2_NICK: 'bob' } });
    fixture.detectChanges();

    expect(comp.relationships().length).toBe(1);
    expect((fixture.nativeElement as HTMLElement).querySelector('tbody')!.textContent).toContain('bob');
  });
});
