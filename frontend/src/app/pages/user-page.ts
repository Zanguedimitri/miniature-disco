import { DatePipe } from '@angular/common';
import { Component, inject, input, OnChanges, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../core/api.service';
import { Payment, PaymentOutcome, PaymentRequest, PaymentStatus, User } from '../core/models';
import { FcfaPipe } from '../shared/fcfa.pipe';
import { StatusBadge } from '../shared/status-badge';

interface SentRequest {
  request: PaymentRequest;
  key: string;
  simulateFailure: boolean;
}

const PAGE_SIZE = 10;

@Component({
  selector: 'app-user-page',
  imports: [DatePipe, FormsModule, ReactiveFormsModule, RouterLink, FcfaPipe, StatusBadge],
  template: `
    <p><a routerLink="/users">← Tous les utilisateurs</a></p>

    @if (loadError()) {
      <p class="alert alert--error">{{ loadError() }}</p>
    }

    @if (user(); as u) {
      <section class="card balance-card">
        <div>
          <h2>{{ u.name }}</h2>
          <p class="muted"><code>{{ u.id }}</code></p>
        </div>
        <div class="balance">
          <span class="muted">Solde disponible</span>
          <strong>{{ u.balance | fcfa }}</strong>
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>Effectuer un paiement</h2>
          <form [formGroup]="payForm" (ngSubmit)="submit()" class="form-col">
            <label>
              Montant (FCFA)
              <input formControlName="amount" type="number" min="1" step="1" />
            </label>
            <label>
              Libellé (optionnel)
              <input formControlName="description" maxlength="255" placeholder="Ex. Facture eau" />
            </label>
            <label class="checkbox">
              <input type="checkbox" formControlName="simulateFailure" />
              Simuler une panne pendant le traitement (scénario E)
            </label>
            <p class="hint">
              Clé d'idempotence de cette demande : <code>{{ currentKey() }}</code>
            </p>
            <div class="actions">
              <button type="submit" [disabled]="payForm.invalid || sending()">Payer</button>
              <button type="button" class="secondary" [disabled]="!lastSent() || sending()" (click)="replay()"
                title="Renvoie exactement la dernière demande avec la même clé d'idempotence">
                Renvoyer la dernière demande
              </button>
            </div>
          </form>
          @if (payForm.controls.amount.errors?.['pattern'] || payForm.controls.amount.errors?.['min']) {
            <p class="hint error">Le montant doit être un entier strictement positif.</p>
          }
          @if (outcome(); as o) {
            <div class="alert" [class.alert--success]="o.httpStatus < 300" [class.alert--error]="o.httpStatus >= 300">
              <strong>{{ outcomeTitle(o) }}</strong>
              @if (o.replayed) {
                <span class="tag">rejeu idempotent : aucun nouveau débit</span>
              }
              @if (o.message) {
                <div>{{ o.message }}</div>
              }
              @if (o.payment; as p) {
                <div>
                  Référence :
                  <a [routerLink]="['/payments']" [queryParams]="{ ref: p.reference }"><code>{{ p.reference }}</code></a>
                </div>
              }
            </div>
          }
        </section>

        <section class="card">
          <h2>Démo : demandes simultanées</h2>
          <p class="muted">Envoie deux paiements au même instant (scénario D).</p>
          <div class="form-row">
            <label>Paiement 1 <input type="number" [(ngModel)]="concurrentA" min="1" step="1" /></label>
            <label>Paiement 2 <input type="number" [(ngModel)]="concurrentB" min="1" step="1" /></label>
            <button type="button" [disabled]="sending()" (click)="sendConcurrent()">Envoyer simultanément</button>
          </div>
          @if (concurrentResults().length) {
            <ul class="results">
              @for (r of concurrentResults(); track $index) {
                <li>
                  {{ r.payment?.amount | fcfa }} → HTTP {{ r.httpStatus }}
                  @if (r.payment) {
                    <app-status-badge [status]="r.payment.status" [reason]="r.payment.failureReason" />
                  }
                </li>
              }
            </ul>
          }
        </section>
      </div>

      <section class="card">
        <div class="card-header">
          <h2>Historique des paiements</h2>
          <label class="inline">
            Statut
            <select [ngModel]="statusFilter()" (ngModelChange)="setFilter($event)">
              <option value="">Tous</option>
              <option value="SUCCEEDED">Réussis</option>
              <option value="FAILED">Échoués</option>
              <option value="PENDING">En cours</option>
            </select>
          </label>
        </div>
        @if (history().length === 0) {
          <p class="muted">Aucun paiement.</p>
        } @else {
          <table>
            <thead>
              <tr>
                <th>Date</th><th>Référence</th><th>Libellé</th><th class="num">Montant</th>
                <th>Statut</th><th class="num">Solde après</th>
              </tr>
            </thead>
            <tbody>
              @for (p of history(); track p.reference) {
                <tr>
                  <td>{{ p.createdAt | date: 'dd/MM/yyyy HH:mm:ss' }}</td>
                  <td>
                    <a [routerLink]="['/payments']" [queryParams]="{ ref: p.reference }"><code>{{ shortRef(p) }}</code></a>
                  </td>
                  <td>{{ p.description || '—' }}</td>
                  <td class="num">{{ p.amount | fcfa }}</td>
                  <td><app-status-badge [status]="p.status" [reason]="p.failureReason" /></td>
                  <td class="num">{{ p.balanceAfter | fcfa }}</td>
                </tr>
              }
            </tbody>
          </table>
          <div class="pager">
            <button class="secondary" [disabled]="offset() === 0" (click)="page(-1)">← Précédent</button>
            <span class="muted">{{ offset() + 1 }}–{{ offset() + history().length }} sur {{ total() }}</span>
            <button class="secondary" [disabled]="offset() + pageSize >= total()" (click)="page(1)">Suivant →</button>
          </div>
        }
      </section>
    }
  `,
})
export class UserPage implements OnChanges {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);

  /** Paramètre de route :id (lié automatiquement par le routeur). */
  readonly id = input.required<string>();

  protected readonly pageSize = PAGE_SIZE;
  protected readonly user = signal<User | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly history = signal<Payment[]>([]);
  protected readonly total = signal(0);
  protected readonly offset = signal(0);
  protected readonly statusFilter = signal<PaymentStatus | ''>('');

  protected readonly sending = signal(false);
  protected readonly outcome = signal<PaymentOutcome | null>(null);
  /** Une clé par intention de paiement : conservée tant que la demande n'a pas reçu de réponse définitive. */
  protected readonly currentKey = signal(crypto.randomUUID());
  protected readonly lastSent = signal<SentRequest | null>(null);

  protected concurrentA = 80000;
  protected concurrentB = 50000;
  protected readonly concurrentResults = signal<PaymentOutcome[]>([]);

  protected readonly payForm = this.fb.nonNullable.group({
    amount: [30000, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
    description: [''],
    simulateFailure: [false],
  });

  ngOnChanges(): void {
    this.offset.set(0);
    this.outcome.set(null);
    this.concurrentResults.set([]);
    this.refresh();
  }

  refresh(): void {
    this.api.getUser(this.id()).subscribe({
      next: (u) => {
        this.user.set(u);
        this.loadError.set(null);
      },
      error: (err) => this.loadError.set(ApiService.errorMessage(err)),
    });
    this.api
      .history(this.id(), { status: this.statusFilter(), limit: PAGE_SIZE, offset: this.offset() })
      .subscribe((h) => {
        this.history.set(h.items);
        this.total.set(h.total);
      });
  }

  submit(): void {
    if (this.payForm.invalid) return;
    const { amount, description, simulateFailure } = this.payForm.getRawValue();
    const request: PaymentRequest = { userId: this.id(), amount: Number(amount) };
    if (description.trim()) request.description = description.trim();
    this.send({ request, key: this.currentKey(), simulateFailure });
  }

  /** Renvoie la dernière demande à l'identique (même clé) : démontre l'absence de double débit. */
  replay(): void {
    const last = this.lastSent();
    if (last) this.send(last);
  }

  private send(sent: SentRequest): void {
    this.sending.set(true);
    this.api.pay(sent.request, sent.key, sent.simulateFailure).subscribe((o) => {
      this.sending.set(false);
      this.outcome.set(o);
      this.lastSent.set(sent);
      // Erreur réseau : la réponse n'est pas connue, on garde la même clé pour pouvoir réessayer
      // sans risque. Sinon la demande est terminée : la prochaine aura une nouvelle clé.
      if (o.httpStatus !== 0 && sent.key === this.currentKey()) {
        this.currentKey.set(crypto.randomUUID());
      }
      this.refresh();
    });
  }

  sendConcurrent(): void {
    this.sending.set(true);
    const userId = this.id();
    forkJoin([
      this.api.pay({ userId, amount: Number(this.concurrentA), description: 'Démo simultanée 1' }, crypto.randomUUID()),
      this.api.pay({ userId, amount: Number(this.concurrentB), description: 'Démo simultanée 2' }, crypto.randomUUID()),
    ]).subscribe((results) => {
      this.sending.set(false);
      this.concurrentResults.set(results);
      this.refresh();
    });
  }

  setFilter(status: PaymentStatus | ''): void {
    this.statusFilter.set(status);
    this.offset.set(0);
    this.refresh();
  }

  page(direction: 1 | -1): void {
    this.offset.set(Math.max(0, this.offset() + direction * PAGE_SIZE));
    this.refresh();
  }

  shortRef(p: Payment): string {
    return p.reference.slice(0, 13) + '…';
  }

  outcomeTitle(o: PaymentOutcome): string {
    if (o.httpStatus === 201) return 'Paiement effectué';
    if (o.httpStatus === 200) return 'Paiement déjà effectué';
    if (o.error === 'INSUFFICIENT_FUNDS') return 'Paiement refusé : solde insuffisant';
    if (o.error === 'PROCESSING_ERROR') return 'Paiement annulé : erreur de traitement';
    if (o.error === 'NETWORK_ERROR') return 'Résultat inconnu : réessayez (même clé, sans risque de double débit)';
    return 'Paiement refusé';
  }
}
