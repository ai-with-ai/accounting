import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './guards/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'contabilidad' },
  {
    path: 'contabilidad',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/accounting/accounting.component').then(m => m.AccountingComponent),
  },
  {
    path: 'administracion',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/admin/admin.component').then(m => m.AdminComponent),
  },
  {
    path: 'access',
    loadComponent: () => import('./pages/access/access.component').then(m => m.AccessComponent),
  },
  { path: '**', redirectTo: '' },
];
