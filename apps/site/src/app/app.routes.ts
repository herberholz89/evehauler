import type { Routes } from '@angular/router';
import { AboutPage } from './about/about-page';
import { NotFoundPage } from './about/not-found-page';
import { SITE_NAME } from './site';
import { TripPage } from './trip/trip-page';

export const routes: Routes = [
  { path: '', component: TripPage, title: `Trip planner – ${SITE_NAME}` },
  { path: 'about', component: AboutPage, title: `About – ${SITE_NAME}` },
  { path: '404', component: NotFoundPage, title: `Page not found – ${SITE_NAME}` },
  { path: '**', component: NotFoundPage, title: `Page not found – ${SITE_NAME}` },
];
