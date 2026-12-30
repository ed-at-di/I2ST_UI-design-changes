import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ArrowRight, Eye, EyeOff, LucideAngularModule } from 'lucide-angular';

export interface LoginCredentials {
  username: string;
  password: string;
  rememberMe: boolean;
}

const REMEMBERED_LOGIN_KEY = 'i2st.remembered-login';

export function getRememberedLogin(): Pick<LoginCredentials, 'username'> | null {
  try {
    const stored = window.localStorage.getItem(REMEMBERED_LOGIN_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as Partial<LoginCredentials>;
    if (!parsed || typeof parsed.username !== 'string') {
      setRememberedLogin(null);
      return null;
    }
    const remembered = { username: parsed.username };
    // Strip passwords and other fields left by the earlier remember-me format.
    if (Object.keys(parsed).some(key => key !== 'username')) setRememberedLogin(remembered);
    return remembered;
  } catch {
    setRememberedLogin(null);
    return null;
  }
}

export function setRememberedLogin(credentials: Pick<LoginCredentials, 'username'> | null): void {
  try {
    if (credentials) {
      window.localStorage.setItem(REMEMBERED_LOGIN_KEY, JSON.stringify({ username: credentials.username }));
    } else {
      window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    }
  } catch {
    // Browser storage can be unavailable in private browsing or restricted contexts.
  }
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  @Input() error = '';
  @Input() busy = false;

  @Output() login = new EventEmitter<LoginCredentials>();

  username = getRememberedLogin()?.username ?? '';
  password = '';
  rememberMe = Boolean(this.username);
  passwordVisible = false;
  readonly icons = { ArrowRight, Eye, EyeOff };

  togglePasswordVisibility(): void {
    this.passwordVisible = !this.passwordVisible;
  }

  onSubmit(): void {
    this.login.emit({ username: this.username, password: this.password, rememberMe: this.rememberMe });
  }
}
