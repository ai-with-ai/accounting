import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  {
    // Auth state lives in sessionStorage/localStorage, so render in the browser (not prerendered).
    path: 'contabilidad',
    renderMode: RenderMode.Client,
  },
  {
    path: 'administracion',
    renderMode: RenderMode.Client,
  },
  {
    path: '**',
    renderMode: RenderMode.Prerender,
  },
];
