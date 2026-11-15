import { Component, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './components/navbar/navbar.component';
import { FooterComponent } from './components/footer/footer.component';
import { LogPanelComponent } from './components/log-panel/log-panel.component';
import { LanguageService } from './services/language.service';
import { ThemeService } from './services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, FooterComponent, LogPanelComponent],
  templateUrl: './app.html'
})
export class App implements OnInit {
  constructor(private lang: LanguageService, private theme: ThemeService) {}

  ngOnInit() {
    this.lang.init();
  }
}
