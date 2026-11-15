import { Injectable, inject, signal, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Observable, map, catchError, of } from 'rxjs';

const TOKEN_KEY = '_at';
const USER_KEY  = '_u';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private platformId = inject(PLATFORM_ID);

  private _authenticated = signal(false);
  private _username = signal<string>('');

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this._authenticated.set(!!this.read(TOKEN_KEY));
      this._username.set(this.read(USER_KEY) ?? '');
    }
  }

  /** "Remember me" keeps the session in localStorage; otherwise it ends with the browser tab (sessionStorage). */
  private read(key: string): string | null {
    try {
      return sessionStorage.getItem(key) ?? localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private clearStored() {
    for (const store of [sessionStorage, localStorage]) {
      try {
        store.removeItem(TOKEN_KEY);
        store.removeItem(USER_KEY);
      } catch { /* storage unavailable */ }
    }
  }

  get isAuthenticated() { return this._authenticated; }
  get username()        { return this._username; }

  login(username: string, password: string, remember = false): Observable<{ ok: boolean; error?: string }> {
    return this.http.post<{ token: string }>('/api/auth/login', { username, password }).pipe(
      map(res => {
        if (isPlatformBrowser(this.platformId)) {
          this.clearStored();
          try {
            const store = remember ? localStorage : sessionStorage;
            store.setItem(TOKEN_KEY, res.token);
            store.setItem(USER_KEY, username);
          } catch { /* storage unavailable: the session lasts until reload */ }
        }
        this._authenticated.set(true);
        this._username.set(username);
        return { ok: true };
      }),
      catchError(err => {
        const status = err.status as number;
        if (status === 429) return of({ ok: false, error: 'too_many' });
        if (status === 401) return of({ ok: false, error: 'invalid' });
        return of({ ok: false, error: 'unavailable' });
      })
    );
  }

  logout() {
    if (isPlatformBrowser(this.platformId)) this.clearStored();
    this._authenticated.set(false);
    this._username.set('');
  }

  /**
   * Profile claim of the session token (ADMIN | CUSTOMER | ACCOUNTANT). Only used to adapt the UI:
   * the server never trusts it and re-checks the account on every request.
   */
  getProfile(): string | null {
    const token = this.getToken();
    if (!token) return null;
    try {
      const body = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return (JSON.parse(atob(body)) as { profile?: string }).profile ?? null;
    } catch {
      return null;
    }
  }

  getToken(): string | null {
    if (!isPlatformBrowser(this.platformId)) return null;
    return this.read(TOKEN_KEY);
  }
}
