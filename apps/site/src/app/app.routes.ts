import { makeEnvironmentProviders } from '@angular/core';
import {
  BaseRouteReuseStrategy,
  DefaultUrlSerializer,
  provideRouter,
  RouteReuseStrategy,
  UrlSerializer,
} from '@angular/router';
import type { ActivatedRouteSnapshot, Routes, UrlSegment, UrlTree } from '@angular/router';
import { HUB_IDS } from '@evehauler/trading';
import type { HubId } from '@evehauler/trading';
import { AboutPage } from './about/about-page';
import { NotFoundPage } from './about/not-found-page';
import { SITE_NAME } from './site';
import { tripTitle } from './trip/trip-link';
import { TripPage } from './trip/trip-page';

/** Two different hubs, and nothing else. Anything added to a hub's name makes it a different name. */
const isTrip = (_: unknown, [, from, to]: UrlSegment[]) =>
  HUB_IDS.some((hub) => hub === String(from)) && HUB_IDS.some((hub) => hub === String(to)) && from?.path !== to?.path;

export const routes: Routes = [
  { path: '', component: TripPage, title: `Trip planner – ${SITE_NAME}` },
  {
    path: 'haul/:from/:to',
    component: TripPage,
    canMatch: [isTrip],
    title: ({ params }) => tripTitle(params['from'] as HubId, params['to'] as HubId),
  },
  { path: 'about', component: AboutPage, title: `About – ${SITE_NAME}` },
  { path: '404', component: NotFoundPage, title: `Page not found – ${SITE_NAME}` },
  { path: '**', component: NotFoundPage, title: `Page not found – ${SITE_NAME}` },
];

/** Opening a trip always starts a new page, even from another trip. Changes made on the page don't use the router. */
class NewPageForEachTrip extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, current) && future.component !== TripPage;
  }
}

/** Reads an address with a stray %, such as ?return=10%, as it was typed. Angular would open the start page instead. */
class ForgivingUrls extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    try {
      return super.parse(url);
    } catch {
      return super.parse(url.replaceAll('%', '%25'));
    }
  }
}

export const provideSiteRouter = () =>
  makeEnvironmentProviders([
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: NewPageForEachTrip },
    { provide: UrlSerializer, useClass: ForgivingUrls },
  ]);
