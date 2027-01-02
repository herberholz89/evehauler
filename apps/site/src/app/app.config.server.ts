import { mergeApplicationConfig } from '@angular/core';
import { PrerenderFallback, provideServerRendering, RenderMode, withRoutes } from '@angular/ssr';
import type { ServerRoute } from '@angular/ssr';
import { HUB_IDS } from '@evehauler/trading';
import { appConfig } from './app.config';

const serverRoutes: ServerRoute[] = [
  {
    path: 'haul/:from/:to',
    renderMode: RenderMode.Prerender,
    fallback: PrerenderFallback.None,
    getPrerenderParams: () =>
      Promise.resolve(HUB_IDS.flatMap((from) => HUB_IDS.filter((to) => to !== from).map((to) => ({ from, to })))),
  },
  { path: '**', renderMode: RenderMode.Prerender },
];

export const config = mergeApplicationConfig(appConfig, {
  providers: [provideServerRendering(withRoutes(serverRoutes))],
});
