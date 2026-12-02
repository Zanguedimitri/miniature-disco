export interface User {
  id: string;
  name: string;
  balance: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export interface Balance {
  userId: string;
  balance: number;
  currency: string;
}

export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';
export type FailureReason = 'INSUFFICIENT_FUNDS' | 'PROCESSING_ERROR';

export interface Payment {
  reference: string;
  userId: string;
  amount: number;
  currency: string;
  description: string | null;
  status: PaymentStatus;
  failureReason: FailureReason | null;
  idempotencyKey: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentHistory {
  items: Payment[];
  total: number;
  limit: number;
  offset: number;
}

export interface PaymentRequest {
  userId: string;
  amount: number;
  description?: string;
}

/** Résultat d'une demande de paiement, qu'elle ait réussi ou non. */
export interface PaymentOutcome {
  httpStatus: number;
  replayed: boolean;
  payment?: Payment;
  error?: string;
  message?: string;
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string | string[];
  payment?: Payment;
}

export interface SentRequest {
  request: PaymentRequest;
  key: string;
  simulateFailure: boolean;
}
