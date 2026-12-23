import { Routes } from '@angular/router';
import { CompanionComponent } from './features/companion/companion.component';
import { PanelComponent } from './features/panel/panel.component';

export const routes: Routes = [
  { path: '', component: CompanionComponent },
  { path: 'panel', component: PanelComponent },
  { path: '**', redirectTo: '' },
];
