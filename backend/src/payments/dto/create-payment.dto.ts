import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_AMOUNT } from '../../common/money.js';

export class CreatePaymentDto {
  @IsString()
  @IsNotEmpty()
  userId!: string;

  /** Montant en FCFA : entier strictement positif. */
  @IsInt({ message: 'amount doit être un entier (FCFA)' })
  @Min(1)
  @Max(MAX_AMOUNT)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}
