import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import {
  ApiError,
  Balance,
  Payment,
  PaymentHistory,
  PaymentOutcome,
  PaymentRequest,
  PaymentStatus,
  User,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  listUsers(): Observable<User[]> {
    return this.http.get<User[]>(`${this.base}/users`);
  }

  getUser(id: string): Observable<User> {
    return this.http.get<User>(`${this.base}/users/${encodeURIComponent(id)}`);
  }

  getBalance(id: string): Observable<Balance> {
    return this.http.get<Balance>(`${this.base}/users/${encodeURIComponent(id)}/balance`);
  }

  createUser(name: string, initialBalance: number): Observable<User> {
    return this.http.post<User>(`${this.base}/users`, { name, initialBalance });
  }

  getPayment(reference: string): Observable<Payment> {
    return this.http.get<Payment>(`${this.base}/payments/${encodeURIComponent(reference)}`);
  }

  history(userId: string, opts: { status?: PaymentStatus | ''; limit: number; offset: number }): Observable<PaymentHistory> {
    let params = new HttpParams().set('limit', opts.limit).set('offset', opts.offset);
    if (opts.status) params = params.set('status', opts.status);
    return this.http.get<PaymentHistory>(`${this.base}/users/${encodeURIComponent(userId)}/payments`, { params });
  }

  /**
   * Soumet un paiement. La clé d'idempotence est fournie par l'appelant : la réutiliser pour
   * une nouvelle tentative garantit qu'il n'y aura pas de double débit.
   * Ne lève jamais : renvoie un PaymentOutcome décrivant le résultat (succès, refus, erreur).
   */
  pay(request: PaymentRequest, idempotencyKey: string, simulateFailure = false): Observable<PaymentOutcome> {
    let headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    if (simulateFailure) headers = headers.set('X-Simulate-Failure', 'true');

    return this.http.post<Payment>(`${this.base}/payments`, request, { headers, observe: 'response' }).pipe(
      map((res) => ({
        httpStatus: res.status,
        replayed: res.headers.get('Idempotent-Replayed') === 'true',
        payment: res.body ?? undefined,
      })),
      catchError((err: HttpErrorResponse) => {
        const body = err.error as ApiError | null;
        return of<PaymentOutcome>({
          httpStatus: err.status,
          replayed: err.headers?.get('Idempotent-Replayed') === 'true',
          payment: body?.payment,
          error: body?.error ?? (err.status === 0 ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR'),
          message: ApiService.errorMessage(err),
        });
      }),
    );
  }

  static errorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) return "Impossible de joindre l'API (serveur arrêté ?)";
      const body = err.error as ApiError | null;
      if (body?.message) return Array.isArray(body.message) ? body.message.join(' · ') : body.message;
      return `Erreur HTTP ${err.status}`;
    }
    return 'Erreur inattendue';
  }
}
