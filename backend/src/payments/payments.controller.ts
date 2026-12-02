import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  InternalServerErrorException,
  Param,
  Post,
  Query,
  Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Response } from 'express';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { HistoryQueryDto } from './dto/history-query.dto.js';
import { FailureReason, PaymentStatus } from './payment.schema.js';
import { PaymentsService } from './payments.service.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;

@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  /**
   * Effectuer un paiement.
   * En-tête obligatoire `Idempotency-Key` : identifiant unique de la demande, à réutiliser tel quel
   * en cas de nouvelle tentative (une même demande ne débite jamais deux fois).
   */
  @Post('payments')
  async create(
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('x-simulate-failure') simulateFailure: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'INVALID_IDEMPOTENCY_KEY',
        message: "L'en-tête Idempotency-Key est obligatoire (1 à 100 caractères : lettres, chiffres, . _ : -)",
      });
    }

    const { payment, replayed } = await this.paymentsService.pay(dto, idempotencyKey, {
      simulateFailure: simulateFailure === 'true',
    });
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');

    if (payment.status === PaymentStatus.FAILED) {
      if (payment.failureReason === FailureReason.INSUFFICIENT_FUNDS) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'INSUFFICIENT_FUNDS',
          message: 'Solde insuffisant pour effectuer ce paiement',
          payment,
        });
      }
      throw new InternalServerErrorException({
        statusCode: 500,
        error: 'PROCESSING_ERROR',
        message: "Erreur pendant le traitement : le paiement a été annulé, aucun montant n'a été débité",
        payment,
      });
    }

    res.status(replayed ? 200 : 201);
    return payment;
  }

  /** Consulter un paiement à partir de sa référence. */
  @Get('payments/:reference')
  findOne(@Param('reference') reference: string) {
    return this.paymentsService.findByReference(reference);
  }

  /** Historique des paiements d'un utilisateur (plus récent d'abord). */
  @Get('users/:userId/payments')
  history(@Param('userId') userId: string, @Query() query: HistoryQueryDto) {
    return this.paymentsService.history(userId, query);
  }
}
