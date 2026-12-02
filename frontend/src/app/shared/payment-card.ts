import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Payment } from '../core/models';
import { FcfaPipe } from './fcfa.pipe';
import { StatusBadge } from './status-badge';

@Component({
  selector: 'app-payment-card',
  imports: [DatePipe, RouterLink, FcfaPipe, StatusBadge],
  template: `
    @let p = payment();
    <dl class="details">
      <dt>Référence</dt>
      <dd><code>{{ p.reference }}</code></dd>
      <dt>Statut</dt>
      <dd><app-status-badge [status]="p.status" [reason]="p.failureReason" /></dd>
      <dt>Montant</dt>
      <dd class="amount">{{ p.amount | fcfa }}</dd>
      <dt>Utilisateur</dt>
      <dd><a [routerLink]="['/users', p.userId]">{{ p.userId }}</a></dd>
      <dt>Libellé</dt>
      <dd>{{ p.description || '—' }}</dd>
      <dt>Solde avant / après</dt>
      <dd>{{ p.balanceBefore | fcfa }} → {{ p.balanceAfter | fcfa }}</dd>
      <dt>Clé d'idempotence</dt>
      <dd><code>{{ p.idempotencyKey }}</code></dd>
      <dt>Créé le</dt>
      <dd>{{ p.createdAt | date: 'dd/MM/yyyy HH:mm:ss' }}</dd>
      <dt>Mis à jour le</dt>
      <dd>{{ p.updatedAt | date: 'dd/MM/yyyy HH:mm:ss' }}</dd>
    </dl>
  `,
})
export class PaymentCard {
  readonly payment = input.required<Payment>();
}
