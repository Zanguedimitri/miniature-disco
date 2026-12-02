import { IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_AMOUNT } from '../../common/money.js';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  /** Solde initial en FCFA (entier, pas de décimales en XOF). */
  @IsInt({ message: 'initialBalance doit être un entier (FCFA)' })
  @Min(0)
  @Max(MAX_AMOUNT)
  initialBalance!: number;
}
