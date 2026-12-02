import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module.js';
import { Payment, PaymentSchema } from './payment.schema.js';
import { DefaultPaymentProcessor, PaymentProcessor } from './payment-processor.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [MongooseModule.forFeature([{ name: Payment.name, schema: PaymentSchema }]), UsersModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, { provide: PaymentProcessor, useClass: DefaultPaymentProcessor }],
})
export class PaymentsModule {}
