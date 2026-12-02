import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { CURRENCY, toDecimal, toNumber } from '../common/money.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { User, USERS_COLLECTION_VALIDATOR } from './user.schema.js';

export interface UserView {
  id: string;
  name: string;
  balance: number;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BalanceView {
  userId: string;
  balance: number;
  currency: string;
}

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /** Installe le validateur MongoDB « balance >= 0 » sur la collection users. */
  async onModuleInit(): Promise<void> {
    const db = this.connection.db!;
    const exists = await db.listCollections({ name: 'users' }).hasNext();
    if (!exists) {
      try {
        await db.createCollection('users', { validator: USERS_COLLECTION_VALIDATOR });
        return;
      } catch (err: unknown) {
        // Collection créée entre-temps (création concurrente) : on applique collMod ci-dessous.
        if ((err as { codeName?: string }).codeName !== 'NamespaceExists') throw err;
      }
    }
    try {
      await db.command({ collMod: 'users', validator: USERS_COLLECTION_VALIDATOR });
      this.logger.log('Validateur MongoDB installé sur la collection users');
    } catch (err: unknown) {
      // Un utilisateur MongoDB « readWrite » (ex. Atlas) n'a pas le droit collMod. Le validateur
      // a été posé à la création de la collection : on continue sans le réappliquer.
      if ((err as { codeName?: string }).codeName !== 'Unauthorized') throw err;
      this.logger.warn('Droit collMod absent : validateur de la collection users non réappliqué');
    }
  }

  async create(dto: CreateUserDto): Promise<UserView> {
    const user = await this.userModel.create({
      name: dto.name,
      balance: toDecimal(dto.initialBalance),
      currency: CURRENCY,
    });
    return UsersService.toView(user.toObject());
  }

  async findAll(): Promise<UserView[]> {
    const users = await this.userModel.find().sort({ createdAt: -1 }).lean().exec();
    return users.map((u) => UsersService.toView(u));
  }

  async findById(id: string): Promise<UserView> {
    return UsersService.toView(await this.getOrThrow(id));
  }

  async getBalance(id: string): Promise<BalanceView> {
    const user = await this.getOrThrow(id);
    return { userId: user._id, balance: toNumber(user.balance)!, currency: user.currency };
  }

  /** Lève une 404 si l'utilisateur n'existe pas. */
  async getOrThrow(id: string): Promise<User> {
    const user = await this.userModel.findById(id).lean().exec();
    if (!user) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'USER_NOT_FOUND',
        message: `Utilisateur ${id} introuvable`,
      });
    }
    return user;
  }

  static toView(user: User): UserView {
    return {
      id: user._id,
      name: user.name,
      balance: toNumber(user.balance)!,
      currency: user.currency,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
