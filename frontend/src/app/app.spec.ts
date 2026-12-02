import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { ApiService } from './core/api.service';
import { PaymentOutcome } from './core/models';
import { FcfaPipe } from './shared/fcfa.pipe';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('affiche la navigation', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.brand')?.textContent).toContain('Mini-système de paiement');
    expect(el.querySelectorAll('nav a')).toHaveLength(2);
  });
});

describe('FcfaPipe', () => {
  it('formate les montants entiers en FCFA', () => {
    const pipe = new FcfaPipe();
    expect(pipe.transform(100000).replace(/\s/g, ' ')).toBe('100 000 FCFA');
    expect(pipe.transform(null)).toBe('—');
  });
});

describe('ApiService.pay', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it("envoie la clé d'idempotence et détecte un rejeu", () => {
    let outcome: PaymentOutcome | undefined;
    api.pay({ userId: 'u1', amount: 30000 }, 'cle-123').subscribe((o) => (outcome = o));

    const req = http.expectOne('/api/payments');
    expect(req.request.headers.get('Idempotency-Key')).toBe('cle-123');
    req.flush({ reference: 'PAY-1', status: 'SUCCEEDED' }, { status: 200, statusText: 'OK', headers: { 'Idempotent-Replayed': 'true' } });

    expect(outcome?.httpStatus).toBe(200);
    expect(outcome?.replayed).toBe(true);
    expect(outcome?.payment?.reference).toBe('PAY-1');
  });

  it('transforme un refus pour solde insuffisant en résultat exploitable', () => {
    let outcome: PaymentOutcome | undefined;
    api.pay({ userId: 'u1', amount: 35000 }, 'cle-456').subscribe((o) => (outcome = o));

    http.expectOne('/api/payments').flush(
      { statusCode: 422, error: 'INSUFFICIENT_FUNDS', message: 'Solde insuffisant', payment: { reference: 'PAY-2', status: 'FAILED' } },
      { status: 422, statusText: 'Unprocessable Entity' },
    );

    expect(outcome).toMatchObject({ httpStatus: 422, error: 'INSUFFICIENT_FUNDS', message: 'Solde insuffisant' });
    expect(outcome?.payment?.reference).toBe('PAY-2');
  });
});
