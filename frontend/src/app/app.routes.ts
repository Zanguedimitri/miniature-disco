import { Routes } from '@angular/router';
import { PaymentLookupPage } from './pages/payment-lookup-page';
import { UserPage } from './pages/user-page';
import { UsersPage } from './pages/users-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'users' },
  { path: 'users', component: UsersPage, title: 'Utilisateurs' },
  { path: 'users/:id', component: UserPage, title: 'Utilisateur' },
  { path: 'payments', component: PaymentLookupPage, title: 'Rechercher un paiement' },
  { path: '**', redirectTo: 'users' },
];
