import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { Payment } from './payment.schema.js';

export interface ProcessingContext {
  payment: Payment;
  session: ClientSession;
  /** Demande explicite de simulation de panne (honorée uniquement si activée par configuration). */
  simulateFailure: boolean;
}

/**
 * Étape de traitement exécutée DANS la transaction, après le débit et avant la validation
 * du paiement (ex. écriture comptable, appel à un partenaire, notification…).
 *
 * Si elle lève une exception, toute la transaction est annulée : le débit disparaît.
 * C'est le point d'injection utilisé pour démontrer le scénario E.
 */
export abstract class PaymentProcessor {
  abstract process(context: ProcessingContext): Promise<void>;
}

export class SimulatedProcessingError extends Error {
  constructor() {
    super('Panne simulée pendant le traitement du paiement');
    this.name = 'SimulatedProcessingError';
  }
}

@Injectable()
export class DefaultPaymentProcessor extends PaymentProcessor {
  private readonly simulationEnabled = process.env.PAYMENT_FAILURE_SIMULATION === 'true';

  async process({ simulateFailure }: ProcessingContext): Promise<void> {
    if (this.simulationEnabled && simulateFailure) {
      throw new SimulatedProcessingError();
    }
  }
}
