import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';

type Profile = 'ADMIN' | 'CUSTOMER' | 'ACCOUNTANT';

interface UserRecord { ID: number; NICK: string; EMAIL: string; NAME: string | null; SURNAME: string | null; PROFILE: Profile; STATUS: string; }
interface RelationshipRecord { ID: number; USER_1: number; USER_1_NICK: string; USER_2: number; USER_2_NICK: string; }

/** Administration: create accounts (customer, accountant, admin) and link accountants to the customers they supervise. */
@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [FormsModule, TranslatePipe],
  templateUrl: './admin.component.html',
})
export class AdminComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  readonly profiles: Profile[] = ['CUSTOMER', 'ACCOUNTANT', 'ADMIN'];

  users         = signal<UserRecord[]>([]);
  relationships = signal<RelationshipRecord[]>([]);
  loading       = signal(true);
  loadError     = signal(false);

  accountants = computed(() => this.users().filter(u => u.PROFILE === 'ACCOUNTANT'));
  customers   = computed(() => this.users().filter(u => u.PROFILE === 'CUSTOMER'));

  // ── New user ──
  nick = ''; email = ''; name = ''; surname = ''; password = '';
  profile: Profile = 'CUSTOMER';
  showPassword = signal(false);
  userBusy  = signal(false);
  userError = signal('');
  userDone  = signal('');

  // ── New relationship ──
  supervisorId: number | null = null;
  customerId: number | null = null;
  relBusy  = signal(false);
  relError = signal('');
  relDone  = signal(false);

  ngOnInit() {
    let pending = 2;
    const done = () => { if (--pending === 0) this.loading.set(false); };
    const fail = (err: { status?: number }) => {
      if (err.status === 401) this.auth.logout();
      this.loadError.set(true);
      done();
    };
    this.http.get<{ users: UserRecord[] }>('/api/accounting/users', { headers: this.headers() })
      .subscribe({ next: r => { this.users.set(r.users); done(); }, error: fail });
    this.http.get<{ relationships: RelationshipRecord[] }>('/api/admin/relationships', { headers: this.headers() })
      .subscribe({ next: r => { this.relationships.set(r.relationships); done(); }, error: fail });
  }

  get userValid(): boolean {
    return this.nick.trim().length >= 3 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim()) && this.password.length >= 8;
  }

  createUser() {
    if (!this.userValid || this.userBusy()) return;
    this.userBusy.set(true);
    this.userError.set('');
    this.userDone.set('');
    const body = { nick: this.nick.trim(), email: this.email.trim(), name: this.name.trim(), surname: this.surname.trim(),
                   password: this.password, profile: this.profile };
    this.http.post<{ user: UserRecord }>('/api/admin/users', body, { headers: this.headers() }).subscribe({
      next: res => {
        this.userBusy.set(false);
        this.users.update(list => [...list, res.user]);
        this.userDone.set(res.user.NICK);
        this.nick = this.email = this.name = this.surname = this.password = '';
        this.profile = 'CUSTOMER';
        this.showPassword.set(false);
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.userBusy.set(false);
        this.userError.set(err.status === 409 ? 'ADMIN.ERR_DUPLICATE_USER' : err.status === 400 ? 'ADMIN.ERR_INVALID_USER' : 'ADMIN.ERR_GENERIC');
      },
    });
  }

  createRelationship() {
    if (!this.supervisorId || !this.customerId || this.relBusy()) return;
    this.relBusy.set(true);
    this.relError.set('');
    this.relDone.set(false);
    this.http.post<{ relationship: RelationshipRecord }>('/api/admin/relationships',
      { supervisorId: this.supervisorId, customerId: this.customerId }, { headers: this.headers() }).subscribe({
      next: res => {
        this.relBusy.set(false);
        this.relationships.update(list => [...list, res.relationship]);
        this.relDone.set(true);
        this.supervisorId = this.customerId = null;
      },
      error: err => {
        if (err.status === 401) this.auth.logout();
        this.relBusy.set(false);
        this.relError.set(err.status === 409 ? 'ADMIN.ERR_DUPLICATE_REL' : err.status === 400 ? 'ADMIN.ERR_INVALID_REL' : 'ADMIN.ERR_GENERIC');
      },
    });
  }

  private headers() {
    return new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
  }
}
