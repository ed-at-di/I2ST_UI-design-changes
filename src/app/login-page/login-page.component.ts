import { Component } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../core/auth/auth.service';
import { LoginComponent, LoginCredentials, setRememberedLogin } from '../login/login.component';

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [LoginComponent],
  templateUrl: './login-page.component.html',
})
export class LoginPageComponent {
  loginError = '';
  loginBusy = false;

  constructor(
    private readonly authService: AuthService,
    private readonly router: Router
  ) {}

  async onLogin({ username, password, rememberMe }: LoginCredentials): Promise<void> {
    this.loginError = '';
    this.loginBusy = true;
    try {
      await this.authService.login(username, password);
      setRememberedLogin(rememberMe ? { username } : null);
      await this.router.navigateByUrl('/home');
    } catch (err) {
      this.loginError = (err as Error).message;
    } finally {
      this.loginBusy = false;
    }
  }
}
