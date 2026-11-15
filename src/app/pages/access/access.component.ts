import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-access',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './access.component.html',
})
export class AccessComponent {
  private auth   = inject(AuthService);
  private router = inject(Router);

  username     = '';
  password     = '';
  remember     = false;
  loading     = signal(false);
  error        = signal(false);
  showPassword = signal(false);

  errorMessage = signal('');

  submit() {
    if (!this.username || !this.password || this.loading()) return;
    this.loading.set(true);
    this.error.set(false);

    this.auth.login(this.username, this.password, this.remember).subscribe(result => {
      this.loading.set(false);
      if (result.ok) {
        this.router.navigate(['/']);
      } else {
        this.error.set(true);
        this.errorMessage.set(
          result.error === 'too_many'
            ? 'Too many attempts. Try again in 15 minutes.'
            : result.error === 'invalid'
              ? 'Invalid username or password.'
              : 'Service unavailable. Try again later.'
        );
      }
    });
  }
}
