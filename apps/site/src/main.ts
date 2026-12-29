import { mergeApplicationConfig } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';

/** False in the live build, which also removes everything that depends on it. */
declare const ngDevMode: boolean;

async function config(): Promise<ApplicationConfig> {
  // Keep the import inside this condition. The build only removes it from there.
  if (ngDevMode) {
    const { demoProviders } = await import('./app/demo/demo');
    return mergeApplicationConfig(appConfig, { providers: demoProviders() });
  }
  return appConfig;
}

config()
  .then((providers) => bootstrapApplication(App, providers))
  .catch((error: unknown) => console.error(error));
