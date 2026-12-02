import { Component, computed, input } from '@angular/core';
import { FailureReason, PaymentStatus } from '../core/models';

const STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: 'En cours',
  SUCCEEDED: 'Réussi',
  FAILED: 'Échoué',
};

const REASON_LABELS: Record<FailureReason, string> = {
  INSUFFICIENT_FUNDS: 'solde insuffisant',
  PROCESSING_ERROR: 'erreur de traitement',
};

@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [class]="'badge badge--' + status().toLowerCase()">{{ label() }}</span>`,
})
export class StatusBadge {
  readonly status = input.required<PaymentStatus>();
  readonly reason = input<FailureReason | null>(null);

  protected readonly label = computed(() => {
    const reason = this.reason();
    return STATUS_LABELS[this.status()] + (reason ? ` · ${REASON_LABELS[reason]}` : '');
  });
}
