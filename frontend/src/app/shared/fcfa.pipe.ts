import { Pipe, PipeTransform } from '@angular/core';

const formatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/** Affiche un montant entier en FCFA : 100000 → « 100 000 FCFA ». */
@Pipe({ name: 'fcfa' })
export class FcfaPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return `${formatter.format(value)} FCFA`;
  }
}
