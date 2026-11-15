import { Component, signal, computed, HostListener, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, Router, NavigationEnd } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../services/language.service';
import { AuthService } from '../../services/auth.service';
import { LogService } from '../../services/log.service';
import { ThemeService } from '../../services/theme.service';
import { PORTFOLIO_URL } from '../../site';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, TranslatePipe],
  styleUrl: './navbar.component.scss',
  templateUrl: './navbar.component.html',
})
export class NavbarComponent {
  scrolled     = signal(false);
  mobileOpen   = signal(false);
  dropdownOpen = signal(false);

  langSvc  = inject(LanguageService);
  auth     = inject(AuthService);
  logSvc   = inject(LogService);
  themeSvc = inject(ThemeService);
  private router = inject(Router);

  /** Current URL (path only), updated on every navigation. */
  private url = toSignal(
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), map(() => this.router.url.split(/[?#]/)[0])),
    { initialValue: this.router.url.split(/[?#]/)[0] },
  );

  inAccounting = computed(() => this.url().startsWith('/contabilidad'));

  portfolioUrl = PORTFOLIO_URL;

  navLinks = computed(() => [
    ...(this.auth.isAuthenticated() ? [{ key: 'NAV.ACCOUNTING', path: '/contabilidad' }] : []),
    ...(this.auth.isAuthenticated() && this.auth.getProfile() === 'ADMIN' ? [{ key: 'NAV.ADMIN', path: '/administracion' }] : []),
  ]);

  toggleDropdown(event: MouseEvent) {
    event.stopPropagation();
    this.dropdownOpen.update(v => !v);
  }

  logout() {
    this.auth.logout();
    this.dropdownOpen.set(false);
    this.mobileOpen.set(false);
    this.router.navigate(['/']);
  }

  @HostListener('window:scroll')
  onScroll() { this.scrolled.set(window.scrollY > 20); }

  @HostListener('document:click')
  onDocumentClick() { this.dropdownOpen.set(false); }
}
