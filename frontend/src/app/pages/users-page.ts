import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { User } from '../core/models';
import { FcfaPipe } from '../shared/fcfa.pipe';

@Component({
  selector: 'app-users-page',
  imports: [ReactiveFormsModule, RouterLink, FcfaPipe],
  template: `
    <section class="card">
      <h2>Créer un utilisateur</h2>
      <form [formGroup]="form" (ngSubmit)="create()" class="form-row">
        <label>
          Nom
          <input formControlName="name" placeholder="Ex. Awa Diop" maxlength="100" />
        </label>
        <label>
          Solde initial (FCFA)
          <input formControlName="initialBalance" type="number" min="0" step="1" />
        </label>
        <button type="submit" [disabled]="form.invalid || saving()">Créer</button>
      </form>
      @if (form.controls.initialBalance.errors?.['pattern']) {
        <p class="hint error">Le solde doit être un nombre entier de FCFA.</p>
      }
      @if (createError()) {
        <p class="alert alert--error">{{ createError() }}</p>
      }
    </section>

    <section class="card">
      <div class="card-header">
        <h2>Utilisateurs</h2>
        <button class="secondary" (click)="load()">Actualiser</button>
      </div>
      @if (loadError()) {
        <p class="alert alert--error">{{ loadError() }}</p>
      }
      @if (users().length === 0 && !loadError()) {
        <p class="muted">Aucun utilisateur pour le moment.</p>
      } @else {
        <table>
          <thead>
            <tr><th>Nom</th><th>Identifiant</th><th class="num">Solde disponible</th><th></th></tr>
          </thead>
          <tbody>
            @for (u of users(); track u.id) {
              <tr>
                <td>{{ u.name }}</td>
                <td><code>{{ u.id }}</code></td>
                <td class="num">{{ u.balance | fcfa }}</td>
                <td><a [routerLink]="['/users', u.id]">Ouvrir →</a></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
})
export class UsersPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);

  protected readonly users = signal<User[]>([]);
  protected readonly saving = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly loadError = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    initialBalance: [100000, [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)]],
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.api.listUsers().subscribe({
      next: (users) => {
        this.users.set(users);
        this.loadError.set(null);
      },
      error: (err) => this.loadError.set(ApiService.errorMessage(err)),
    });
  }

  create(): void {
    if (this.form.invalid) return;
    const { name, initialBalance } = this.form.getRawValue();
    this.saving.set(true);
    this.createError.set(null);
    this.api.createUser(name.trim(), Number(initialBalance)).subscribe({
      next: () => {
        this.form.reset({ name: '', initialBalance: 100000 });
        this.saving.set(false);
        this.load();
      },
      error: (err) => {
        this.createError.set(ApiService.errorMessage(err));
        this.saving.set(false);
      },
    });
  }
}
