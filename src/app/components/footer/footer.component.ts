import { Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { PORTFOLIO_URL } from '../../site';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './footer.component.html'
})
export class FooterComponent {
  year = new Date().getFullYear();
  portfolioUrl = PORTFOLIO_URL;
}
