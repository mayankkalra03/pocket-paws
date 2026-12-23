import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'pp-root',
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet></router-outlet>',
  styles: [':host { display: block; width: 100%; height: 100%; background: transparent; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {}
