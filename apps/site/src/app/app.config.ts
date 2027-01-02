import { provideBrowserGlobalErrorListeners } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { provideClientHydration, withNoIncrementalHydration } from '@angular/platform-browser';
import { provideSiteRouter } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideSiteRouter(),
    // Incremental hydration adds inline scripts, which the content security policy blocks.
    provideClientHydration(withNoIncrementalHydration()),
  ],
};
