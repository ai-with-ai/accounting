import { isDevMode } from '@angular/core';

export const PORTFOLIO_URL = isDevMode() ? 'http://localhost:4200' : 'https://www.mi-nuevo-portfolio.com';
