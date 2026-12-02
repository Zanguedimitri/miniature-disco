import { Component, inject, input, OnChanges, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { Payment } from '../core/models';
import { PaymentCard } from '../shared/payment-card';

/** Consultation d'un paiement à partir de sa référence (route /payments?ref=PAY-…). */
@Component({
  selector: 'app-payment-lookup-page',
  imports: [FormsModule, PaymentCard],
  template: `
    <section class="card">
      <h2>Rechercher un paiement</h2>
      <form (ngSubmit)="search()" class="form-row">
        <label class="grow">
          Référence
          <input name="reference" [(ngModel)]="reference" placeholder="PAY-…" required />
        </label>
        <button type="submit" [disabled]="!reference.trim()">Rechercher</button>
      </form>
    </section>

    @if (error()) {
      <p class="alert alert--error">{{ error() }}</p>
    }
    @if (payment(); as p) {
      <section class="card">
        <h2>Détail du paiement</h2>
        <app-payment-card [payment]="p" />
      </section>
    }
  `,
})
export class PaymentLookupPage implements OnChanges {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  /** Paramètre de requête ?ref= (lié automatiquement par le routeur). */
  readonly ref = input<string>();

  protected reference = '';
  protected readonly payment = signal<Payment | null>(null);
  protected readonly error = signal<string | null>(null);

  ngOnChanges(): void {
    const ref = this.ref();
    if (ref) {
      this.reference = ref;
      this.fetch(ref);
    }
  }

  search(): void {
    const ref = this.reference.trim();
    if (ref) void this.router.navigate(['/payments'], { queryParams: { ref } });
  }

  private fetch(ref: string): void {
    this.error.set(null);
    this.payment.set(null);
    this.api.getPayment(ref).subscribe({
      next: (p) => this.payment.set(p),
      error: (err) => this.error.set(ApiService.errorMessage(err)),
    });
  }
}
